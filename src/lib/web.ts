"use client";
import { apiBase, getLive, setLive, type Page } from "./store";
import { rememberSummary, summarizeLearning, teach } from "./knowledge";

async function api<T>(url: string): Promise<T> {
  const res = await fetch(apiBase() + url);
  const j = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
  if (!res.ok || j.error) throw new Error(j.error ?? "Request failed");
  return j as T;
}

export const search = async (q: string) =>
  (await api<{ results: { title: string; url: string; snippet: string }[] }>(`/api/search?q=${encodeURIComponent(q)}`)).results;

/** The one browser shared by the user and the AI. */
export async function browse(input: string, opts: { back?: boolean; fromUser?: boolean } = {}): Promise<Page> {
  if (!opts.fromUser && getLive().userControl) throw new Error("The user has taken control of the browser.");
  let url = input.trim();
  setLive(() => ({ pageLoading: true, pageError: "" }));
  try {
    let page: Page;
    const isUrl = /^https?:\/\//i.test(url) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(url);
    if (!isUrl) {
      const results = await search(url);
      const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
      page = {
        url: `search:${url}`,
        title: `Search: ${url}`,
        text: results.map((r, i) => `${i + 1}. ${r.title} — ${r.url}\n${r.snippet}`).join("\n"),
        links: results.map((r) => ({ text: r.title, url: r.url })),
        html: results.map((r) => `<p><a href="${esc(r.url)}"><b>${esc(r.title)}</b></a><br><small>${esc(r.url)}</small><br>${esc(r.snippet)}</p>`).join("") || "<p>No results.</p>",
      };
    } else {
      if (!/^https?:/i.test(url)) url = `https://${url}`;
      page = await api<Page>(`/api/browse?url=${encodeURIComponent(url)}`);
    }
    const prev = getLive().page;
    setLive((l) => ({ page, history: opts.back || !prev ? l.history : [...l.history.slice(-30), prev.url] }));
    return page;
  } catch (e) {
    setLive(() => ({ pageError: e instanceof Error ? e.message : String(e) }));
    throw e;
  } finally {
    setLive(() => ({ pageLoading: false }));
  }
}

export const goBack = () => {
  const h = getLive().history;
  const last = h[h.length - 1];
  if (!last) return;
  setLive(() => ({ history: h.slice(0, -1) }));
  void browse(last.replace(/^search:/, ""), { back: true, fromUser: true }).catch(() => {});
};

export const isYouTube = (u: string) => /(youtube\.com\/(watch|shorts|live)|youtu\.be\/)/i.test(u);

export async function readSource(url: string): Promise<{ title: string; text: string }> {
  if (isYouTube(url)) {
    const v = await api<{ title: string; author: string; description: string; transcript: string }>(`/api/youtube?url=${encodeURIComponent(url)}`);
    return {
      title: `YouTube: ${v.title}`,
      text: `${v.title} by ${v.author}\n${v.transcript ? `Transcript: ${v.transcript}` : `(No captions available.) Description: ${v.description}`}`,
    };
  }
  const p = await browse(url);
  return { title: p.title, text: p.text };
}

export interface LearnResult {
  item: import("./types").Knowledge;
  points: string[];
  how: string;
}

/** Reads a page or video, stores it, then works out what was actually learned. */
export async function learnFrom(url: string): Promise<LearnResult> {
  const { title, text } = await readSource(url);
  if (text.length < 80) throw new Error("There was not enough readable text at that address.");
  const item = teach(title, text, url);
  const { points, how } = await summarizeLearning(item);
  rememberSummary(item.id, points);
  return { item, points, how };
}
