"use client";
import { useSyncExternalStore } from "react";
import type { AppState, Assistant, Chat, Message } from "./types";

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const base: Assistant = {
  id: "default",
  name: "Nova",
  emoji: "●",
  role: "General assistant",
  personality: "Friendly, clear and concise.",
  model: null,
  unrestricted: false,
};

export const initial: AppState = {
  chats: [],
  activeChat: null,
  assistants: [
    base,
    { ...base, id: "coder", name: "Byte", emoji: "⌘", role: "Software engineer", personality: "Precise. Writes complete, working code." },
    { ...base, id: "scout", name: "Scout", emoji: "◎", role: "Researcher", personality: "Curious and careful. Cites sources." },
  ],
  knowledge: [],
  skills: [],
  mcp: [],
  files: {},
  localModels: [],
  settings: {
    theme: "nothing",
    style: "nothing",
    accent: "",
    fontSize: 15,
    defaultModel: null,
    params: { temperature: 0.7, topP: 0.9, topK: 40, minP: 0.05, repeatPenalty: 1.1, maxTokens: 512, context: 2048, threads: 0, gpu: false, thinking: false },
    openrouterKey: "",
    customUrl: "",
    customKey: "",
    customModel: "",
    imageProvider: "openrouter",
    imageModel: "google/gemini-2.5-flash-image",
    bridgeUrl: "http://127.0.0.1:8765",
    bridgeToken: "",
    terminalEnabled: false,
    phoneEnabled: false,
    confirmActions: true,
    maxSteps: 6,
    speakReplies: false,
    voiceLang: "en-US",
    apiBase: "",
    syncCode: "",
  },
};

let state: AppState = initial;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open("pocket-harness", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

let timer: ReturnType<typeof setTimeout> | undefined;
async function persist() {
  clearTimeout(timer);
  timer = undefined;
  try {
    const d = await idb();
    d.transaction("kv", "readwrite").objectStore("kv").put(state, "state");
  } catch (e) {
    console.warn("Could not save", e);
  }
}

export async function load() {
  if (loaded) return;
  try {
    const d = await idb();
    const saved = await new Promise<AppState | undefined>((res, rej) => {
      const r = d.transaction("kv").objectStore("kv").get("state");
      r.onsuccess = () => res(r.result as AppState | undefined);
      r.onerror = () => rej(r.error);
    });
    if (saved) state = merge(saved);
  } catch (e) {
    console.warn("Storage unavailable", e);
  }
  loaded = true;
  window.addEventListener("pagehide", () => void persist());
  emit();
}

export function merge(s: Partial<AppState>): AppState {
  return {
    ...initial,
    ...s,
    settings: { ...initial.settings, ...s.settings, params: { ...initial.settings.params, ...s.settings?.params } },
  };
}

export const get = () => state;

/* ---------- native app (offline bundle) ---------- */
/** True inside the Android WebView, which tags its user agent with PocketHarness. */
export const isNative = () => typeof navigator !== "undefined" && /PocketHarness/i.test(navigator.userAgent);

/** Where the app server lives. Change it in Settings → App server if you deploy elsewhere. */
export const APP_SERVER = "https://pocket-harness-hadj99s-projects.vercel.app";

/** Prefix for /api calls: a configured server, the bundled app's default server, or same origin. */
export function apiBase(): string {
  const s = state.settings.apiBase?.trim();
  if (s) return s.replace(/\/+$/, "");
  return isNative() ? APP_SERVER : "";
}

export function set(fn: (s: AppState) => Partial<AppState>) {
  state = { ...state, ...fn(state) };
  emit();
  timer ??= setTimeout(() => void persist(), 700);
}

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state), () => selector(initial));
}

export const useLoaded = () => useSyncExternalStore(subscribe, () => loaded, () => false);

export const patchSettings = (p: Partial<AppState["settings"]>) => set((s) => ({ settings: { ...s.settings, ...p } }));

export function newChat(assistantId = "default", title = "New chat"): Chat {
  const chat: Chat = { id: uid(), title, assistantId, messages: [], updated: Date.now() };
  set((s) => ({ chats: [chat, ...s.chats], activeChat: chat.id }));
  return chat;
}

/** A chat where several assistants reply, and can talk to each other. */
export function newGroup(memberIds: string[]): Chat {
  const names = memberIds
    .map((id) => get().assistants.find((a) => a.id === id))
    .filter(Boolean)
    .map((a) => `${(a as Assistant).emoji} ${(a as Assistant).name}`)
    .join(" ");
  const chat: Chat = { id: uid(), title: names || "Group", assistantId: "group", members: memberIds, messages: [], updated: Date.now() };
  set((s) => ({ chats: [chat, ...s.chats], activeChat: chat.id }));
  return chat;
}

export const patchChat = (id: string, fn: (c: Chat) => Partial<Chat>) =>
  set((s) => ({ chats: s.chats.map((c) => (c.id === id ? { ...c, ...fn(c), updated: Date.now() } : c)) }));

export function addMessage(chatId: string, m: Omit<Message, "id">): string {
  const id = uid();
  patchChat(chatId, (c) => ({ messages: [...c.messages, { ...m, id }] }));
  return id;
}

export const patchMessage = (chatId: string, id: string, p: Partial<Message>) =>
  patchChat(chatId, (c) => ({ messages: c.messages.map((m) => (m.id === id ? { ...m, ...p } : m)) }));

/* ---------- live (not saved) state ---------- */
export interface Confirm {
  title: string;
  detail: string;
  resolve: (ok: boolean) => void;
}
export interface Page {
  url: string;
  title: string;
  text: string;
  html: string;
  links: { text: string; url: string }[];
}
export interface Live {
  running: Record<string, string>; // chatId -> status
  confirms: Confirm[];
  page: Page | null;
  pageLoading: boolean;
  pageError: string;
  history: string[];
  userControl: boolean;
  loading: string; // model loading status
  tab: string;
}

let live: Live = { running: {}, confirms: [], page: null, pageLoading: false, pageError: "", history: [], userControl: false, loading: "", tab: "chat" };
const liveListeners = new Set<() => void>();
export const getLive = () => live;
export function setLive(fn: (l: Live) => Partial<Live>) {
  live = { ...live, ...fn(live) };
  liveListeners.forEach((l) => l());
}
export function useLive<T>(selector: (l: Live) => T): T {
  return useSyncExternalStore(
    (l) => {
      liveListeners.add(l);
      return () => {
        liveListeners.delete(l);
      };
    },
    () => selector(live),
    () => selector(live),
  );
}

export const askConfirm = (title: string, detail: string, onYes?: () => void) =>
  new Promise<boolean>((resolve) =>
    setLive((l) => ({
      confirms: [
        ...l.confirms,
        {
          title,
          detail,
          resolve: (ok) => {
            if (ok) onYes?.(); // runs inside the tap, so Android allows opening other apps
            resolve(ok);
          },
        },
      ],
    })),
  );
