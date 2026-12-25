"use client";
import { useEffect, useRef, useState } from "react";
import { get, newChat, patchChat, set, useLive, useStore } from "@/lib/store";
import { discuss, send, stop } from "@/lib/agent";
import { readAttachment } from "@/lib/files";
import { detectDevice, recommended, type Pick as ModelPick } from "@/lib/device";
import { downloadModel } from "@/lib/llm";
import type { Attachment, Message, Mode } from "@/lib/types";
import { go } from "./App";
import { message } from "./ui";

const MODES: Mode[] = ["auto", "chat", "web", "research", "code", "agent", "image"];

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: (e: { error: string }) => void;
  start(): void;
  stop(): void;
}

function Bubble({ m }: { m: Message }) {
  const user = m.role === "user";
  const assistants = useStore((s) => s.assistants);
  if (m.role === "tool")
    return (
      <details className="muted">
        <summary>↳ {m.meta} result</summary>
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words p-2">{m.content}</pre>
      </details>
    );
  const parts = m.content.replace(/<think>\s*<\/think>/g, "").split(/```/);
  return (
    <div className={user ? "ml-8 flex flex-col items-end" : "mr-2"}>
      {!user && m.assistantName && (
        <div className="muted mb-0.5 text-xs">
          {assistants.find((a) => a.id === m.assistantId)?.emoji ?? ""} <b>{m.assistantName}</b>
        </div>
      )}
      <div
        className={user ? "rounded-2xl rounded-br-sm px-3 py-2" : "py-1"}
        style={user ? { background: "var(--card)", border: "1px solid var(--line)" } : m.meta === "error" ? { color: "var(--accent)" } : undefined}
      >
        {parts.map((p, i) =>
          i % 2 ? (
            <pre key={i} className="card my-2 max-w-full overflow-x-auto text-xs">{p.replace(/^[^\n]*\n/, "")}</pre>
          ) : (
            <span key={i} className="whitespace-pre-wrap break-words">{p}</span>
          ),
        )}
        {m.attachments?.filter((a) => a.kind !== "image").map((a) => <div key={a.name} className="muted">📎 {a.name}</div>)}
        {m.images?.map((src, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <a key={i} href={src} download={`image-${i}.png`}><img src={src} alt="" className="mt-2 max-h-72 rounded-xl" /></a>
        ))}
      </div>
      {!user && m.meta && (
        <div className="muted flex gap-3 text-xs">
          <span>{m.meta}</span>
          {m.content && <button onClick={() => navigator.clipboard.writeText(m.content)}>copy</button>}
          {m.content && <button onClick={() => speechSynthesis.speak(new SpeechSynthesisUtterance(m.content.slice(0, 1500)))}>speak</button>}
        </div>
      )}
    </div>
  );
}

function Welcome({ fill }: { fill: (text: string) => void }) {
  const model = useStore((s) => s.settings.defaultModel);
  const [pick, setPick] = useState<ModelPick | null>(null);
  const [error, setError] = useState("");
  const loading = useLive((l) => l.loading);
  useEffect(() => void detectDevice().then((d) => setPick(recommended(d))), []);
  return (
    <div className="space-y-3 pt-4">
      <h1 className="display text-4xl leading-tight">YOUR AI.<br />YOUR PHONE.</h1>
      {!model && pick && (
        <div className="card space-y-2">
          <div>Start with <b>{pick.label}</b> ({pick.mb} MB), the suggested fit for this phone.</div>
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={!!loading} onClick={() => downloadModel(pick.url, pick.label).catch((e) => setError(message(e)))}>{loading || "Download"}</button>
            <button className="btn" onClick={() => go("models")}>All models</button>
          </div>
          {error && <p style={{ color: "var(--accent)" }}>{error}</p>}
        </div>
      )}
      {["Learn https://en.wikipedia.org/wiki/Android_(operating_system)", "Remember this: I like short answers", "Research the best small language models", "Build a calculator web app", "Open YouTube and search for cooking"].map((t) => (
        <button key={t} className="card block w-full truncate text-left text-sm" onClick={() => fill(t)}>{t}</button>
      ))}
    </div>
  );
}

export default function ChatView() {
  const chat = useStore((s) => s.chats.find((c) => c.id === s.activeChat));
  const assistants = useStore((s) => s.assistants);
  const lang = useStore((s) => s.settings.voiceLang);
  const defaultModel = useStore((s) => s.settings.defaultModel);
  const status = useLive((l) => (chat ? l.running[chat.id] : undefined));
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("auto");
  const [pending, setPending] = useState<string>("default");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [note, setNote] = useState("");
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const assistantId = chat?.assistantId ?? pending;
  const assistant = assistants.find((a) => a.id === assistantId) ?? assistants[0];
  const count = chat?.messages.length ?? 0;
  const tail = chat?.messages.at(-1)?.content.length;

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [count, tail, status]);
  useEffect(() => () => rec.current?.stop(), []);

  const submit = () => {
    if ((!text.trim() && !files.length) || status) return;
    const id = chat?.id ?? newChat(assistantId).id;
    void send(id, text.trim() || "Please look at the attached file.", mode, files);
    setText("");
    setFiles([]);
    setNote("");
  };

  const voice = () => {
    if (listening) return rec.current?.stop();
    const W = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const C = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!C) return setNote("Voice typing is not supported in this browser. Use Chrome, or your keyboard's mic.");
    const r = new C();
    const before = text ? `${text} ` : "";
    r.lang = lang;
    r.interimResults = true;
    r.continuous = true;
    r.onresult = (e) => setText(before + Array.from(e.results, (x) => x[0].transcript).join(""));
    r.onend = () => setListening(false);
    r.onerror = (e) => setNote(`Voice: ${e.error}`);
    r.start();
    rec.current = r;
    setListening(true);
  };

  const attach = async (list: FileList | null) => {
    for (const f of Array.from(list ?? [])) {
      setNote(`Reading ${f.name}…`);
      try {
        const a = await readAttachment(f);
        setFiles((x) => [...x, a]);
        setNote("");
      } catch (e) {
        setNote(message(e));
      }
    }
  };

  const isGroup = !!chat?.members?.length;

  return (
    <div className="dots flex h-full flex-col">
      {isGroup ? (
        <div className="no-scrollbar flex flex-none items-center gap-1.5 overflow-x-auto px-3 pb-1 pt-2">
          {chat!.members!.map((id) => {
            const a = assistants.find((x) => x.id === id);
            if (!a) return null;
            return (
              <button key={id} className="chip" onClick={() => setText((t) => `${t}${t && !t.endsWith(" ") ? " " : ""}@${a.name} `)}>
                {a.emoji} {a.name}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-none items-center gap-2 px-3 pb-1 pt-2">
          <select
            aria-label="Assistant"
            className="input !w-auto !min-h-9 !py-1 text-sm"
            value={assistant.id}
            onChange={(e) => (chat ? patchChat(chat.id, () => ({ assistantId: e.target.value })) : setPending(e.target.value))}
          >
            {assistants.map((a) => <option key={a.id} value={a.id}>{a.emoji} {a.name}</option>)}
          </select>
          <button className="muted min-w-0 flex-1 truncate text-right" onClick={() => go("models")}>
            {(assistant.model ?? defaultModel)?.label ?? "Choose a model"}
          </button>
          <button
            className="chip"
            aria-pressed={assistant.unrestricted}
            style={assistant.unrestricted ? { background: "var(--accent)", color: "var(--on)" } : undefined}
            onClick={() => set(() => ({ assistants: get().assistants.map((a) => (a.id === assistant.id ? { ...a, unrestricted: !a.unrestricted } : a)) }))}
          >
            {assistant.unrestricted ? "unrestricted" : "standard"}
          </button>
        </div>
      )}
      <div className="flex-1 space-y-3 overflow-y-auto px-3 py-2">
        {!count && <Welcome fill={setText} />}
        {chat?.messages.map((m) => <Bubble key={m.id} m={m} />)}
        {status && <div className="muted animate-pulse">● {status}</div>}
        <div ref={bottom} />
      </div>
      <div className="flex-none space-y-2 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" style={{ borderColor: "var(--line)", background: "var(--bg)" }}>
        {isGroup ? (
          <div className="flex gap-1.5 overflow-x-auto">
            <button className="chip" onClick={() => void discuss(chat!.id)}>💬 Let them talk</button>
            <span className="muted self-center">tap a name above to ask one assistant</span>
          </div>
        ) : (
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
            {MODES.map((m) => <button key={m} className={`chip ${mode === m ? "chip-on" : ""}`} onClick={() => setMode(m)}>{m}</button>)}
          </div>
        )}
        {(files.length > 0 || note) && (
          <div className="muted flex flex-wrap gap-2">
            {files.map((f, i) => <button key={i} className="chip" onClick={() => setFiles(files.filter((_, n) => n !== i))}>{f.name} ✕</button>)}
            {note}
          </div>
        )}
        <div className="flex items-end gap-2">
          <label className="btn !px-3" aria-label="Attach files">
            ＋
            <input type="file" multiple hidden accept="image/*,video/*,audio/*,.pdf,text/*,.md,.json,.csv,.js,.ts,.py,.html,.css" onChange={(e) => { void attach(e.target.files); e.target.value = ""; }} />
          </label>
          <textarea
            className="input max-h-32 flex-1 resize-none [field-sizing:content]"
            rows={1}
            placeholder={isGroup ? "Message the group — @name for one" : `Message ${assistant.name}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <button className={`btn !px-3 ${listening ? "btn-primary" : ""}`} aria-label="Voice typing" onClick={voice}>🎙</button>
          {status ? (
            <button className="btn btn-primary !px-3" aria-label="Stop" onClick={() => stop(chat!.id)}>■</button>
          ) : (
            <button className="btn btn-primary !px-3" aria-label="Send" onClick={submit}>↑</button>
          )}
        </div>
      </div>
    </div>
  );
}
