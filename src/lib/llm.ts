"use client";
import type { Wllama, ChatCompletionMessage } from "@wllama/wllama";
import { get, set, setLive } from "./store";
import type { ModelRef, Params } from "./types";

export interface LLMMessage {
  role: "system" | "user" | "assistant";
  content: string;
  images?: string[];
  audio?: string[];
}

let engine: Wllama | null = null;
let loadedKey = "";

async function makeEngine() {
  const { Wllama } = await import("@wllama/wllama");
  return new Wllama(
    { default: new URL("/wllama.wasm", location.origin).href },
    { allowOffline: true, suppressNativeLog: true, parallelDownloads: 2 },
  );
}

// Only one on-device generation can run at a time, so calls queue up.
let queue: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

async function ensureLoaded(url: string, p: Params, signal?: AbortSignal) {
  const key = [url, p.context, p.threads, p.gpu].join("|");
  if (engine?.isModelLoaded() && loadedKey === key) return engine;
  if (engine) await engine.exit().catch(() => {});
  engine = await makeEngine();
  loadedKey = "";
  const opts = { n_ctx: p.context, n_threads: p.threads || undefined, n_gpu_layers: p.gpu ? undefined : 0 };
  setLive(() => ({ loading: "Loading model…" }));
  try {
    if (url.startsWith("file:")) {
      throw new Error("This model came from a file. Import the .gguf again in Models (the phone does not keep access after a restart).");
    }
    await engine.loadModelFromUrl(url, {
      ...opts,
      useCache: true,
      signal,
      progressCallback: ({ loaded, total }) =>
        setLive(() => ({ loading: loaded < total ? `Downloading ${Math.round((loaded / total) * 100)}%` : "Loading into memory…" })),
    } as Parameters<Wllama["loadModelFromUrl"]>[1]);
    loadedKey = key;
  } finally {
    setLive(() => ({ loading: "" }));
  }
  return engine;
}

export const downloadModel = (url: string, label: string) =>
  locked(async () => {
    await navigator.storage?.persist?.().catch(() => false);
    const e = await ensureLoaded(url, get().settings.params);
    const cached = await e.modelManager.getModels();
    const size = cached.find((m) => m.url === url)?.size ?? 0;
    set((s) => ({
      localModels: [...s.localModels.filter((m) => m.url !== url), { url, label, size }],
      settings: { ...s.settings, defaultModel: s.settings.defaultModel ?? { provider: "local", id: url, label } },
    }));
  });

export const importModelFile = (files: File[]) =>
  locked(async () => {
    const p = get().settings.params;
    if (engine) await engine.exit().catch(() => {});
    engine = await makeEngine();
    const url = `file:${files[0].name}`;
    setLive(() => ({ loading: "Loading file into memory…" }));
    try {
      await engine.loadModel(files, { n_ctx: p.context, n_threads: p.threads || undefined, n_gpu_layers: p.gpu ? undefined : 0 });
      loadedKey = [url, p.context, p.threads, p.gpu].join("|");
    } finally {
      setLive(() => ({ loading: "" }));
    }
    const label = files[0].name.replace(/\.gguf$/i, "");
    set((s) => ({
      localModels: [...s.localModels.filter((m) => m.url !== url), { url, label, size: files[0].size }],
      settings: { ...s.settings, defaultModel: { provider: "local", id: url, label } },
    }));
  });

export const removeModel = (url: string) =>
  locked(async () => {
    const e = engine ?? (await makeEngine());
    const models = await e.modelManager.getModels({ includeInvalid: true });
    await models.find((m) => m.url === url)?.remove();
    if (loadedKey.startsWith(url + "|")) {
      await engine?.exit().catch(() => {});
      engine = null;
      loadedKey = "";
    }
    set((s) => ({
      localModels: s.localModels.filter((m) => m.url !== url),
      settings: { ...s.settings, defaultModel: s.settings.defaultModel?.id === url ? null : s.settings.defaultModel },
    }));
  });

export function endpoint(provider: "openrouter" | "custom") {
  const s = get().settings;
  if (provider === "openrouter") {
    if (!s.openrouterKey) throw new Error("Add your OpenRouter key in Settings.");
    return { base: "https://openrouter.ai/api/v1", key: s.openrouterKey };
  }
  if (!s.customUrl) throw new Error("Add your custom endpoint URL in Settings.");
  return { base: s.customUrl.replace(/\/+$/, ""), key: s.customKey };
}

export async function apiPost(provider: "openrouter" | "custom", path: string, body: unknown, signal?: AbortSignal) {
  const { base, key } = endpoint(provider);
  const res = await fetch(base + path, {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
}

const toApi = (m: LLMMessage) =>
  m.images?.length || m.audio?.length
    ? {
        role: m.role,
        content: [
          { type: "text", text: m.content },
          ...(m.images ?? []).map((url) => ({ type: "image_url", image_url: { url } })),
          ...(m.audio ?? []).map((data) => ({ type: "input_audio", input_audio: { data, format: "wav" } })),
        ],
      }
    : { role: m.role, content: m.content };

export async function generate(
  model: ModelRef,
  messages: LLMMessage[],
  onText: (full: string) => void,
  signal: AbortSignal,
  maxTokens?: number,
): Promise<string> {
  const p = get().settings.params;
  let out = "";
  let last = 0;
  const push = (t: string) => {
    out += t;
    if (Date.now() - last > 120) {
      last = Date.now(); // throttled so weak phones stay smooth
      onText(out);
    }
  };
  const common = { temperature: p.temperature, top_p: p.topP, max_tokens: maxTokens ?? p.maxTokens };

  if (model.provider === "local") {
    await locked(async () => {
      signal.throwIfAborted();
      const e = await ensureLoaded(model.id, p, signal);
      await e.createChatCompletion({
        ...common,
        messages: messages.map((m) => ({ role: m.role, content: m.content })) as ChatCompletionMessage[],
        top_k: p.topK,
        min_p: p.minP,
        penalty_repeat: p.repeatPenalty,
        chat_template_kwargs: { enable_thinking: p.thinking },
        abortSignal: signal,
        stream: true,
        onData: (c) => push(c.choices[0]?.delta?.content ?? ""),
      });
    });
  } else {
    const res = await apiPost(model.provider, "/chat/completions", { ...common, model: model.id, messages: messages.map(toApi), stream: true }, signal);
    if (!res.headers.get("content-type")?.includes("event-stream")) {
      const j = await res.json();
      out = j.choices?.[0]?.message?.content ?? "";
    } else {
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop()!;
        for (const line of lines) {
          if (!line.startsWith("data:") || line.includes("[DONE]")) continue;
          try {
            push(JSON.parse(line.slice(5)).choices?.[0]?.delta?.content ?? "");
          } catch {
            /* keep-alive or partial line */
          }
        }
      }
    }
  }
  onText(out);
  return out;
}
