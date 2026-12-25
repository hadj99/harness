"use client";
import { useEffect, useState } from "react";
import { patchSettings, useLive, useStore } from "@/lib/store";
import { CATALOG, detectDevice, fit, recommended, type Device } from "@/lib/device";
import { downloadModel, endpoint, importModelFile, removeModel } from "@/lib/llm";
import type { ModelRef } from "@/lib/types";
import { Screen, message } from "./ui";

const FIT = { great: "✓ runs well", ok: "~ usable", heavy: "✕ too heavy" };

export default function ModelsView() {
  const local = useStore((s) => s.localModels);
  const current = useStore((s) => s.settings.defaultModel);
  const loading = useLive((l) => l.loading);
  const [device, setDevice] = useState<Device | null>(null);
  const [tab, setTab] = useState<"phone" | "huggingface" | "cloud">("phone");
  const [q, setQ] = useState("");
  const [repos, setRepos] = useState<{ id: string; downloads: number }[]>([]);
  const [repo, setRepo] = useState<{ id: string; files: { path: string; size: number }[] } | null>(null);
  const [cloud, setCloud] = useState<string[]>([]);
  const [note, setNote] = useState("");

  useEffect(() => void detectDevice().then(setDevice), []);

  const fail = (e: unknown) => setNote(message(e));
  const get = (url: string, label: string) => {
    setNote("");
    downloadModel(url, label).then(() => setNote(`${label} is ready.`), fail);
  };
  const use = (m: ModelRef) => {
    patchSettings({ defaultModel: m });
    setNote(`Using ${m.label}`);
  };

  const searchHF = async () => {
    setRepo(null);
    setNote("Searching Hugging Face…");
    try {
      const res = await fetch(`https://huggingface.co/api/models?filter=gguf&sort=downloads&limit=25&search=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error(`Hugging Face returned ${res.status}`);
      setRepos(await res.json());
      setNote("");
    } catch (e) {
      fail(e);
    }
  };
  const openRepo = async (id: string) => {
    setNote("Loading files…");
    try {
      const res = await fetch(`https://huggingface.co/api/models/${id}/tree/main?recursive=true`);
      if (!res.ok) throw new Error(`Hugging Face returned ${res.status}`);
      const list = (await res.json()) as { path: string; size: number }[];
      setRepo({ id, files: list.filter((f) => f.path.endsWith(".gguf") && !f.path.includes("mmproj")).sort((a, b) => a.size - b.size) });
      setNote("");
    } catch (e) {
      fail(e);
    }
  };
  const loadCloud = async (provider: "openrouter" | "custom") => {
    try {
      const { base, key } = endpoint(provider);
      const res = await fetch(`${base}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {} });
      if (!res.ok) throw new Error(`${res.status} from ${base}`);
      setCloud(((await res.json()).data as { id: string }[]).map((m) => `${provider}|${m.id}`).sort());
      setNote("");
    } catch (e) {
      fail(e);
    }
  };

  const best = device && recommended(device);

  return (
    <Screen title="Models">
      <div className="seg">
        {(["phone", "huggingface", "cloud"] as const).map((t) => (
          <button key={t} className={`seg-btn ${tab === t ? "seg-on" : ""}`} onClick={() => setTab(t)}>{t === "phone" ? "For my phone" : t}</button>
        ))}
      </div>
      <p className="muted">Using: {current?.label ?? "nothing yet"}</p>
      {(loading || note) && <div className="card">{loading || note}</div>}

      {tab === "phone" && device && (
        <>
          <div className="card text-sm">
            <b>Your phone</b>
            <div className="muted">
              {device.ramKnown ? `${device.ram >= 8 ? "8+" : device.ram} GB RAM` : "RAM unknown (assuming 4 GB)"} · {device.cores} cores · {device.freeGB.toFixed(1)} GB free for models · GPU {device.webgpu ? "available" : "not available"} · {device.isolated ? "multi-thread" : "single-thread"}
            </div>
          </div>
          {local.length > 0 && <b>Downloaded</b>}
          {local.map((m) => (
            <div key={m.url} className="card flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="truncate">{m.label}</div>
                <div className="muted">{(m.size / 1e6).toFixed(0)} MB · on this phone</div>
              </div>
              <button className="btn" disabled={current?.id === m.url} onClick={() => use({ provider: "local", id: m.url, label: m.label })}>{current?.id === m.url ? "Active" : "Use"}</button>
              <button className="btn" aria-label={`Delete ${m.label}`} onClick={() => confirm(`Delete ${m.label}?`) && removeModel(m.url).catch(fail)}>✕</button>
            </div>
          ))}
          <b>Suggested</b>
          {CATALOG.map((m) => (
            <div key={m.url} className="card flex items-center gap-2" style={best?.url === m.url ? { borderColor: "var(--accent)" } : undefined}>
              <div className="min-w-0 flex-1">
                <div>{m.label} {best?.url === m.url && <span style={{ color: "var(--accent)" }}>★ best for you</span>}</div>
                <div className="muted">{m.mb} MB · {m.good} · {FIT[fit(m.mb, device)]}</div>
              </div>
              <button className="btn" disabled={!!loading || local.some((l) => l.url === m.url)} onClick={() => get(m.url, m.label)}>{local.some((l) => l.url === m.url) ? "✓" : "Get"}</button>
            </div>
          ))}
          <label className="btn w-full">
            Import .gguf file from phone
            <input type="file" accept=".gguf" multiple hidden onChange={(e) => { const f = Array.from(e.target.files ?? []); if (f.length) importModelFile(f).then(() => setNote("Model loaded."), fail); }} />
          </label>
        </>
      )}

      {tab === "huggingface" && (
        <>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void searchHF(); }}>
            <input className="input" placeholder="Search GGUF models, e.g. qwen 1b" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn btn-primary">Search</button>
          </form>
          <div className="flex gap-1.5 overflow-x-auto">
            {["smollm", "qwen 0.6b", "gemma 1b", "coder 1.5b", "abliterated 1b"].map((s) => <button key={s} className="chip" onClick={() => setQ(s)}>{s}</button>)}
          </div>
          {repo ? (
            <>
              <button className="btn" onClick={() => setRepo(null)}>← Results</button>
              <b className="block break-all">{repo.id}</b>
              <p className="muted">Q4_K_M is usually the best balance of size and quality.</p>
              {repo.files.map((f) => (
                <div key={f.path} className="card flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="break-all text-sm">{f.path}</div>
                    <div className="muted">{(f.size / 1e6).toFixed(0)} MB {device && `· ${FIT[fit(f.size / 1e6, device)]}`}{f.size > 2e9 && " · over 2 GB, not supported"}</div>
                  </div>
                  <button className="btn" disabled={!!loading || f.size > 2e9} onClick={() => get(`https://huggingface.co/${repo.id}/resolve/main/${f.path}`, f.path.split("/").pop()!.replace(/\.gguf$/, ""))}>Get</button>
                </div>
              ))}
            </>
          ) : (
            repos.map((r) => (
              <button key={r.id} className="card block w-full text-left" onClick={() => openRepo(r.id)}>
                <div className="break-all">{r.id}</div>
                <div className="muted">{r.downloads.toLocaleString()} downloads</div>
              </button>
            ))
          )}
        </>
      )}

      {tab === "cloud" && (
        <>
          <p className="muted">Add keys and URLs in Settings, then load the list.</p>
          <div className="flex gap-2">
            <button className="btn" onClick={() => loadCloud("openrouter")}>OpenRouter list</button>
            <button className="btn" onClick={() => loadCloud("custom")}>Custom list</button>
          </div>
          <input className="input" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} />
          {cloud.filter((c) => c.toLowerCase().includes(q.toLowerCase())).slice(0, 80).map((c) => {
            const [provider, id] = c.split("|") as ["openrouter" | "custom", string];
            return <button key={c} className="card block w-full break-all text-left text-sm" onClick={() => use({ provider, id, label: id })}>{id}</button>;
          })}
        </>
      )}
    </Screen>
  );
}
