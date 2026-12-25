"use client";
import { useState } from "react";
import { set, uid, useStore } from "@/lib/store";
import { download, exportTraining, rememberSummary, summarizeLearning, teach } from "@/lib/knowledge";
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
  const assistants = useStore((s) => s.assistants);
  const [tab, setTab] = useState<"teach" | "skills" | "mcp">("teach");
  const [target, setTarget] = useState("all");
  const [input, setInput] = useState("");
  const [skillUrl, setSkillUrl] = useState("");
  const [online, setOnline] = useState<{ name: string; url: string }[]>([]);
  const [server, setServer] = useState({ name: "", url: "", token: "" });
  const [note, setNote] = useState("");
  const [result, setResult] = useState<{ title: string; source: string; points: string[]; how: string; chars: number; audience: string } | null>(null);
  const fail = (e: unknown) => setNote(message(e));

  const who = (audience: string) => {
    if (audience === "all") return "all assistants";
    const a = assistants.find((x) => x.id === audience);
    return a ? `${a.name} only` : audience;
  };

  const report = async (title: string, source: string, chars: number, points: string[], how: string, audience: string) => {
    setResult({ title, source, points, how, chars, audience });
    setNote("");
  };

  const teachText = async (title: string, text: string, source: string) => {
    const item = teach(title, text, source, undefined, target);
    const { points, how } = await summarizeLearning(item);
    rememberSummary(item.id, points);
    await report(item.title, source, item.text.length, points, how, item.audience ?? "all");
  };

  const teachInput = async () => {
    const t = input.trim();
    if (!t) return;
    setNote("Learning…");
    setResult(null);
    try {
      if (/^https?:\/\/\S+$/.test(t)) {
        const { item, points, how } = await learnFrom(t, target);
        await report(item.title, item.source, item.text.length, points, how, item.audience ?? "all");
      } else {
        await teachText(t.slice(0, 60), t, "note");
      }
      setInput("");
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
      <div className="seg">
        {(["teach", "skills", "mcp"] as const).map((t) => (
          <button key={t} className={`seg-btn ${tab === t ? "seg-on" : ""}`} onClick={() => setTab(t)}>{t === "mcp" ? "MCP servers" : t === "teach" ? "Teach" : "Skills"}</button>
        ))}
      </div>
      {note && <div className="card">{note}</div>}

      {tab === "teach" && (
        <>
          <p className="muted">Give a web or YouTube link, or write how you want something done. I read it, pull out the key points, and use them when you ask.</p>
          <textarea className="input" rows={3} placeholder="https://… or “When I ask for emails, keep them under 5 lines”" value={input} onChange={(e) => setInput(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <select aria-label="Teach who" className="input !h-auto !w-auto !min-h-10 flex-1 !py-0 text-sm" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="all">All assistants</option>
              {assistants.map((a) => <option key={a.id} value={a.id}>{a.emoji} {a.name} only</option>)}
            </select>
            <button className="btn btn-primary" onClick={teachInput}>Teach</button>
            <label className="btn">
              From file
              <input
                type="file"
                hidden
                accept=".pdf,text/*,.md,.json,.csv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setNote("Reading file…");
                  readAttachment(f)
                    .then(async (a) => {
                      if (!a.text) throw new Error("Choose a text or PDF file.");
                      setInput("");
                      await teachText(f.name, a.text, `file:${f.name}`);
                    })
                    .catch(fail);
                }}
              />
            </label>
            <button className="btn" onClick={() => download("training.jsonl", exportTraining())}>Export for fine-tuning</button>
          </div>
          {result && (
            <div className="card space-y-2">
              <div className="display text-xs uppercase tracking-wide" style={{ color: "var(--accent)" }}>What I learned</div>
              <b className="block break-words">{result.title}</b>
              <ul className="space-y-1.5">
                {result.points.map((p, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="flex-none" style={{ color: "var(--accent)" }}>•</span>
                    <span className="break-words">{p}</span>
                  </li>
                ))}
              </ul>
              <div className="muted">{result.source} · {(result.chars / 1000).toFixed(1)}k characters · {result.how} · taught to {who(result.audience)}</div>
            </div>
          )}
          {knowledge.map((k) => (
            <details key={k.id} className="card space-y-1">
              <summary className="cursor-pointer break-words font-medium">{k.title}</summary>
              <div className="muted break-all">{k.source} · {(k.text.length / 1000).toFixed(1)}k chars</div>
              {k.summary?.length ? (
                <ul className="space-y-1">
                  {k.summary.map((p, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="flex-none" style={{ color: "var(--accent)" }}>•</span>
                      <span className="break-words">{p}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Taught to"
                  className="chip"
                  value={k.audience ?? "all"}
                  onChange={(e) => set((s) => ({ knowledge: s.knowledge.map((x) => (x.id === k.id ? { ...x, audience: e.target.value } : x)) }))}
                >
                  <option value="all">all assistants</option>
                  {assistants.map((a) => <option key={a.id} value={a.id}>{a.name} only</option>)}
                </select>
                <button className={`chip ${k.enabled ? "chip-on" : ""}`} onClick={() => set((s) => ({ knowledge: s.knowledge.map((x) => (x.id === k.id ? { ...x, enabled: !x.enabled } : x)) }))}>{k.enabled ? "using" : "off"}</button>
                <button className="chip" onClick={() => set((s) => ({ knowledge: s.knowledge.filter((x) => x.id !== k.id) }))}>forget</button>
              </div>
            </details>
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
