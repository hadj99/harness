"use client";
import { useState } from "react";
import { get, newChat, set, useStore } from "@/lib/store";
import { send } from "@/lib/agent";
import { runCommand, writeFile } from "@/lib/terminal";
import { rpc } from "@/lib/bridge";
import { download } from "@/lib/knowledge";
import { go } from "./App";
import { message } from "./ui";

function preview(files: Record<string, string>, entry: string) {
  return files[entry]
    .replace(/<link[^>]+href=["'](?:\.\/)?([\w./-]+\.css)["'][^>]*>/g, (m, f) => (files[f] ? `<style>${files[f]}</style>` : m))
    .replace(/<script[^>]+src=["'](?:\.\/)?([\w./-]+\.js)["'][^>]*><\/script>/g, (m, f) => (files[f] ? `<script>${files[f]}</script>` : m));
}

export default function CodeView() {
  const files = useStore((s) => s.files);
  const settings = useStore((s) => s.settings);
  const [view, setView] = useState<"files" | "preview" | "terminal">("files");
  const [current, setCurrent] = useState("");
  const [log, setLog] = useState("");
  const [cmd, setCmd] = useState("");
  const [prompt, setPrompt] = useState("");
  const [note, setNote] = useState("");
  const names = Object.keys(files).sort();
  const file = current in files ? current : names[0];
  const html = file?.endsWith(".html") ? file : names.find((n) => n.endsWith(".html"));
  const phone = settings.terminalEnabled && !!settings.bridgeToken;

  const pull = async () => {
    try {
      const { files: list } = await rpc<{ files: string[] }>("ls");
      const out: Record<string, string> = {};
      for (const p of list.filter((p) => /\.(html|css|js|ts|tsx|py|md|txt|json|sh)$/i.test(p)).slice(0, 80)) out[p] = (await rpc<{ output: string }>("read", { path: p })).output;
      set((s) => ({ files: { ...s.files, ...out } }));
      setNote(`Loaded ${Object.keys(out).length} files from the phone.`);
    } catch (e) {
      setNote(message(e));
    }
  };

  const run = async (line: string) => {
    setCmd("");
    let out: string;
    try {
      out = await runCommand(line);
    } catch (e) {
      out = message(e);
    }
    setLog((l) => `${l}$ ${line}\n${out}\n`.slice(-20000));
  };

  return (
    <div className="flex h-full flex-col gap-2 p-2">
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!prompt.trim()) return;
          const c = newChat("coder");
          void send(c.id, prompt, "code");
          setPrompt("");
          go("chat");
        }}
      >
        <input className="input" placeholder="Describe a website or app to build" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <button className="btn btn-primary">Build</button>
      </form>
      <div className="flex gap-1.5 overflow-x-auto">
        {(["files", "preview", "terminal"] as const).map((v) => <button key={v} className={`chip ${view === v ? "chip-on" : ""}`} onClick={() => setView(v)}>{v}</button>)}
        <button className="chip" onClick={() => { const n = window.prompt("File name"); if (n) { setCurrent(n); void writeFile(n, get().files[n] ?? "").catch((e) => setNote(message(e))); setView("files"); } }}>+ file</button>
        {phone && <button className="chip" onClick={pull}>sync from phone</button>}
      </div>
      <div className="muted">{note || (phone ? "Workspace: your phone folder (via Termux bridge)" : "Workspace: stored inside the app. Connect the bridge in Settings to use a phone folder.")}</div>

      {view === "files" && (
        <>
          <div className="flex gap-1.5 overflow-x-auto">
            {names.map((n) => <button key={n} className={`chip !normal-case ${n === file ? "chip-on" : ""}`} onClick={() => setCurrent(n)}>{n}</button>)}
          </div>
          {file ? (
            <>
              <textarea
                aria-label={file}
                spellCheck={false}
                className="input min-h-0 flex-1 resize-none font-mono text-xs"
                value={files[file]}
                onChange={(e) => set((s) => ({ files: { ...s.files, [file]: e.target.value } }))}
              />
              <div className="flex gap-2">
                <button className="btn" onClick={() => writeFile(file, files[file]).then(() => setNote("Saved."), (e) => setNote(message(e)))}>Save</button>
                <button className="btn" onClick={() => download(file.split("/").pop()!, files[file])}>Download</button>
                <button className="btn ml-auto" onClick={() => confirm(`Remove ${file} from the app?`) && set((s) => ({ files: Object.fromEntries(Object.entries(s.files).filter(([k]) => k !== file)) }))}>Remove</button>
              </div>
            </>
          ) : (
            <p className="muted">No files yet. Ask for a website above, or add a file.</p>
          )}
        </>
      )}
      {view === "preview" &&
        (html ? (
          <iframe title="preview" sandbox="allow-scripts allow-forms allow-modals" srcDoc={preview(files, html)} className="min-h-0 flex-1 rounded-xl bg-white" />
        ) : (
          <p className="muted">Create an .html file to preview it here.</p>
        ))}
      {view === "terminal" && (
        <>
          <pre className="card min-h-0 flex-1 overflow-auto whitespace-pre-wrap font-mono text-xs">{log || (phone ? "Phone shell ready." : "Built-in shell. Type help.") + "\n"}</pre>
          <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); void run(cmd); }}>
            <input className="input font-mono" placeholder="command" autoCapitalize="off" autoCorrect="off" value={cmd} onChange={(e) => setCmd(e.target.value)} />
            <button className="btn">Run</button>
          </form>
        </>
      )}
    </div>
  );
}
