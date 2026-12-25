"use client";
import { useEffect, useMemo, useState } from "react";
import { newChat, setLive, useLive } from "@/lib/store";
import { browse, goBack, learnFrom } from "@/lib/web";
import { send } from "@/lib/agent";
import { go } from "./App";
import { message } from "./ui";

// Page scripts are blocked by CSP; only this link/form relay (with the nonce) may run.
function frameDoc(html: string, base: string) {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const relay = `addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]');if(!a)return;e.preventDefault();parent.postMessage({nav:a.href},'*')},true);addEventListener('submit',e=>{e.preventDefault();const f=e.target;if((f.method||'get').toLowerCase()!=='get')return parent.postMessage({blocked:1},'*');const u=new URL(f.action||document.baseURI);u.search=new URLSearchParams(new FormData(f));parent.postMessage({nav:u.href},'*')},true)`;
  const safeBase = base.startsWith("search:") ? "about:blank" : base.replace(/"/g, "%22");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="script-src 'nonce-${nonce}'; object-src 'none'; frame-src 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="${safeBase}"><style>body{font:16px system-ui;padding:8px;background:#fff;color:#111;overflow-wrap:anywhere}img,video,table,pre{max-width:100%!important;height:auto}p{margin:.8em 0}</style><script nonce="${nonce}">${relay}</script>${html}`;
}

export default function BrowserView() {
  const page = useLive((l) => l.page);
  const loading = useLive((l) => l.pageLoading);
  const error = useLive((l) => l.pageError);
  const control = useLive((l) => l.userControl);
  const canBack = useLive((l) => l.history.length > 0);
  const [url, setUrl] = useState(page?.url.replace(/^search:/, "") ?? "");
  const [reader, setReader] = useState(false);
  const [note, setNote] = useState("");
  const doc = useMemo(() => (page ? frameDoc(page.html, page.url) : ""), [page]);

  const open = (u: string) => {
    setNote("");
    void browse(u, { fromUser: true }).catch(() => {});
  };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- keep the address bar in sync with the page the AI navigated to
  useEffect(() => setUrl(page?.url.replace(/^search:/, "") ?? ""), [page]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      const frame = document.getElementById("ai-browser") as HTMLIFrameElement | null;
      if (!frame || e.source !== frame.contentWindow) return;
      if (typeof e.data?.nav === "string" && /^https?:/.test(e.data.nav)) void browse(e.data.nav, { fromUser: true }).catch(() => {});
      if (e.data?.blocked) setNote("This form needs sign-in or JavaScript. Use “Open in Chrome”.");
    };
    addEventListener("message", on);
    return () => removeEventListener("message", on);
  }, []);

  const web = page && /^https?:/.test(page.url);

  return (
    <div className="flex h-full flex-col gap-2 p-2">
      <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (url.trim()) open(url); }}>
        <button type="button" className="btn !px-3" aria-label="Back" disabled={!canBack} onClick={goBack}>←</button>
        <input className="input" placeholder="Search or type a web address" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="btn btn-primary !px-3">Go</button>
      </form>
      <div className="flex gap-1.5 overflow-x-auto">
        <button className={`chip ${control ? "chip-on" : ""}`} onClick={() => setLive(() => ({ userControl: !control }))}>
          {control ? "You have control · give back to AI" : "Take control"}
        </button>
        <button className={`chip ${reader ? "chip-on" : ""}`} onClick={() => setReader(!reader)}>AI&apos;s text view</button>
        {web && <button className="chip" onClick={() => { setNote("Learning…"); learnFrom(page.url).then(({ item, points, how }) => setNote(`Learned “${item.title}” (${how}):\n${points.map((p) => `• ${p}`).join("\n")}`), (e) => setNote(message(e))); }}>Teach AI this page</button>}
        {web && <button className="chip" onClick={() => { const c = newChat(); void send(c.id, `Summarize ${page.url}`, "web"); go("chat"); }}>Summarize</button>}
        {web && <a className="chip" href={page.url} target="_blank" rel="noopener noreferrer">Open in Chrome</a>}
      </div>
      {(note || error) && <div className="muted whitespace-pre-line">{error || note}</div>}
      {loading && <div className="muted animate-pulse">● Loading…</div>}
      <div className="min-h-0 flex-1 overflow-hidden rounded-xl border" style={{ borderColor: "var(--line)" }}>
        {!page ? (
          <div className="dots h-full p-6 text-center">
            <div className="display text-2xl">SHARED BROWSER</div>
            <p className="muted mt-2">The AI browses here and you watch. Tap links or type an address whenever you like. Take control to stop the AI from changing the page. Pages are shown without their scripts, so sign-ins and app-like sites need “Open in Chrome”.</p>
          </div>
        ) : reader ? (
          <pre className="h-full overflow-auto whitespace-pre-wrap p-3 text-sm">{page.title + "\n\n" + page.text}</pre>
        ) : (
          <iframe id="ai-browser" title={page.title} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={doc} className="h-full w-full bg-white" />
        )}
      </div>
    </div>
  );
}
