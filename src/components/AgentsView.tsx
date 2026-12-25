"use client";
import { useState } from "react";
import { set, uid, useLive, useStore } from "@/lib/store";
import { runAgentTask, stop } from "@/lib/agent";
import type { Assistant, ModelRef } from "@/lib/types";
import { go } from "./App";
import { Field, Screen, Toggle } from "./ui";

export default function AgentsView() {
  const assistants = useStore((s) => s.assistants);
  const local = useStore((s) => s.localModels);
  const settings = useStore((s) => s.settings);
  const chats = useStore((s) => s.chats);
  const running = useLive((l) => l.running);
  const [edit, setEdit] = useState<Assistant | null>(null);
  const [tasks, setTasks] = useState("");
  const [who, setWho] = useState("default");

  const models: ModelRef[] = [
    ...local.map((m) => ({ provider: "local" as const, id: m.url, label: m.label })),
    ...(settings.defaultModel && settings.defaultModel.provider !== "local" ? [settings.defaultModel] : []),
    ...(settings.customModel ? [{ provider: "custom" as const, id: settings.customModel, label: settings.customModel }] : []),
    ...(edit?.model ? [edit.model] : []),
  ].filter((m, i, a) => a.findIndex((x) => x.id === m.id && x.provider === m.provider) === i);

  if (edit) {
    const up = (p: Partial<Assistant>) => setEdit({ ...edit, ...p });
    return (
      <Screen title="Assistant">
        <div className="flex gap-2">
          <input aria-label="Icon" className="input !w-16 text-center" value={edit.emoji} onChange={(e) => up({ emoji: e.target.value.slice(0, 4) })} />
          <input aria-label="Name" className="input" placeholder="Name" value={edit.name} onChange={(e) => up({ name: e.target.value })} />
        </div>
        <Field label="Role"><input className="input" value={edit.role} onChange={(e) => up({ role: e.target.value })} /></Field>
        <Field label="Personality and instructions"><textarea className="input" rows={4} value={edit.personality} onChange={(e) => up({ personality: e.target.value })} /></Field>
        <Field label="Model (many assistants can share one)">
          <select className="input" value={edit.model?.id ?? ""} onChange={(e) => up({ model: models.find((m) => m.id === e.target.value) ?? null })}>
            <option value="">App default</option>
            {models.map((m) => <option key={m.provider + m.id} value={m.id}>{m.label} ({m.provider})</option>)}
          </select>
        </Field>
        <Toggle label="Unrestricted" hint="Frank answers without disclaimers. The model's own training still applies." on={edit.unrestricted} onChange={(v) => up({ unrestricted: v })} />
        <div className="flex gap-2">
          <button className="btn btn-primary" disabled={!edit.name.trim()} onClick={() => { set((s) => ({ assistants: s.assistants.some((a) => a.id === edit.id) ? s.assistants.map((a) => (a.id === edit.id ? edit : a)) : [...s.assistants, edit] })); setEdit(null); }}>Save</button>
          <button className="btn" onClick={() => setEdit(null)}>Cancel</button>
          {edit.id !== "default" && <button className="btn ml-auto" onClick={() => { set((s) => ({ assistants: s.assistants.filter((a) => a.id !== edit.id) })); setEdit(null); }}>Delete</button>}
        </div>
      </Screen>
    );
  }

  return (
    <Screen title="Agents">
      <div className="card space-y-2">
        <b>Multitask</b>
        <p className="muted">One task per line. Each line gets its own agent and chat. Cloud models run in parallel; on-device models take turns.</p>
        <select aria-label="Agent" className="input" value={who} onChange={(e) => setWho(e.target.value)}>
          {assistants.map((a) => <option key={a.id} value={a.id}>{a.emoji} {a.name}</option>)}
        </select>
        <textarea className="input" rows={3} placeholder={"Find today's tech news\nMake a to-do list web page"} value={tasks} onChange={(e) => setTasks(e.target.value)} />
        <button className="btn btn-primary" disabled={!tasks.trim()} onClick={() => { tasks.split("\n").map((t) => t.trim()).filter(Boolean).slice(0, 6).forEach((t) => runAgentTask(who, t)); setTasks(""); }}>Start agents</button>
      </div>
      {Object.entries(running).map(([id, status]) => (
        <div key={id} className="card flex items-center gap-2">
          <button className="min-w-0 flex-1 text-left" onClick={() => { set(() => ({ activeChat: id })); go("chat"); }}>
            <div className="truncate">{chats.find((c) => c.id === id)?.title}</div>
            <div className="muted animate-pulse">{status}</div>
          </button>
          <button className="btn" aria-label="Stop" onClick={() => stop(id)}>■</button>
        </div>
      ))}
      <b>Your assistants</b>
      {assistants.map((a) => (
        <button key={a.id} className="card flex w-full items-center gap-3 text-left" onClick={() => setEdit(a)}>
          <span className="text-2xl">{a.emoji}</span>
          <span className="min-w-0">
            <span className="block">{a.name}</span>
            <span className="muted block truncate">{a.role} · {a.model?.label ?? "default model"}{a.unrestricted && " · unrestricted"}</span>
          </span>
        </button>
      ))}
      <button className="btn btn-primary w-full" onClick={() => setEdit({ id: uid(), name: "", emoji: "◆", role: "Assistant", personality: "", model: null, unrestricted: false })}>+ New assistant</button>
    </Screen>
  );
}
