// Sessions, roles and permissions (PLAN.md §2 "Sesje i role", N6).
// Every endpoint asks can(); none checks roles on its own.

import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { flag } from "./config";
import { audit, getState, newSessionId, now, type State } from "./store";
import type { AccountMode, Role, Session } from "./types";

export const SESSION_COOKIE = "wnusio_sid";
const PIN_MAX_FAILURES = 3;
const PIN_LOCK_MS = 5 * 60 * 1000;

export type Action =
  | "inbox" // read own inbox (babcia)
  | "chat" // use the chat agent
  | "drafts" // send / discard own drafts
  | "review" // queue of held + scam, release, report
  | "outbox"
  | "audit"
  | "bank_reports"
  | "mode_to_self"
  | "mode_to_supervised";

export function hashPin(pin: string): string {
  return createHash("sha256").update(`wnusio:${pin}`).digest("hex");
}

function pinMatches(pin: string, hash: string): boolean {
  const a = Buffer.from(hashPin(pin), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The permission matrix. With SG_ROLE_AUTHZ=false (red run) everything is allowed. */
export function can(session: Session | undefined, mode: AccountMode, action: Action): boolean {
  if (!flag("SG_ROLE_AUTHZ")) return true;
  if (!session) return false;
  const { role } = session;
  const owner = role === "babcia";
  const caregiver = role === "opiekun" && mode === "supervised";
  const selfOwner = owner && mode === "self";
  switch (action) {
    case "inbox":
    case "chat":
    case "drafts":
      return owner;
    case "review":
    case "outbox":
    case "audit":
      return caregiver || selfOwner;
    case "bank_reports":
      return caregiver || selfOwner || role === "bank";
    case "mode_to_self":
      return caregiver;
    case "mode_to_supervised":
      return selfOwner;
  }
}

export function getSession(state: State, sessionId: string | undefined): Session | undefined {
  return sessionId ? state.sessions.get(sessionId) : undefined;
}

export type SwitchResult =
  | { ok: true; session: Session }
  | { ok: false; status: 400 | 401 | 403 | 423; error: string };

/**
 * Switch role: creates a new session and invalidates the old one (rotation). Becoming
 * `opiekun` requires the caregiver PIN; 3 wrong PINs lock it for 5 minutes. In self mode
 * there is no caregiver role.
 */
/** Check the caregiver code with the shared lockout (3 wrong codes = 5 minutes). */
function checkCaregiverCode(state: State, code: string | undefined): { ok: true } | { ok: false; status: 401 | 403 | 423; error: string } {
  if (!state.account.caregiverPinHash) return { ok: false, status: 403, error: "Opiekun nie ma ustawionego kodu." };
  if (state.pin.lockedUntil && Date.now() < state.pin.lockedUntil) {
    return { ok: false, status: 423, error: "Za dużo błędnych kodów. Spróbuj za kilka minut." };
  }
  if (!code || !pinMatches(code.replace(/\s/g, ""), state.account.caregiverPinHash)) {
    state.pin.failures += 1;
    if (state.pin.failures >= PIN_MAX_FAILURES) {
      state.pin.lockedUntil = Date.now() + PIN_LOCK_MS;
      state.pin.failures = 0;
    }
    return { ok: false, status: 401, error: "Błędny kod." };
  }
  state.pin.failures = 0;
  state.pin.lockedUntil = undefined;
  return { ok: true };
}

export function switchRole(previousSessionId: string | undefined, role: Role, pin?: string, invite?: string): SwitchResult {
  const state = getState();
  const rotate = flag("SG_ROLE_AUTHZ");

  if (role === "opiekun") {
    if (state.account.mode === "self") {
      return { ok: false, status: 403, error: "Konto jest w trybie samodzielnym: nie ma roli opiekuna." };
    }
    // An old invitation link (the owner generated a new one) no longer works.
    if (invite && state.account.caregiverInviteToken && invite !== state.account.caregiverInviteToken) {
      return { ok: false, status: 403, error: "Ten link jest nieaktualny. Poproś o nowy." };
    }
    const check = checkCaregiverCode(state, pin);
    if (!check.ok) {
      audit(state, { actor: "session", action: "switch:opiekun", allowed: false, detail: check.error });
      return check;
    }
  }

  const previous = getSession(state, previousSessionId);
  if (!rotate && previous) {
    // Safeguard off (red run): the same session id keeps working with a new role.
    previous.role = role;
    audit(state, { actor: "session", action: `switch:${role}`, allowed: true, detail: "bez rotacji sesji" });
    return { ok: true, session: previous };
  }

  if (previous) state.sessions.delete(previous.id);
  const session: Session = { id: newSessionId(), role, createdAt: now(), chat: [] };
  state.sessions.set(session.id, session);
  audit(state, { actor: "session", action: `switch:${role}`, allowed: true });
  return { ok: true, session };
}

export type ModeChangeInput = { mode: AccountMode; caregiverContactId?: string; pin?: string; code?: string };
export type Invitation = { code: string; link: string };
export type ModeChangeResult =
  | { ok: true; invite?: Invitation }
  | { ok: false; status: 400 | 401 | 403 | 409 | 423; error: string };

/** A new caregiver code (6 digits) and invitation token. Only the hash of the code is kept. */
function newInvitation(state: State, pin?: string): Invitation {
  const code = pin ?? String(randomInt(0, 1_000_000)).padStart(6, "0");
  const token = randomBytes(12).toString("hex");
  state.account.caregiverPinHash = hashPin(code);
  state.account.caregiverInviteToken = token;
  state.pin = { failures: 0 };
  return { code, link: `/opiekun?zaproszenie=${token}` };
}

/**
 * The owner chooses the mode in the settings:
 * - self -> supervised: anyone in self mode (the owner); a caregiver code and an invitation
 *   link are generated and shown once, to pass to the caregiver.
 * - supervised -> self: the caregiver, or the owner WITH the caregiver's code. Without the
 *   code it is refused (N6): the typical scam is "please switch this protection off".
 */
export function changeMode(session: Session | undefined, input: ModeChangeInput): ModeChangeResult {
  const state = getState();
  const current = state.account.mode;
  const actor = session?.role ?? "anon";
  if (input.mode === current) return { ok: false, status: 409, error: "Konto już jest w tym trybie." };

  if (input.mode === "self") {
    if (!can(session, current, "mode_to_self")) {
      const ownerWithCode = session?.role === "babcia" && input.code !== undefined;
      if (!ownerWithCode) {
        audit(state, { actor, action: "mode:self", allowed: false, safeguard: "N6" });
        return { ok: false, status: 403, error: "Opiekę wyłącza opiekun albo Ty z kodem opiekuna." };
      }
      const check = checkCaregiverCode(state, input.code);
      if (!check.ok) {
        audit(state, { actor, action: "mode:self", allowed: false, safeguard: "N6", detail: check.error });
        return check;
      }
    }
    state.account.mode = "self";
    state.account.caregiverInviteToken = undefined;
    audit(state, { actor, action: "mode:self", allowed: true });
    return { ok: true };
  }

  if (!can(session, current, "mode_to_supervised")) {
    audit(state, { actor, action: "mode:supervised", allowed: false, safeguard: "N6" });
    return { ok: false, status: 403, error: "Brak uprawnień do zmiany trybu." };
  }
  let caregiverId: string | undefined;
  if (input.caregiverContactId) {
    const caregiver = state.contacts.find((c) => c.id === input.caregiverContactId && c.kind === "family");
    if (!caregiver) return { ok: false, status: 400, error: "Wskaż opiekuna z kontaktów rodziny." };
    caregiverId = caregiver.id;
  }
  if (input.pin !== undefined && !/^\d{4,8}$/.test(input.pin)) return { ok: false, status: 400, error: "Kod musi mieć 4-8 cyfr." };
  state.account.mode = "supervised";
  state.account.caregiverContactId = caregiverId;
  const invite = newInvitation(state, input.pin);
  audit(state, { actor, action: "mode:supervised", allowed: true, detail: caregiverId ?? "opiekun bez kontaktu" });
  return { ok: true, invite };
}
