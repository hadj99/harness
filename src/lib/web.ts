"use client";
import { apiBase, getLive, setLive, type Page } from "./store";
import { rememberSummary, summarizeLearning, teach } from "./knowledge";
import { nativeAvailable, nativeFetch } from "./native";
import { decode, parsePage } from "./html";

async function api<T>(url: string): Promise<T> {
  const res = await fetch(apiBase() + url);
  const j = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
  if (!res.ok || j.error) throw new Error(j.error ?? "Request failed");
  return j as T;
}

/* ---- search: server route when hosted, native fetch inside the Android app ---- */
const tag = (s: string, t: string) =>
  decode(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(s)?.[1] ?? "").replace(/<[^>]+>/g, "").trim();

function parseSearchFeed(body: string) {
  return [...body.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map((m) => ({ title: tag(m[1], "title"), url: tag(m[1], "link"), snippet: tag(m[1], "description") }))
    .filter((r) => r.url)
    .slice(0, 8);
}

/** Wikipedia fallback; only called from the native path. */
async function wikiResults(q: string): Promise<{ title: string; url: string; snippet: string }[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srsearch=${encodeURIComponent(q)}`;
  const j = JSON.parse((await nativeFetch(url)).body) as { query?: { search?: { title: string; snippet: string }[] } };
  return (j.query?.search ?? []).slice(0, 8).map((s) => ({
    title: s.title,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, "_"))}`,
    snippet: decode(s.snippet.replace(/<[^>]+>/g, "")),
  }));
}

export const search = async (q: string): Promise<{ title: string; url: string; snippet: string }[]> => {
  if (nativeAvailable()) {
    const res = await nativeFetch(`https://www.bing.com/search?format=rss&q=${encodeURIComponent(q)}`);
    const results = parseSearchFeed(res.body);
    if (results.length) return results;
    return wikiResults(q);
  }
  return (await api<{ results: { title: string; url: string; snippet: string }[] }>(`/api/search?q=${encodeURIComponent(q)}`)).results;
};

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
      if (nativeAvailable()) {
        const res = await nativeFetch(url);
        const looksHtml = /^\s*(<!doctype|<html|<head|<body)/i.test(res.body) || /<\/(div|p|html)>/i.test(res.body.slice(-400));
        page = looksHtml
          ? { url, ...parsePage(res.body, url) }
          : {
              url,
              title: url,
              text: res.body.slice(0, 60000),
              links: [],
              html: `<pre style="white-space:pre-wrap">${res.body.slice(0, 60000).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`,
            };
      } else {
        page = await api<Page>(`/api/browse?url=${encodeURIComponent(url)}`);
      }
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

interface YouTubeInfo {
  title: string;
  author: string;
  description: string;
  transcript: string;
}

async function youtubeNative(url: string): Promise<YouTubeInfo> {
  const id = /(?:v=|youtu\.be\/|shorts\/|live\/|embed\/)([\w-]{11})/.exec(url)?.[1];
  if (!id) throw new Error("Not a YouTube video link");
  const body = JSON.stringify({ context: { client: { clientName: "ANDROID", clientVersion: "20.10.38" } }, videoId: id });
  const j = JSON.parse((await nativeFetch("https://www.youtube.com/youtubei/v1/player", "POST", body)).body) as {
    videoDetails?: { title?: string; author?: string; shortDescription?: string };
    captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: { baseUrl: string; languageCode: string; kind?: string }[] } };
  };
  const tracks = j.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const track =
    tracks.find((t) => t.languageCode.startsWith("en") && t.kind !== "asr") ??
    tracks.find((t) => t.languageCode.startsWith("en")) ??
    tracks[0];
  let transcript = "";
  if (track) {
    const xml = (await nativeFetch(track.baseUrl)).body;
    transcript = [...xml.matchAll(/<(?:p|text)\b[^>]*>([\s\S]*?)<\/(?:p|text)>/g)]
      .map((m) => decode(decode(m[1].replace(/<[^>]+>/g, ""))))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80000);
  }
  if (!j.videoDetails?.title && !transcript) {
    throw new Error("YouTube refused the request. Paste the transcript into Library → Teach instead.");
  }
  return {
    title: j.videoDetails?.title ?? id,
    author: j.videoDetails?.author ?? "",
    description: (j.videoDetails?.shortDescription ?? "").slice(0, 3000),
    transcript,
  };
}

export async function readSource(url: string): Promise<{ title: string; text: string }> {
  if (isYouTube(url)) {
    const v = nativeAvailable() ? await youtubeNative(url) : await api<YouTubeInfo>(`/api/youtube?url=${encodeURIComponent(url)}`);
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
export async function learnFrom(url: string, audience = "all"): Promise<LearnResult> {
  const { title, text } = await readSource(url);
  if (text.length < 80) throw new Error("There was not enough readable text at that address.");
  const item = teach(title, text, url, undefined, audience);
  const { points, how } = await summarizeLearning(item);
  rememberSummary(item.id, points);
  return { item, points, how };
}
