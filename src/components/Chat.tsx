"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_MODEL, NVIDIA_MODELS } from "@/lib/models";

type Conv = { id: string; title: string; model: string; systemPrompt: string };
type Msg = { role: "user" | "assistant"; content: string };

function Rich({ text }: { text: string }) {
  const parts = text.split(/```/);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 1) {
          const nl = part.indexOf("\n");
          const lang = nl >= 0 ? part.slice(0, nl).trim() : "";
          const code = nl >= 0 ? part.slice(nl + 1) : part;
          return (
            <div key={i} className="my-2 overflow-hidden rounded-lg bg-zinc-950 text-zinc-100">
              <div className="flex items-center justify-between bg-zinc-800 px-3 py-1 text-xs text-zinc-400">
                <span>{lang || "code"}</span>
                <button onClick={() => navigator.clipboard.writeText(code)} className="hover:text-white">
                  Copy
                </button>
              </div>
              <pre className="overflow-x-auto p-3 text-sm">
                <code>{code}</code>
              </pre>
            </div>
          );
        }
        return (
          <Fragment key={i}>
            {part.split(/(`[^`\n]+`)/).map((seg, j) =>
              seg.startsWith("`") && seg.endsWith("`") && seg.length > 2 ? (
                <code key={j} className="rounded bg-black/10 px-1 py-0.5 text-[0.9em]">
                  {seg.slice(1, -1)}
                </code>
              ) : (
                <span key={j} className="whitespace-pre-wrap">
                  {seg}
                </span>
              ),
            )}
          </Fragment>
        );
      })}
    </>
  );
}

export default function Chat() {
  const [convs, setConvs] = useState<Conv[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [temperature, setTemperature] = useState(0.6);
  const [showSettings, setShowSettings] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const loadConvs = useCallback(async () => {
    const r = await fetch("/api/conversations");
    if (r.ok) setConvs(await r.json());
  }, []);

  useEffect(() => {
    loadConvs();
    fetch("/api/status")
      .then((r) => r.json())
      .then((d) => setConfigured(d.configured))
      .catch(() => setConfigured(null));
  }, [loadConvs]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs]);

  async function openConv(id: string) {
    if (streaming) return;
    const r = await fetch(`/api/conversations/${id}`);
    if (!r.ok) return;
    const d = await r.json();
    setActiveId(id);
    setMsgs(d.messages.map((m: Msg) => ({ role: m.role, content: m.content })));
    setModel(d.conversation.model);
    setSystemPrompt(d.conversation.systemPrompt);
    setError(null);
  }

  function newChat() {
    if (streaming) return;
    setActiveId(null);
    setMsgs([]);
    setError(null);
  }

  async function removeConv(id: string) {
    await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    if (id === activeId) newChat();
    loadConvs();
  }

  async function send() {
    const text = input.trim();
    if (!text || streaming) return;
    setError(null);
    setInput("");
    setStreaming(true);

    let id = activeId;
    if (!id) {
      const r = await fetch("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, systemPrompt }),
      });
      if (!r.ok) {
        setError("Could not create conversation");
        setStreaming(false);
        return;
      }
      id = (await r.json()).id as string;
      setActiveId(id);
    }

    setMsgs((m) => [...m, { role: "user", content: text }, { role: "assistant", content: "" }]);
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: id, message: text, model, systemPrompt, temperature }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        const d = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
        throw new Error(d.error || "Request failed");
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let acc = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        const snapshot = acc;
        setMsgs((m) => [...m.slice(0, -1), { role: "assistant", content: snapshot }]);
      }
      if (!acc.trim()) throw new Error("The model returned an empty response.");
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setError((e as Error).message);
        setMsgs((m) => (m[m.length - 1]?.content === "" ? m.slice(0, -1) : m));
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
      loadConvs();
    }
  }

  return (
    <div className="flex h-screen bg-zinc-950 text-zinc-100">
      {/* Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-zinc-800 bg-zinc-900 md:flex">
        <div className="p-3">
          <button
            onClick={newChat}
            className="w-full rounded-lg bg-[#76b900] px-3 py-2 text-sm font-semibold text-black hover:bg-[#8ad100]"
          >
            + New chat
          </button>
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-3">
          {convs.map((c) => (
            <div
              key={c.id}
              className={`group flex items-center rounded-lg px-2 py-2 text-sm ${
                c.id === activeId ? "bg-zinc-800" : "hover:bg-zinc-800/60"
              }`}
            >
              <button onClick={() => openConv(c.id)} className="flex-1 truncate text-left">
                {c.title}
              </button>
              <button
                onClick={() => removeConv(c.id)}
                className="ml-2 hidden text-zinc-500 hover:text-red-400 group-hover:block"
                aria-label="Delete"
              >
                ✕
              </button>
            </div>
          ))}
          {convs.length === 0 && <p className="px-2 text-xs text-zinc-500">No conversations yet.</p>}
        </div>
      </aside>

      {/* Main */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-zinc-800 px-4 py-3">
          <button onClick={newChat} className="rounded bg-zinc-800 px-2 py-1 text-sm md:hidden">
            +
          </button>
          <div className="flex-1">
            <input
              list="nv-models"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm outline-none focus:border-[#76b900]"
              placeholder="model id, e.g. meta/llama-3.3-70b-instruct"
            />
            <datalist id="nv-models">
              {NVIDIA_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </datalist>
          </div>
          <button
            onClick={() => setShowSettings((s) => !s)}
            className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-800"
          >
            Settings
          </button>
        </header>

        {showSettings && (
          <div className="space-y-3 border-b border-zinc-800 bg-zinc-900 px-4 py-3 text-sm">
            <label className="block">
              <span className="mb-1 block text-zinc-400">System prompt (the AI&apos;s personality / instructions)</span>
              <textarea
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                rows={3}
                placeholder="You are a helpful assistant that…"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-2 outline-none focus:border-[#76b900]"
              />
            </label>
            <label className="flex items-center gap-3">
              <span className="text-zinc-400">Temperature: {temperature.toFixed(1)}</span>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="accent-[#76b900]"
              />
            </label>
          </div>
        )}

        {configured === false && (
          <div className="border-b border-amber-700/50 bg-amber-950/60 px-4 py-2 text-sm text-amber-200">
            <b>NVIDIA_API_KEY is not set.</b> Get a free key at{" "}
            <a className="underline" href="https://build.nvidia.com" target="_blank" rel="noreferrer">
              build.nvidia.com
            </a>{" "}
            (open any model → “Get API Key”) and add it as the <code>NVIDIA_API_KEY</code> environment variable, then
            restart.
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-6">
          <div className="mx-auto max-w-3xl space-y-5">
            {msgs.length === 0 && (
              <div className="mt-24 text-center">
                <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-[#76b900] text-2xl font-black text-black">
                  N
                </div>
                <h1 className="text-2xl font-semibold">How can Notable help you today?</h1>
                <p className="mt-2 text-sm text-zinc-400">
                  Chat with NVIDIA-hosted models. Pick a model above and start typing.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {["Explain how transformers work", "Write a Python script to rename files", "Give me a 3-day Tokyo itinerary"].map(
                    (s) => (
                      <button
                        key={s}
                        onClick={() => setInput(s)}
                        className="rounded-full border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
                      >
                        {s}
                      </button>
                    ),
                  )}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed ${
                    m.role === "user" ? "bg-[#76b900] text-black" : "bg-zinc-800 text-zinc-100"
                  }`}
                >
                  {m.content ? <Rich text={m.content} /> : <span className="animate-pulse text-zinc-400">Thinking…</span>}
                </div>
              </div>
            ))}
            {error && (
              <div className="rounded-lg border border-red-800 bg-red-950/60 px-4 py-2 text-sm text-red-200">{error}</div>
            )}
            <div ref={endRef} />
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className="border-t border-zinc-800 p-4"
        >
          <div className="mx-auto flex max-w-3xl items-end gap-2">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={1}
              placeholder="Ask Notable"
              className="max-h-40 min-h-[44px] flex-1 resize-none rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2.5 outline-none focus:border-[#76b900]"
            />
            {streaming ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="h-11 rounded-xl bg-zinc-700 px-4 text-sm font-semibold hover:bg-zinc-600"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="h-11 rounded-xl bg-[#76b900] px-5 text-sm font-semibold text-black hover:bg-[#8ad100] disabled:opacity-40"
              >
                Send
              </button>
            )}
          </div>
        </form>
      </main>
    </div>
  );
}
