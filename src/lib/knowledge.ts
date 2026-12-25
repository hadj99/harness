"use client";
import { get, set, uid } from "./store";
import { generate } from "./llm";
import type { Knowledge } from "./types";

export function teach(title: string, text: string, source: string, summary?: string[], audience = "all") {
  const item = { id: uid(), title: title.slice(0, 140), source, text: text.slice(0, 60000), summary, audience, created: Date.now(), enabled: true };
  set((s) => ({ knowledge: [item, ...s.knowledge.filter((k) => k.source !== source || source === "note")] }));
  return item;
}

/** Who an item is taught to: every assistant, or just one. */
export function setAudience(id: string, audience: string) {
  set((s) => ({ knowledge: s.knowledge.map((k) => (k.id === id ? { ...k, audience } : k)) }));
}

/** Stores the bullets produced while learning, so they show up in Library and future recalls. */
export function rememberSummary(id: string, points: string[]) {
  set((s) => ({ knowledge: s.knowledge.map((k) => (k.id === id ? { ...k, summary: points } : k)) }));
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
const STOP = new Set("the and for with that this what how you are can from have about your was were will would please tell me".split(" "));

/** Picks the most relevant pieces of what the user has taught, within a character budget. */
export function recall(query: string, budget: number, assistantId?: string): string {
  const terms = [...new Set(words(query).filter((w) => !STOP.has(w)))];
  const chunks: { title: string; text: string; tf: Map<string, number>; score: number }[] = [];
  for (const k of get().knowledge) {
    if (!k.enabled) continue;
    if (k.audience && k.audience !== "all" && k.audience !== assistantId) continue;
    for (let i = 0; i < k.text.length; i += 600) {
      const text = k.text.slice(i, i + 700);
      const tf = new Map<string, number>();
      for (const w of words(`${k.title} ${text}`)) tf.set(w, (tf.get(w) ?? 0) + 1);
      chunks.push({ title: k.title, text, tf, score: k.source === "note" ? 0.3 : 0 });
    }
  }
  for (const t of terms) {
    const df = chunks.filter((c) => c.tf.has(t)).length;
    if (!df) continue;
    const idf = Math.log(1 + chunks.length / df);
    for (const c of chunks) {
      const n = c.tf.get(t) ?? 0;
      c.score += (idf * n) / (n + 1.5);
    }
  }
  let out = "";
  for (const c of chunks.filter((c) => c.score > 0).sort((a, b) => b.score - a.score)) {
    const piece = `[${c.title}] ${c.text}\n`;
    if (out.length + piece.length > budget) {
      if (!out) out = piece.slice(0, budget);
      break;
    }
    out += piece;
  }
  return out;
}

/** Picks informative sentences without any model, so learning still reports something offline. */
export function extractPoints(text: string, max = 5): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?])\s+/).filter((s) => s.length > 25 && s.length < 400);
  if (!sentences.length) return [clean.slice(0, 220) + (clean.length > 220 ? "…" : "")];
  const freq = new Map<string, number>();
  for (const w of words(clean)) if (!STOP.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
  const scored = sentences.map((s, i) => {
    const ws = words(s).filter((w) => !STOP.has(w));
    const density = ws.reduce((sum, w) => sum + (freq.get(w) ?? 0), 0) / Math.max(ws.length, 1);
    // earlier sentences carry titles and definitions; very long ones are usually boilerplate
    return { s, score: density + Math.max(0, 2.5 - i * 0.25) - Math.max(0, s.length - 260) / 300 };
  });
  const trimmed = (s: string) => (s.length > 220 ? `${s.slice(0, 220).trimEnd()}…` : s);
  return [...scored].sort((a, b) => b.score - a.score).slice(0, max).map((x) => trimmed(x.s));
}

const SUMMARY_SYSTEM =
  "You condense source material for later recall. Reply with 3-6 short lines, each starting with '- '. Concrete key facts and takeaways only: no preamble, no closing remarks, no questions.";

/** Uses the current model to pull the key points out of a learned item; falls back to a text scan. */
export async function summarizeLearning(item: Knowledge): Promise<{ points: string[]; how: string }> {
  const model = get().settings.defaultModel;
  const ready = model && (model.provider !== "local" || get().localModels.some((m) => m.url === model.id));
  if (model && ready) {
    try {
      const out = await generate(
        model,
        [
          { role: "system", content: SUMMARY_SYSTEM },
          { role: "user", content: `Source: ${item.title}\n\n${item.text.slice(0, 8000)}\n\nWhat are the key points to remember from this?` },
        ],
        () => {},
        AbortSignal.timeout(90000),
        350,
      );
      const points = out
        .split("\n")
        .map((l) => l.replace(/^[\s>*•\-–—\d.)\]]+/, "").trim())
        .filter((l) => l.length > 8)
        .slice(0, 6);
      if (points.length >= 2) return { points, how: "read by the AI" };
    } catch {
      /* offline or too weak — use the scan below */
    }
  }
  return { points: extractPoints(item.text), how: "key lines" };
}

/** JSONL you can use to fine-tune a model on a computer. */
export function exportTraining(): string {
  const rows: unknown[] = [];
  for (const c of get().chats) {
    const msgs = c.messages.filter((m) => m.role !== "tool" && m.content).map((m) => ({ role: m.role, content: m.content }));
    if (msgs.some((m) => m.role === "assistant")) rows.push({ messages: msgs });
  }
  for (const k of get().knowledge) {
    rows.push({ messages: [{ role: "user", content: `What do you know about ${k.title}?` }, { role: "assistant", content: k.text.slice(0, 4000) }] });
  }
  return rows.map((r) => JSON.stringify(r)).join("\n");
}

export function download(name: string, text: string, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
