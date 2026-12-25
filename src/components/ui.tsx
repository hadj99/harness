"use client";
import type { ReactNode } from "react";

export const Screen = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="h-full overflow-y-auto p-4 pb-8">
    <div className="mx-auto max-w-xl space-y-4">
      <h2 className="display text-xl uppercase">{title}</h2>
      {children}
    </div>
  </div>
);

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block space-y-1">
    <span className="muted">{label}</span>
    {children}
  </label>
);

export function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-3 py-1.5 text-left">
      <span>
        {label}
        {hint && <span className="muted block">{hint}</span>}
      </span>
      <span className="relative h-6 w-11 flex-none rounded-full border" style={{ background: on ? "var(--accent)" : "var(--bg)", borderColor: "var(--line)" }}>
        <span className="absolute top-0.5 h-4.5 w-4.5 rounded-full" style={{ left: on ? 22 : 3, background: on ? "var(--on)" : "var(--muted)" }} />
      </span>
    </button>
  );
}

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
