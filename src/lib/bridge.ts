"use client";
import { get } from "./store";

export async function rpc<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const { bridgeUrl, bridgeToken } = get().settings;
  if (!bridgeToken) throw new Error("Phone bridge is not set up (Settings → Phone bridge).");
  let res: Response;
  try {
    res = await fetch(`${bridgeUrl.replace(/\/+$/, "")}/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-bridge-token": bridgeToken },
      body: JSON.stringify({ method, params }),
    });
  } catch {
    throw new Error("Cannot reach the phone bridge. Is bridge.py running in Termux?");
  }
  const j = await res.json();
  if (!res.ok || j.error) throw new Error(j.error ?? `Bridge error ${res.status}`);
  return j as T;
}
