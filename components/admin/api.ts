"use client";
/** Small fetch helper for admin screens: returns JSON or throws the API's error message. */
export async function api<T = unknown>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(url, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: init?.body ? { "content-type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message ?? `Request failed (${r.status})`);
  return j as T;
}

export function fmtTime(iso: string | null | undefined) {
  if (!iso) return "–";
  return new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
}

export const btn = "rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-panel-2 disabled:opacity-40";
export const btnPrimary = "rounded-lg bg-accent px-3 py-1.5 text-sm font-bold text-accent-ink disabled:opacity-40";
export const btnDanger = "rounded-lg border border-miss/60 px-3 py-1.5 text-sm text-miss disabled:opacity-40";
export const input = "rounded-lg border border-line bg-ink px-2 py-1.5 text-sm";
