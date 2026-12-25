"use client";

export interface Device {
  ram: number; // GB, browsers cap this at 8
  ramKnown: boolean;
  cores: number;
  freeGB: number;
  webgpu: boolean;
  isolated: boolean;
  android: boolean;
}

export async function detectDevice(): Promise<Device> {
  const nav = navigator as Navigator & { deviceMemory?: number; gpu?: { requestAdapter(): Promise<unknown> } };
  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  const adapter = await nav.gpu?.requestAdapter().catch(() => null);
  return {
    ram: nav.deviceMemory ?? 4,
    ramKnown: nav.deviceMemory !== undefined,
    cores: nav.hardwareConcurrency || 4,
    freeGB: est?.quota ? (est.quota - (est.usage ?? 0)) / 1e9 : 0,
    webgpu: !!adapter,
    isolated: window.crossOriginIsolated,
    android: /android/i.test(navigator.userAgent),
  };
}

const hf = (repo: string, file: string) => `https://huggingface.co/${repo}/resolve/main/${file}`;

export interface Pick {
  label: string;
  url: string;
  mb: number;
  minRam: number;
  good: string;
}

export const CATALOG: Pick[] = [
  { label: "SmolLM2 135M", url: hf("unsloth/SmolLM2-135M-Instruct-GGUF", "SmolLM2-135M-Instruct-Q4_K_M.gguf"), mb: 105, minRam: 1, good: "Very weak phones, quick replies" },
  { label: "Gemma 3 270M", url: hf("unsloth/gemma-3-270m-it-GGUF", "gemma-3-270m-it-Q4_K_M.gguf"), mb: 253, minRam: 2, good: "Tiny, simple tasks" },
  { label: "SmolLM2 360M", url: hf("bartowski/SmolLM2-360M-Instruct-GGUF", "SmolLM2-360M-Instruct-Q4_K_M.gguf"), mb: 270, minRam: 2, good: "Fast basic chat" },
  { label: "Qwen3 0.6B", url: hf("unsloth/Qwen3-0.6B-GGUF", "Qwen3-0.6B-Q4_K_M.gguf"), mb: 397, minRam: 3, good: "Best small all-rounder, tools" },
  { label: "Qwen3.5 0.8B", url: hf("unsloth/Qwen3.5-0.8B-GGUF", "Qwen3.5-0.8B-Q4_K_M.gguf"), mb: 533, minRam: 4, good: "Newer, smarter small model" },
  { label: "Llama 3.2 1B", url: hf("bartowski/Llama-3.2-1B-Instruct-GGUF", "Llama-3.2-1B-Instruct-Q4_K_M.gguf"), mb: 808, minRam: 4, good: "Chat and writing" },
  { label: "Qwen2.5 Coder 1.5B", url: hf("bartowski/Qwen2.5-Coder-1.5B-Instruct-GGUF", "Qwen2.5-Coder-1.5B-Instruct-Q4_K_M.gguf"), mb: 986, minRam: 6, good: "Coding websites and apps" },
  { label: "Qwen3.5 2B", url: hf("unsloth/Qwen3.5-2B-GGUF", "Qwen3.5-2B-Q4_K_M.gguf"), mb: 1281, minRam: 6, good: "Agent tasks, reasoning" },
  { label: "Llama 3.2 3B", url: hf("bartowski/Llama-3.2-3B-Instruct-GGUF", "Llama-3.2-3B-Instruct-Q4_K_M.gguf"), mb: 2019, minRam: 8, good: "Strong phones only, slower" },
];

export function fit(mb: number, d: Device): "great" | "ok" | "heavy" {
  const budget = d.ram * 1024;
  const need = mb * 1.3 + 250;
  return need < budget * 0.25 ? "great" : need < budget * 0.45 ? "ok" : "heavy";
}

export function recommended(d: Device): Pick {
  const ok = CATALOG.filter((m) => m.minRam <= d.ram && fit(m.mb, d) !== "heavy" && !m.label.includes("Coder"));
  return ok[ok.length - 1] ?? CATALOG[0];
}
