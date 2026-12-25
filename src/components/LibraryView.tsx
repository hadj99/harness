"use client";
import { useState } from "react";
import { set, uid, useStore } from "@/lib/store";
import { download, exportTraining, teach } from "@/lib/knowledge";
import { learnFrom } from "@/lib/web";
import { readAttachment } from "@/lib/files";
import { listTools } from "@/lib/mcp";
import type { McpServer, Skill } from "@/lib/types";
import { Screen, message } from "./ui";

function parseSkill(md: string, fallback: string): Skill {
  const front = /^---\s*\n([\s\S]*?)\n---/.exec(md)?.[1] ?? "";
  const field = (k: string) => new RegExp(`^${k}:\\s*(.+)$`, "m").exec(front)?.[1].replace(/^["']|["']$/g, "");
  return { id: uid(), name: field("name") ?? fallback, description: field("description") ?? "", content: md.replace(/^---[\s\S]*?\n---\s*/, "").slice(0, 20000), enabled: true };
}

export default function LibraryView() {
  const knowledge = useStore((s) => s.knowledge);
  const skills = useStore((s) => s.skills);
  const mcp = useStore((s) => s.mcp);
  const [tab, setTab] = useState<"teach" | "skills" | "mcp">("teach");
  const [input, setInput] = useState("");
  const [skillUrl, setSkillUrl] = useState("");
  const [online, setOnline] = useState<{ name: string; url: string }[]>([]);
  const [server, setServer] = useState({ name: "", url: "", token: "" });
  const [note, setNote] = useState("");
  const fail = (e: unknown) => setNote(message(e));

  const teachInput = async () => {
    const t = input.trim();
    if (!t) return;
    setNote("Learning…");
    try {
      if (/^https?:\/\/\S+$/.test(t)) await learnFrom(t);
      else teach(t.slice(0, 60), t, "note");
      setInput("");
      setNote("Learned.");
    } catch (e) {
      fail(e);
    }
  };

  const addSkill = async (url: string) => {
    setNote("Downloading skill…");
    try {
      const raw = url.replace("https://github.com/", "https://raw.githubusercontent.com/").replace("/blob/", "/");
      const res = await fetch(raw);
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const skill = parseSkill(await res.text(), raw.split("/").slice(-2, -1)[0] || "Skill");
      set((s) => ({ skills: [...s.skills.filter((x) => x.name !== skill.name), skill] }));
      setNote(`Added ${skill.name}`);
    } catch (e) {
      fail(e);
    }
  };

  const browseSkills = async () => {
    setNote("Loading online library…");
    try {
      const res = await fetch("https://api.github.com/repos/anthropics/skills/git/trees/main?recursive=1");
      if (!res.ok) throw new Error(`GitHub returned ${res.status}`);
      const { tree } = (await res.json()) as { tree: { path: string }[] };
      setOnline(tree.filter((f) => /(^|\/)SKILL\.md$/.test(f.path) && f.path.includes("/")).map((f) => ({ name: f.path.split("/").slice(-2)[0], url: `https://raw.githubusercontent.com/anthropics/skills/main/${f.path}` })));
      setNote("");
    } catch (e) {
      fail(e);
    }
  };

  const connect = async (s: McpServer) => {
    setNote(`Connecting to ${s.name}…`);
    try {
      const tools = await listTools(s);
      set((st) => ({ mcp: [...st.mcp.filter((m) => m.id !== s.id), { ...s, tools }] }));
      setNote(`${s.name}: ${tools.length} tools available in agent mode.`);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <Screen title="Library">
      <div className="flex gap-1.5">
        {(["teach", "skills", "mcp"] as const).map((t) => <button key={t} className={`chip ${tab === t ? "chip-on" : ""}`} onClick={() => setTab(t)}>{t === "mcp" ? "MCP servers" : t}</button>)}
      </div>
      {note && <div className="card">{note}</div>}

      {tab === "teach" && (
        <>
          <p className="muted">Give a web or YouTube link, or write how you want something done. The model weights do not change: the relevant parts are handed to the model when you ask.</p>
          <textarea className="input" rows={3} placeholder="https://… or “When I ask for emails, keep them under 5 lines”" value={input} onChange={(e) => setInput(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={teachInput}>Teach</button>
            <label className="btn">
              From file
              <input type="file" hidden accept=".pdf,text/*,.md,.json,.csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) readAttachment(f).then((a) => { if (!a.text) throw new Error("Choose a text or PDF file."); teach(f.name, a.text, `file:${f.name}`); setNote("Learned."); }).catch(fail); }} />
            </label>
            <button className="btn" onClick={() => download("training.jsonl", exportTraining())}>Export for fine-tuning</button>
          </div>
          {knowledge.map((k) => (
            <div key={k.id} className="card space-y-1">
              <div className="break-words">{k.title}</div>
              <div className="muted break-all">{k.source} · {(k.text.length / 1000).toFixed(1)}k chars</div>
              <div className="flex gap-2">
                <button className={`chip ${k.enabled ? "chip-on" : ""}`} onClick={() => set((s) => ({ knowledge: s.knowledge.map((x) => (x.id === k.id ? { ...x, enabled: !x.enabled } : x)) }))}>{k.enabled ? "using" : "off"}</button>
                <button className="chip" onClick={() => set((s) => ({ knowledge: s.knowledge.filter((x) => x.id !== k.id) }))}>forget</button>
              </div>
            </div>
          ))}
          {!knowledge.length && <p className="muted">Nothing learned yet.</p>}
        </>
      )}

      {tab === "skills" && (
        <>
          <p className="muted">A skill is a SKILL.md instruction file. Enabled skills use context space, so turn on only what you need with small models. Only add skills you trust.</p>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (skillUrl) void addSkill(skillUrl); }}>
            <input className="input" placeholder="Link to a SKILL.md or .md file" value={skillUrl} onChange={(e) => setSkillUrl(e.target.value)} />
            <button className="btn btn-primary">Add</button>
          </form>
          <button className="btn w-full" onClick={browseSkills}>Browse online library (anthropics/skills)</button>
          {skills.map((k) => (
            <div key={k.id} className="card space-y-1">
              <b>{k.name}</b>
              <div className="muted">{k.description.slice(0, 160)}</div>
              <div className="flex gap-2">
                <button className={`chip ${k.enabled ? "chip-on" : ""}`} onClick={() => set((s) => ({ skills: s.skills.map((x) => (x.id === k.id ? { ...x, enabled: !x.enabled } : x)) }))}>{k.enabled ? "on" : "off"}</button>
                <button className="chip" onClick={() => set((s) => ({ skills: s.skills.filter((x) => x.id !== k.id) }))}>remove</button>
              </div>
            </div>
          ))}
          {online.map((o) => (
            <div key={o.url} className="card flex items-center gap-2">
              <span className="flex-1">{o.name}</span>
              <button className="btn" onClick={() => addSkill(o.url)}>Add</button>
            </div>
          ))}
        </>
      )}

      {tab === "mcp" && (
        <>
          <p className="muted">Connect MCP servers that use Streamable HTTP. Their tools work in agent mode.</p>
          <input className="input" placeholder="Name" value={server.name} onChange={(e) => setServer({ ...server, name: e.target.value })} />
          <input className="input" placeholder="https://server.example/mcp" value={server.url} onChange={(e) => setServer({ ...server, url: e.target.value })} />
          <input className="input" type="password" placeholder="Token (optional)" value={server.token} onChange={(e) => setServer({ ...server, token: e.target.value })} />
          <button className="btn btn-primary" disabled={!server.name || !server.url} onClick={() => connect({ ...server, id: uid(), enabled: true, tools: [] })}>Connect</button>
          {mcp.map((m) => (
            <div key={m.id} className="card space-y-1">
              <b>{m.name}</b>
              <div className="muted break-all">{m.url}</div>
              <div className="muted">{m.tools.map((t) => t.name).join(", ")}</div>
              <div className="flex gap-2">
                <button className={`chip ${m.enabled ? "chip-on" : ""}`} onClick={() => set((s) => ({ mcp: s.mcp.map((x) => (x.id === m.id ? { ...x, enabled: !x.enabled } : x)) }))}>{m.enabled ? "on" : "off"}</button>
                <button className="chip" onClick={() => connect(m)}>refresh</button>
                <button className="chip" onClick={() => set((s) => ({ mcp: s.mcp.filter((x) => x.id !== m.id) }))}>remove</button>
              </div>
            </div>
          ))}
        </>
      )}
    </Screen>
  );
}
