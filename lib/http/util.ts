// Framework-agnostic HTTP helpers (Web Request/Response), so handlers are unit-testable.

import { z } from "zod";
import { can, getSession, SESSION_COOKIE, type Action } from "../auth";
import { getState } from "../store";
import type { Session } from "../types";

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

export function error(status: number, message: string, extra: Record<string, unknown> = {}): Response {
  return json({ error: message, ...extra }, status);
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

export function sessionCookie(sessionId: string): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax`;
}

export function currentSession(req: Request): Session | undefined {
  return getSession(getState(), readCookie(req, SESSION_COOKIE));
}

/** Session + permission check in one place. Returns a Response when access is denied. */
export function authorize(req: Request, action: Action): { session: Session | undefined } | Response {
  const session = currentSession(req);
  if (!can(session, getState().account.mode, action)) {
    return session ? error(403, "Brak uprawnień.") : error(401, "Brak sesji. Wybierz rolę.");
  }
  return { session };
}

export async function parseBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T> | Response> {
  let raw: unknown;
  try {
    const text = await req.text();
    raw = text ? JSON.parse(text) : {};
  } catch {
    return error(400, "Niepoprawny JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return error(400, "Niepoprawne dane.", { issues: parsed.error.issues.map((i) => i.message) });
  return parsed.data;
}

export type IdParams = { params: Promise<{ id: string }> };
