import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const [conversation] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const msgs = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, id))
    .orderBy(asc(messages.id));
  return NextResponse.json({ conversation, messages: msgs });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = (await req.json()) as { model?: string; systemPrompt?: string; title?: string };
  const patch: Partial<typeof conversations.$inferInsert> = {};
  if (typeof body.model === "string" && body.model.trim()) patch.model = body.model.trim();
  if (typeof body.systemPrompt === "string") patch.systemPrompt = body.systemPrompt;
  if (typeof body.title === "string" && body.title.trim()) patch.title = body.title.trim();
  if (Object.keys(patch).length === 0) return NextResponse.json({ ok: true });
  const [row] = await db.update(conversations).set(patch).where(eq(conversations.id, id)).returning();
  return NextResponse.json(row);
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await db.delete(conversations).where(eq(conversations.id, id));
  return NextResponse.json({ ok: true });
}
