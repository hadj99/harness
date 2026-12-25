"use client";
import { rpc } from "./bridge";
import { get, set } from "./store";

export const writeFile = async (path: string, content: string) => {
  set((s) => ({ files: { ...s.files, [path]: content } }));
  const s = get().settings;
  if (s.terminalEnabled && s.bridgeToken) await rpc("write", { path, content });
};

/** Runs JavaScript in a throwaway worker inside an opaque-origin frame, so it cannot read app data. */
export function runJs(code: string): Promise<string> {
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.style.display = "none";
    const worker = `const out=[];const f=(...a)=>out.push(a.map(x=>typeof x==='string'?x:JSON.stringify(x)).join(' '));console.log=console.error=console.warn=console.info=f;(async()=>{try{const r=await (0,eval)(__CODE__);if(r!==undefined)f(r)}catch(e){f(String(e))}postMessage(out.join('\\n'))})()`;
    const src = worker.replace("__CODE__", () => JSON.stringify(code)).replace(/</g, "\\x3c");
    frame.srcdoc = `<script>const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(src).replace(/</g, "\\u003c")}])));w.onmessage=e=>parent.postMessage({js:e.data},'*');setTimeout(()=>{w.terminate();parent.postMessage({js:'Stopped after 5s'},'*')},5000)</script>`;
    const done = (text: string) => {
      removeEventListener("message", on);
      clearTimeout(timer);
      frame.remove();
      resolve(text.slice(0, 8000) || "(no output)");
    };
    const on = (e: MessageEvent) => {
      if (e.source === frame.contentWindow && typeof e.data?.js === "string") done(e.data.js);
    };
    const timer = setTimeout(() => done("Timed out"), 7000);
    addEventListener("message", on);
    document.body.appendChild(frame);
  });
}

export async function runCommand(line: string): Promise<string> {
  const s = get().settings;
  if (s.bridgeToken && s.terminalEnabled) {
    const r = await rpc<{ output: string; code: number }>("exec", { cmd: line });
    return `${r.output}${r.code ? `\n(exit ${r.code})` : ""}` || "(done)";
  }
  // Built-in shell over the in-app workspace
  const files = get().files;
  const [cmd, ...rest] = line.trim().split(/\s+/);
  const arg = rest.join(" ");
  const need = (p: string) => {
    if (!(p in files)) throw new Error(`No such file: ${p}`);
    return files[p];
  };
  const drop = (p: string) => set((st) => ({ files: Object.fromEntries(Object.entries(st.files).filter(([k]) => k !== p)) }));
  switch (cmd) {
    case "":
      return "";
    case "help":
      return "ls, cat, echo text > file, touch, rm, mv, cp, grep word file, js <code>, node <file>\nConnect the Termux bridge for a real Linux shell.";
    case "ls":
      return Object.keys(files).sort().join("\n") || "(empty)";
    case "pwd":
      return "/workspace";
    case "cat":
      return need(arg);
    case "touch":
      if (!(arg in files)) await writeFile(arg, "");
      return "";
    case "rm":
      need(arg);
      drop(arg);
      return "";
    case "mv":
    case "cp":
      await writeFile(rest[1], need(rest[0]));
      if (cmd === "mv") drop(rest[0]);
      return "";
    case "grep":
      return need(rest[1]).split("\n").filter((l) => l.includes(rest[0])).join("\n");
    case "echo": {
      const m = /^([\s\S]*?)\s*>\s*(\S+)$/.exec(arg);
      if (!m) return arg;
      await writeFile(m[2], m[1].replace(/^["']|["']$/g, "") + "\n");
      return "";
    }
    case "js":
      return runJs(arg);
    case "node":
      return runJs(need(arg));
    default:
      return `Unknown command: ${cmd}. Type help.`;
  }
}
