"use client";
import { useEffect, useRef, useState } from "react";
import { get, load, newChat, newGroup, set, setLive, useLive, useLoaded, useStore } from "@/lib/store";
import ChatView from "./ChatView";
import BrowserView from "./BrowserView";
import CodeView from "./CodeView";
import ModelsView from "./ModelsView";
import AgentsView from "./AgentsView";
import LibraryView from "./LibraryView";
import SettingsView from "./SettingsView";

const TABS = [
  ["chat", "●", "Chat"],
  ["browser", "◎", "Browser"],
  ["code", "⌘", "Code"],
  ["library", "▤", "Library"],
] as const;

const SIDE = [
  ["models", "⬢", "Models"],
  ["agents", "⁂", "Agents"],
  ["settings", "⚙", "Settings"],
] as const;

export const go = (tab: string) => setLive(() => ({ tab }));

function Drawer({ open, close }: { open: boolean; close: () => void }) {
  const chats = useStore((s) => s.chats);
  const active = useStore((s) => s.activeChat);
  const running = useLive((l) => l.running);
  const assistants = useStore((s) => s.assistants);
  const [view, setView] = useState<"chats" | "images">("chats");
  const [groupPick, setGroupPick] = useState<string[] | null>(null);
  const [q, setQ] = useState("");
  const images = open && view === "images" ? chats.flatMap((c) => c.messages.flatMap((m) => (m.images ?? []).map((src) => ({ src, chat: c.id })))) : [];
  const pick = (id: string) => {
    set(() => ({ activeChat: id }));
    go("chat");
    close();
  };
  return (
    <>
      {open && <div className="fixed inset-0 z-20 bg-black/60" onClick={close} />}
      <aside
        inert={!open}
        className="fixed inset-y-0 left-0 z-30 flex w-[82%] max-w-xs flex-col gap-3 border-r p-4 transition-transform"
        style={{ transform: open ? "none" : "translateX(-102%)", background: "var(--bg)", borderColor: "var(--line)" }}
      >
        <div className="display flex items-center justify-between text-xl">
          HISTORY
          <button className="chip ml-auto" onClick={() => { const aid = get().chats.find((c) => c.id === active)?.assistantId; newChat(aid && aid !== "group" ? aid : "default"); go("chat"); close(); }}>+ new</button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {SIDE.map(([id, icon, label]) => (
            <button key={id} className="btn !min-h-14 flex-col" onClick={() => { go(id); close(); }}>
              <span className="text-base">{icon}</span>
              <span className="text-xs">{label}</span>
            </button>
          ))}
        </div>
        <div className="seg">
          {(["chats", "images"] as const).map((v) => (
            <button key={v} className={`seg-btn ${view === v ? "seg-on" : ""}`} onClick={() => setView(v)}>{v}</button>
          ))}
        </div>
        {view === "chats" && (
          groupPick === null ? (
            <button className="btn w-full" onClick={() => setGroupPick([])}>💬 New group chat</button>
          ) : (
            <div className="card space-y-2">
              <b>Who is in the group?</b>
              <div className="flex flex-wrap gap-1.5">
                {assistants.map((a) => (
                  <button
                    key={a.id}
                    className={`chip ${groupPick.includes(a.id) ? "chip-on" : ""}`}
                    onClick={() => setGroupPick((p) => (p!.includes(a.id) ? p!.filter((x) => x !== a.id) : [...p!, a.id]))}
                  >
                    {a.emoji} {a.name}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn" onClick={() => setGroupPick(null)}>Cancel</button>
                <button className="btn btn-primary" disabled={!groupPick.length} onClick={() => { newGroup(groupPick); setGroupPick(null); go("chat"); close(); }}>Create</button>
              </div>
            </div>
          )
        )}
        {view === "chats" ? (
          <>
            <input className="input" placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="flex-1 space-y-1 overflow-y-auto">
              {chats.filter((c) => c.title.toLowerCase().includes(q.toLowerCase())).map((c) => (
                <div key={c.id} className="flex items-center gap-1 rounded-lg border" style={{ borderColor: c.id === active ? "var(--accent)" : "transparent" }}>
                  <button className="min-w-0 flex-1 truncate p-2 text-left" onClick={() => pick(c.id)}>
                    {running[c.id] && "◌ "}{c.title}
                  </button>
                  <button aria-label="Delete chat" className="muted px-3 py-2" onClick={() => confirm("Delete this chat?") && set((s) => ({ chats: s.chats.filter((x) => x.id !== c.id), activeChat: s.activeChat === c.id ? null : s.activeChat }))}>✕</button>
                </div>
              ))}
              {!chats.length && <p className="muted">No chats yet.</p>}
            </div>
          </>
        ) : (
          <div className="grid flex-1 grid-cols-3 content-start gap-1 overflow-y-auto">
            {images.map((i, n) => (
              <button key={n} onClick={() => pick(i.chat)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={i.src} alt="from chat" loading="lazy" className="aspect-square w-full rounded-md object-cover" />
              </button>
            ))}
            {!images.length && <p className="muted col-span-3">No images yet.</p>}
          </div>
        )}
      </aside>
    </>
  );
}

export default function App() {
  const loaded = useLoaded();
  const s = useStore((x) => x.settings);
  const tab = useLive((l) => l.tab);
  const confirm = useLive((l) => l.confirms[0]);
  const loading = useLive((l) => l.loading);
  const [open, setOpen] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    void load();
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production" && !(window as { NATIVE?: boolean }).NATIVE) {
      // register, then cache what was already loaded so the first visit also works offline
      void navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then((r) => r.active?.postMessage(["/", "/wllama.wasm", ...performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.startsWith(`${location.origin}/_next/static/`))]))
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = s.theme;
    root.dataset.style = s.style;
    root.style.fontSize = `${s.fontSize}px`;
    if (s.accent) root.style.setProperty("--accent", s.accent);
    else root.style.removeProperty("--accent");
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(root).getPropertyValue("--bg").trim());
  }, [s.theme, s.style, s.fontSize, s.accent]);

  if (!loaded) return <div className="grid h-dvh place-items-center display text-2xl">POCKET●HARNESS</div>;

  const answer = (ok: boolean) => {
    confirm?.resolve(ok);
    setLive((l) => ({ confirms: l.confirms.slice(1) }));
  };

  return (
    <div
      className="mx-auto flex h-dvh max-w-2xl flex-col"
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const a = touch.current;
        if (!a) return;
        const dx = e.changedTouches[0].clientX - a.x;
        if (Math.abs(e.changedTouches[0].clientY - a.y) > 60) return;
        // start a little inside the edge, so Android's own back gesture is not triggered
        if (!open && a.x < 70 && dx > 60) setOpen(true);
        if (open && dx < -60) setOpen(false);
      }}
    >
      <header className="flex h-14 flex-none items-center gap-2 border-b px-3" style={{ borderColor: "var(--line)" }}>
        <button className="btn !min-h-10 !px-3.5" aria-label="Open history" onClick={() => setOpen(true)}>☰</button>
        <span className="display flex-1 truncate text-base">POCKET<span style={{ color: "var(--accent)" }}>●</span>HARNESS</span>
        <button className="btn !min-h-10 !px-3.5" aria-label="New chat" onClick={() => { const aid = get().chats.find((c) => c.id === get().activeChat)?.assistantId; newChat(aid && aid !== "group" ? aid : "default"); go("chat"); }}>＋</button>
      </header>
      {loading && <div className="flex-none px-3 py-1.5 text-center text-sm" style={{ background: "var(--accent)", color: "var(--on)" }}>{loading}</div>}
      <main className="min-h-0 flex-1">
        {tab === "chat" && <ChatView />}
        {tab === "browser" && <BrowserView />}
        {tab === "code" && <CodeView />}
        {tab === "models" && <ModelsView />}
        {tab === "agents" && <AgentsView />}
        {tab === "library" && <LibraryView />}
        {tab === "settings" && <SettingsView />}
      </main>
      <nav className="grid flex-none grid-cols-4 border-t pb-[env(safe-area-inset-bottom)]" style={{ borderColor: "var(--line)" }}>
        {TABS.map(([id, icon, label]) => (
          <button key={id} onClick={() => go(id)} className="flex flex-col items-center gap-0.5 py-2 text-[0.65rem]" style={{ color: tab === id ? "var(--accent)" : "var(--muted)" }}>
            <span className="text-lg leading-none">{icon}</span>
            {label}
          </button>
        ))}
      </nav>
      <Drawer open={open} close={() => setOpen(false)} />
      {confirm && (
        <div className="fixed inset-0 z-40 grid place-items-end bg-black/70 p-3" role="dialog" aria-modal="true">
          <div className="card mx-auto w-full max-w-md space-y-3">
            <div className="display text-lg">{confirm.title}</div>
            <pre className="muted max-h-60 overflow-auto whitespace-pre-wrap break-all">{confirm.detail}</pre>
            <div className="grid grid-cols-2 gap-2">
              <button className="btn" onClick={() => answer(false)}>Deny</button>
              <button className="btn btn-primary" onClick={() => answer(true)}>Allow</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
