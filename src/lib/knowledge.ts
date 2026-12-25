"use client";
import { get, set, uid } from "./store";

export function teach(title: string, text: string, source: string) {
  const item = { id: uid(), title: title.slice(0, 140), source, text: text.slice(0, 60000), created: Date.now(), enabled: true };
  set((s) => ({ knowledge: [item, ...s.knowledge.filter((k) => k.source !== source || source === "note")] }));
  return item;
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
const STOP = new Set("the and for with that this what how you are can from have about your was were will would please tell me".split(" "));

/** Picks the most relevant pieces of what the user has taught, within a character budget. */
export function recall(query: string, budget: number): string {
  const terms = [...new Set(words(query).filter((w) => !STOP.has(w)))];
  const chunks: { title: string; text: string; tf: Map<string, number>; score: number }[] = [];
  for (const k of get().knowledge) {
    if (!k.enabled) continue;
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
