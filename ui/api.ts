// Browser-side API client. Types come straight from the backend (type-only imports).

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** The parsed JSON error body (e.g. `warnings` from /api/babcia/compose). */
    public data?: Record<string, unknown> & { warnings?: unknown[] },
  ) {
    super(message);
  }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await request<T>(path, body);
  } catch (e) {
    // The grandma's session ended (the server restarted or the demo was reset): her view has no
    // PIN, so start a new session for her and try once more, instead of failing silently.
    if (e instanceof ApiError && e.status === 401 && path.startsWith("/api/babcia/")) {
      await request("/api/session/switch", { role: "babcia" });
      return request<T>(path, body);
    }
    throw e;
  }
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    credentials: "same-origin",
  });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const message = (data as { error?: string }).error ?? `Błąd ${res.status}`;
    throw new ApiError(res.status, message, data as ApiError["data"]);
  }
  return data as T;
}

export type Role = "babcia" | "opiekun" | "bank";
export type SessionInfo = { role: Role | null; mode: "supervised" | "self"; ownerName: string };

export function getSession(): Promise<SessionInfo> {
  return api<SessionInfo>("/api/session");
}

/** Switch to `role` unless the cookie already holds it. Babcia and bank need no PIN. */
export async function ensureRole(role: Role): Promise<SessionInfo> {
  const current = await getSession();
  if (current.role === role) return current;
  await api("/api/session/switch", { role });
  return getSession();
}

/**
 * Poll an endpoint while the tab is visible. `fn` may change between renders; the latest
 * one is always used. Returns the last good value, the last error and a manual refresh.
 */
export function usePoll<T>(fn: (() => Promise<T>) | null, intervalMs: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const inFlight = useRef(false);
  const again = useRef(false);

  const refresh = useCallback(async () => {
    if (!fnRef.current) return;
    // A refresh requested while one is running (e.g. right after a click) runs once more after it.
    if (inFlight.current) {
      again.current = true;
      return;
    }
    inFlight.current = true;
    try {
      do {
        again.current = false;
        const f = fnRef.current;
        if (!f) break;
        try {
          const value = await f();
          setData(value);
          setError(null);
        } catch (e) {
          setError(e instanceof Error ? e : new Error(String(e)));
        }
      } while (again.current);
    } finally {
      inFlight.current = false;
    }
  }, []);

  const enabled = fn !== null;
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, intervalMs, refresh]);

  return { data, error, refresh, setData };
}
