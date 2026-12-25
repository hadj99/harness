"use client";
import { isNative } from "./store";

/** JS side of the Android bridge (MainActivity.NativeBridge). */

export interface NativeResponse {
  status: number;
  body: string;
  /** Selected response headers the native side passes back (e.g. mcp-session-id). */
  session?: string | null;
}

interface Pending {
  resolve: (v: NativeResponse) => void;
  reject: (e: Error) => void;
}

const pending = new Map<number, Pending>();
let seq = 0;

declare global {
  interface Window {
    __nativeHTTP?: (id: number, payload: string) => void;
    __nativePhone?: (id: number, output: string) => void;
    Native?: { fetch: (id: number, url: string, method: string, body: string) => void; phone: (id: number, action: string, value: string, body: string) => void };
  }
}

if (typeof window !== "undefined") {
  window.__nativeHTTP = (id, payload) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    try {
      const j = JSON.parse(payload) as { s: number; b: string; h?: Record<string, string> };
      if (j.s >= 200 && j.s < 400) p.resolve({ status: j.s, body: j.b ?? "", session: j.h?.["mcp-session-id"] ?? null });
      else p.reject(new Error(`The site answered ${j.s}.`));
    } catch (e) {
      p.reject(e instanceof Error ? e : new Error(String(e)));
    }
  };
  window.__nativePhone = (id, output) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    p.resolve({ status: 200, body: output });
  };
}

export function nativeAvailable(): boolean {
  return isNative() && typeof window !== "undefined" && typeof window.Native?.fetch === "function";
}

export function nativeFetch(url: string, method = "GET", body = ""): Promise<NativeResponse> {
  if (!nativeAvailable()) return Promise.reject(new Error("Native bridge unavailable"));
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    window.Native!.fetch(id, url, method, body);
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error("The request timed out."));
      }
    }, 30000);
  });
}

/** Opens the dialer, maps, another app, sets the clipboard… see NativeBridge.phone. */
export function nativePhone(action: string, value: string, body = ""): Promise<string> {
  if (!nativeAvailable()) return Promise.reject(new Error("Native bridge unavailable"));
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: (v) => resolve(v.body), reject });
    window.Native!.phone(id, action, value, body);
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error("The phone did not answer."));
      }
    }, 15000);
  });
}
