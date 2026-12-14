import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { ApiCall } from "./types";

const callLog = new AsyncLocalStorage<ApiCall[]>();

/** Runs fn and collects every fetchJson call made inside it. */
export async function withCallLog<T>(fn: () => Promise<T>): Promise<{ value: T; calls: ApiCall[] }> {
  const calls: ApiCall[] = [];
  const value = await callLog.run(calls, fn);
  return { value, calls };
}

/** Hides secrets that some providers (SerpAPI) take in the query string. */
function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const key of ["api_key", "apikey", "key", "token", "access_token"]) {
      if (u.searchParams.has(key)) u.searchParams.set(key, "***");
    }
    return u.toString();
  } catch {
    return url;
  }
}

/** Adds one call to the current request's log and prints it. Used by fetchJson and the Claude provider. */
export function record(call: ApiCall) {
  callLog.getStore()?.push(call);
  const status = call.status ?? "ERR";
  console.log(`[api] ${call.provider} ${call.method} ${call.url} -> ${status} (${call.duration_ms}ms)${call.error ? ` ${call.error}` : ""}`);
}

/** fetch with a timeout and a readable error that includes the provider name. */
export async function fetchJson<T>(
  provider: string,
  url: string,
  init: RequestInit = {},
  timeoutMs = 45_000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  const base = { provider, method: (init.method ?? "GET").toUpperCase(), url: redactUrl(url) };
  let status: number | null = null;
  try {
    const res = await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
    status = res.status;
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`${provider} returned ${res.status}: ${text.slice(0, 300)}`);
    }
    record({ ...base, status, ok: true, duration_ms: Date.now() - started });
    return (text ? JSON.parse(text) : {}) as T;
  } catch (err) {
    const error =
      err instanceof Error && err.name === "AbortError"
        ? new Error(`${provider} timed out after ${timeoutMs / 1000}s`)
        : (err as Error);
    record({ ...base, status, ok: false, duration_ms: Date.now() - started, error: error.message });
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Turns "https://www.example.com/about" into "example.com". */
export function toDomain(url: string): string {
  const host = new URL(url).hostname.toLowerCase();
  return host.replace(/^www\./, "");
}

export function clean(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.replace(/\s+/g, " ").trim();
  if (!v) return null;
  if (/^(n\/?a|null|none|not (found|available|specified)|unknown|-)$/i.test(v)) return null;
  return v;
}
