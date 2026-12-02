import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { NVIDIA_BASE_URL } from "@/lib/models";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type ChatBody = {
  conversationId: string;
  message: string;
  model?: string;
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function POST(req: Request) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    return json(
      { error: "NVIDIA_API_KEY is not set. Create a key at build.nvidia.com and add it as an environment variable." },
      500,
    );
  }

  const body = (await req.json().catch(() => null)) as ChatBody | null;
  if (!body?.conversationId || !body.message?.trim()) {
    return json({ error: "conversationId and message are required" }, 400);
  }

  const [conv] = await db.select().from(conversations).where(eq(conversations.id, body.conversationId));
  if (!conv) return json({ error: "Conversation not found" }, 404);

  const model = body.model?.trim() || conv.model;
  const systemPrompt = body.systemPrompt ?? conv.systemPrompt;

  // Persist the user message and keep the conversation settings in sync.
  const existing = await db.select().from(messages).where(eq(messages.conversationId, conv.id)).orderBy(asc(messages.id));
  await db.insert(messages).values({ conversationId: conv.id, role: "user", content: body.message });
  const patch: Partial<typeof conversations.$inferInsert> = { model, systemPrompt };
  if (existing.length === 0) {
    const t = body.message.trim().replace(/\s+/g, " ");
    patch.title = t.length > 48 ? t.slice(0, 48) + "…" : t;
  }
  await db.update(conversations).set(patch).where(eq(conversations.id, conv.id));

  const history = [...existing.slice(-30).map((m) => ({ role: m.role, content: m.content })), { role: "user", content: body.message }];
  const payload = [
    ...(systemPrompt?.trim() ? [{ role: "system", content: systemPrompt.trim() }] : []),
    ...history,
  ];

  const upstream = await fetch(`${NVIDIA_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      model,
      messages: payload,
      stream: true,
      temperature: body.temperature ?? 0.6,
      top_p: 0.95,
      max_tokens: body.maxTokens ?? 2048,
    }),
    signal: req.signal,
  }).catch((e: unknown) => e as Error);

  if (upstream instanceof Error) {
    return json({ error: `Could not reach NVIDIA API: ${upstream.message}` }, 502);
  }
  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => "");
    let detail = text;
    try {
      const parsed = JSON.parse(text);
      detail = parsed.detail || parsed.error?.message || parsed.title || text;
    } catch {}
    return json({ error: `NVIDIA API error ${upstream.status}: ${String(detail).slice(0, 400)}` }, upstream.status);
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = upstream.body.getReader();
  let full = "";

  const stream = new ReadableStream({
    async start(controller) {
      let buffer = "";
      let inThink = false;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const raw of lines) {
            const line = raw.trim();
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (data === "[DONE]") continue;
            try {
              const delta = JSON.parse(data).choices?.[0]?.delta;
              let piece: string = delta?.content ?? "";
              if (!piece) continue;
              // Strip inline <think>…</think> reasoning blocks from the visible answer.
              if (piece.includes("<think>")) inThink = true;
              if (inThink) {
                if (piece.includes("</think>")) {
                  inThink = false;
                  piece = piece.split("</think>").pop() ?? "";
                } else continue;
              }
              if (!piece) continue;
              full += piece;
              controller.enqueue(encoder.encode(piece));
            } catch {
              // ignore malformed chunk
            }
          }
        }
      } catch {
        // client aborted or upstream failure – save what we have
      } finally {
        if (full.trim()) {
          await db.insert(messages).values({ conversationId: conv.id, role: "assistant", content: full.trim() });
        }
        try {
          controller.close();
        } catch {}
      }
    },
    cancel() {
      reader.cancel().catch(() => {});
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache, no-transform" },
  });
}
