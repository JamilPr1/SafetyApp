// API client: bearer token, offline cache for reads, offline queue for safety writes.
import { useSyncExternalStore } from "react";

import { storage } from "@/src/utils/storage";

export const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL ?? "";
export const BASE = `${BACKEND}/api`;
export const TOKEN_KEY = "auth_token";
const QUEUE_KEY = "offline_queue";
const CACHE_PATHS = ["/auth/me", "/vans", "/group", "/family", "/alerts", "/children"];

let token = "";
let onUnauthorized: () => void = () => {};
let offline = false;
const listeners = new Set<() => void>();

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function setToken(value: string) {
  token = value;
}
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}
export function authHeader(): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function setOffline(value: boolean) {
  if (offline === value) return;
  offline = value;
  listeners.forEach((l) => l());
}
export function useOffline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => offline,
    () => offline,
  );
}

type Opts = { method?: string; body?: unknown; form?: Record<string, string> };

export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: opts.method ?? (opts.body || opts.form ? "POST" : "GET"),
      headers: {
        ...authHeader(),
        ...(opts.form ? { "Content-Type": "application/x-www-form-urlencoded" } : opts.body ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.form ? new URLSearchParams(opts.form).toString() : opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch (e) {
    setOffline(true);
    throw e;
  }
  setOffline(false);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    const d = (data as any)?.detail;
    throw new ApiError(res.status, typeof d === "string" ? d : Array.isArray(d) ? d.map((x: any) => x.msg).join(", ") : `HTTP ${res.status}`);
  }
  return data as T;
}

// Read with offline fallback: the last good answer stays viewable without a connection.
export async function apiCached<T = any>(path: string): Promise<T> {
  try {
    const data = await api<T>(path);
    await storage.setItem(`cache_${path}`, JSON.stringify(data));
    return data;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const raw = await storage.getItem(`cache_${path}`, "");
    if (raw) return JSON.parse(raw) as T;
    throw e;
  }
}

type Queued = { path: string; body: unknown };

async function readQueue(): Promise<Queued[]> {
  const raw = await storage.getItem(QUEUE_KEY, "");
  return raw ? (JSON.parse(raw) as Queued[]) : [];
}

// Safety writes (location points, SOS, check-in): sent now, or kept and sent when the phone is back online.
export async function sendOrQueue(path: string, body: unknown = {}): Promise<{ queued: boolean }> {
  try {
    await api(path, { method: "POST", body });
    flushQueue();
    return { queued: false };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const q = await readQueue();
    q.push({ path, body });
    await storage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-500)));
    return { queued: true };
  }
}

let flushing = false;
export async function flushQueue(): Promise<void> {
  if (flushing || !token) return;
  flushing = true;
  try {
    let q = await readQueue();
    while (q.length) {
      try {
        await api(q[0].path, { method: "POST", body: q[0].body });
      } catch (e) {
        if (!(e instanceof ApiError)) break; // still offline: keep everything
      }
      // Re-read so points queued during the request are not lost.
      q = (await readQueue()).slice(1);
      await storage.setItem(QUEUE_KEY, JSON.stringify(q));
    }
  } finally {
    flushing = false;
  }
}

export async function clearLocalData(): Promise<void> {
  await storage.removeItem(QUEUE_KEY);
  for (const p of CACHE_PATHS) await storage.removeItem(`cache_${p}`);
}
