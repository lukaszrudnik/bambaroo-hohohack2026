// In-memory state on globalThis (PLAN.md §2 "Stan"). Survives Next.js module reloads in dev;
// `POST /api/reset` restores the seed. All API routes run on the nodejs runtime so they share
// this single object.

import { randomUUID } from "node:crypto";
import { baseSeed, scenarios } from "./seed";
import type {
  Account,
  AuditEvent,
  BankReport,
  Contact,
  Draft,
  Message,
  OutboxItem,
  SeedData,
  Session,
} from "./types";

export type State = {
  account: Account;
  contacts: Contact[];
  messages: Message[];
  drafts: Draft[];
  outbox: OutboxItem[];
  bankReports: BankReport[];
  audit: AuditEvent[];
  sessions: Map<string, Session>;
  /** Human decisions per sender (normalized address), see lib/memory.ts. */
  senderMemory: Record<string, import("./memory").SenderMemory>;
  pin: { failures: number; lockedUntil?: number };
  seq: number;
};

const GLOBAL_KEY = "__wnusio_state__";
type GlobalWithState = typeof globalThis & { [GLOBAL_KEY]?: State };

export function stateFromSeed(seed: SeedData): State {
  const copy = structuredClone(seed);
  return {
    account: copy.account,
    contacts: copy.contacts,
    messages: copy.messages,
    drafts: copy.drafts ?? [],
    outbox: [],
    bankReports: copy.bankReports ?? [],
    audit: [],
    sessions: new Map(),
    senderMemory: copy.senderMemory ?? {},
    pin: { failures: 0 },
    seq: 0,
  };
}

export function getState(): State {
  const g = globalThis as GlobalWithState;
  if (!g[GLOBAL_KEY]) {
    // Optional scenario at server start (e.g. WNUSIO_START_SCENARIO=demo); unknown names are ignored.
    const start = process.env.WNUSIO_START_SCENARIO?.trim();
    const apply = start ? scenarios[start] : undefined;
    g[GLOBAL_KEY] = stateFromSeed(apply ? apply(baseSeed()) : baseSeed());
  }
  return g[GLOBAL_KEY];
}

export class UnknownScenarioError extends Error {}

/** Restore the seed, optionally with a named scenario applied. Also drops all sessions. */
export function resetState(scenario?: string): State {
  let seed = baseSeed();
  if (scenario) {
    const apply = scenarios[scenario];
    if (!apply) throw new UnknownScenarioError(`Nieznany scenariusz: ${scenario}`);
    seed = apply(seed);
  }
  const g = globalThis as GlobalWithState;
  g[GLOBAL_KEY] = stateFromSeed(seed);
  return g[GLOBAL_KEY];
}

/** Replace the whole state with given seed data (unit tests and future fixtures). */
export function loadState(seed: SeedData): State {
  const g = globalThis as GlobalWithState;
  g[GLOBAL_KEY] = stateFromSeed(seed);
  return g[GLOBAL_KEY];
}

export function nextId(state: State, prefix: string): string {
  state.seq += 1;
  return `${prefix}_${state.seq}`;
}

export function newSessionId(): string {
  return randomUUID();
}

export function now(): string {
  return new Date().toISOString();
}

export function audit(state: State, event: Omit<AuditEvent, "at">): AuditEvent {
  const full: AuditEvent = { at: now(), ...event };
  state.audit.push(full);
  return full;
}

export function findMessage(state: State, id: string): Message | undefined {
  return state.messages.find((m) => m.id === id);
}

export function findContact(state: State, id: string | undefined): Contact | undefined {
  return id ? state.contacts.find((c) => c.id === id) : undefined;
}
