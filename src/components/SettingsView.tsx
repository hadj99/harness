"use client";
import { useEffect, useState } from "react";
import { apiBase, get, merge, patchSettings, set, useStore } from "@/lib/store";
import { rpc } from "@/lib/bridge";
import type { Params, Settings } from "@/lib/types";
import { Field, Screen, Toggle, message } from "./ui";

const THEMES = ["nothing", "nothing-light", "midnight", "ocean", "forest", "sunset", "lavender", "rose", "paper", "matrix"];
const STYLES = ["nothing", "material", "ios", "windows", "terminal"];
const SLIDERS: [keyof Params, string, number, number, number][] = [
  ["temperature", "Temperature (creativity)", 0, 2, 0.05],
  ["topP", "Top P", 0.05, 1, 0.05],
  ["topK", "Top K (on-device)", 1, 100, 1],
  ["minP", "Min P (on-device)", 0, 0.5, 0.01],
  ["repeatPenalty", "Repeat penalty (on-device)", 1, 1.5, 0.01],
  ["maxTokens", "Max reply length (tokens)", 64, 4096, 64],
  ["context", "Context size (more uses more RAM)", 1024, 8192, 512],
  ["threads", "CPU threads (0 = auto)", 0, 8, 1],
];

function text(s: Settings, k: "openrouterKey" | "customUrl" | "customKey" | "customModel" | "imageModel" | "bridgeUrl" | "bridgeToken" | "voiceLang" | "apiBase", label: string, secret = false, placeholder = "") {
  return (
    <Field label={label}>
      <input className="input" type={secret ? "password" : "text"} autoComplete="off" autoCapitalize="off" placeholder={placeholder} value={s[k]} onChange={(e) => patchSettings({ [k]: e.target.value.trim() })} />
    </Field>
  );
}

export default function SettingsView() {
  const s = useStore((x) => x.settings);
  const [note, setNote] = useState("");
  const [folder, setFolder] = useState("");
  const [install, setInstall] = useState<(Event & { prompt(): void }) | null>(null);

  useEffect(() => {
    const on = (e: Event) => {
      e.preventDefault();
      setInstall(e as Event & { prompt(): void });
    };
    addEventListener("beforeinstallprompt", on);
    return () => removeEventListener("beforeinstallprompt", on);
  }, []);

  const code = () => {
    let c = get().settings.syncCode;
    if (!c) {
      c = Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, "0")).join("");
      patchSettings({ syncCode: c });
    }
    return c;
  };

  const backup = async (restore: boolean) => {
    try {
      if (restore) {
        if (!s.syncCode) throw new Error("Paste your sync code first.");
        const res = await fetch(`${apiBase()}/api/backup`, { headers: { "x-sync-code": s.syncCode } });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error);
        if (!confirm("Replace chats, assistants and learned items with the backup?")) return;
        set((cur) => {
          const next = merge(j.data);
          // keys, permissions and downloaded models always stay as they are on this phone
          return { ...next, settings: cur.settings, localModels: cur.localModels, mcp: cur.mcp, files: { ...cur.files, ...next.files } };
        });
        setNote("Restored.");
      } else {
        const { chats, assistants, knowledge, skills, files } = get();
        const slim = chats.map((c) => ({ ...c, messages: c.messages.map((m) => ({ ...m, images: undefined, attachments: undefined })) }));
        const res = await fetch(`${apiBase()}/api/backup`, { method: "PUT", headers: { "content-type": "application/json", "x-sync-code": code() }, body: JSON.stringify({ chats: slim, assistants, knowledge, skills, files }) });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error);
        setNote("Backed up. Keep your sync code safe.");
      }
    } catch (e) {
      setNote(message(e));
    }
  };

  const testBridge = async (path?: string) => {
    try {
      const r = path ? await rpc<{ workspace: string }>("workspace", { path }) : await rpc<{ workspace: string; adb: boolean }>("info");
      setNote(`Bridge connected. Workspace: ${r.workspace}`);
    } catch (e) {
      setNote(message(e));
    }
  };

  return (
    <Screen title="Settings">
      {note && <div className="card sticky top-0 z-10">{note}</div>}
      <section className="card space-y-2">
        <b>Install on Android</b>
        {install ? (
          <button className="btn btn-primary" onClick={() => install.prompt()}>Install app</button>
        ) : (
          <p className="muted">Install the APK (releases/PocketHarness.apk), or in Chrome: ⋮ menu → “Add to Home screen” → Install.</p>
        )}
      </section>

      <section className="card space-y-3">
        <b>Appearance</b>
        <div className="flex flex-wrap gap-1.5">{THEMES.map((t) => <button key={t} className={`chip ${s.theme === t ? "chip-on" : ""}`} onClick={() => patchSettings({ theme: t, accent: "" })}>{t.replace("-", " ")}</button>)}</div>
        <p className="muted">OS style</p>
        <div className="flex flex-wrap gap-1.5">{STYLES.map((t) => <button key={t} className={`chip ${s.style === t ? "chip-on" : ""}`} onClick={() => patchSettings({ style: t })}>{t === "ios" ? <span className="normal-case">iOS</span> : t}</button>)}</div>
        <div className="flex items-center gap-3">
          <label className="muted flex items-center gap-2">Accent <input type="color" value={s.accent || "#d71921"} onChange={(e) => patchSettings({ accent: e.target.value })} /></label>
          {s.accent && <button className="chip" onClick={() => patchSettings({ accent: "" })}>reset</button>}
        </div>
        <Field label={`Text size ${s.fontSize}px`}><input type="range" className="w-full" min={12} max={20} value={s.fontSize} onChange={(e) => patchSettings({ fontSize: +e.target.value })} /></Field>
      </section>

      <section className="card space-y-2">
        <b>AI parameters</b>
        {SLIDERS.map(([k, label, min, max, step]) => (
          <Field key={k} label={`${label}: ${s.params[k]}`}>
            <input type="range" className="w-full" min={min} max={max} step={step} value={s.params[k] as number} onChange={(e) => patchSettings({ params: { ...s.params, [k]: +e.target.value } })} />
          </Field>
        ))}
        <Toggle label="Use phone GPU (experimental)" hint="Faster on some phones, unstable on others" on={s.params.gpu} onChange={(gpu) => patchSettings({ params: { ...s.params, gpu } })} />
        <Toggle label="Thinking" hint="For models that can reason first. Slower." on={s.params.thinking} onChange={(thinking) => patchSettings({ params: { ...s.params, thinking } })} />
      </section>

      <section className="card space-y-2">
        <b>Permissions</b>
        <Toggle label="Let AI use my phone" hint="Open links, apps, calls, messages. Full control needs the bridge." on={s.phoneEnabled} onChange={(phoneEnabled) => patchSettings({ phoneEnabled })} />
        <Toggle label="Let AI use the phone terminal" hint="Real shell and folder through the bridge" on={s.terminalEnabled} onChange={(terminalEnabled) => patchSettings({ terminalEnabled })} />
        <Toggle label="Ask me before each action" hint="Recommended. Always asked after the AI has read web content." on={s.confirmActions} onChange={(confirmActions) => patchSettings({ confirmActions })} />
        <Field label={`Agent step limit: ${s.maxSteps}`}><input type="range" className="w-full" min={2} max={20} value={s.maxSteps} onChange={(e) => patchSettings({ maxSteps: +e.target.value })} /></Field>
      </section>

      <section className="card space-y-2">
        <b>Phone bridge (Termux)</b>
        <ol className="muted list-decimal space-y-1 pl-5">
          <li>Install Termux from F-Droid.</li>
          <li><code>pkg install python android-tools</code>, then <code>termux-setup-storage</code></li>
          <li>Download <a className="underline" href="/bridge.py" download>bridge.py</a></li>
          <li><code className="break-all">python ~/storage/downloads/bridge.py --workspace ~/storage/shared/AIWorkspace</code></li>
          <li>Paste the printed token below. Allow “local network access” if Chrome asks.</li>
          <li>For tapping and reading the screen: turn on Developer options → Wireless debugging, then <code>adb pair</code> and <code>adb connect</code> in Termux.</li>
        </ol>
        {text(s, "bridgeUrl", "Bridge address")}
        {text(s, "bridgeToken", "Bridge token", true)}
        <button className="btn" onClick={() => testBridge()}>Test connection</button>
        <div className="flex gap-2">
          <input className="input" placeholder="~/storage/shared/MyFolder" value={folder} onChange={(e) => setFolder(e.target.value)} />
          <button className="btn" disabled={!folder} onClick={() => testBridge(folder)}>Set folder</button>
        </div>
      </section>

      <section className="card space-y-2">
        <b>Cloud and custom models</b>
        {text(s, "openrouterKey", "OpenRouter API key (stays on this phone)", true)}
        {text(s, "customUrl", "Custom endpoint (OpenAI compatible)", false, "http://127.0.0.1:8080/v1")}
        {text(s, "customKey", "Custom API key", true)}
        {text(s, "customModel", "Custom model name")}
        {s.customModel && <button className="btn" onClick={() => { patchSettings({ defaultModel: { provider: "custom", id: s.customModel, label: s.customModel } }); setNote("Custom model selected."); }}>Use this model</button>}
        <Field label="Image generation and editing via">
          <select className="input" value={s.imageProvider} onChange={(e) => patchSettings({ imageProvider: e.target.value as Settings["imageProvider"] })}>
            <option value="openrouter">OpenRouter</option>
            <option value="custom">Custom endpoint (/images)</option>
          </select>
        </Field>
        {text(s, "imageModel", "Image model")}
      </section>

      <section className="card space-y-2">
        <b>Voice</b>
        {text(s, "voiceLang", "Voice typing language", false, "en-US")}
        <p className="muted">Android voice typing may use Google&apos;s online service.</p>
        <Toggle label="Read replies aloud" on={s.speakReplies} onChange={(speakReplies) => patchSettings({ speakReplies })} />
      </section>

      <section className="card space-y-2">
        <b>App server (optional)</b>
        <p className="muted">The Android app does everything on the phone: chat, models, browsing, search, YouTube and learning need no server. A server is only used for cloud backup, if you ever host one.</p>
        {text(s, "apiBase", "Server address", false, "https://your-deployment.vercel.app")}
        <button className="btn" onClick={() => patchSettings({ apiBase: "" })}>Clear</button>
      </section>

      <section className="card space-y-2">
        <b>Backup</b>
        <p className="muted">Optional copy of chats, assistants, learned items and files on this app&apos;s server (not images, keys or models). Anyone with the code can read it.</p>
        <Field label="Sync code"><input className="input" value={s.syncCode} placeholder="Created on first backup" onChange={(e) => patchSettings({ syncCode: e.target.value.trim() })} /></Field>
        <div className="flex gap-2">
          <button className="btn" onClick={() => backup(false)}>Back up</button>
          <button className="btn" onClick={() => backup(true)}>Restore</button>
        </div>
      </section>
    </Screen>
  );
}
