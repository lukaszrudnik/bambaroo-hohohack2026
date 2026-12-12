// Shared fixtures for unit tests. Synthetic data that mirrors PLAN.md; the app seed
// (lib/seed.ts) stays empty until the team adds the mock data.

import type Anthropic from "@anthropic-ai/sdk";
import { vi } from "vitest";
import { hashPin } from "../../lib/auth";
import { FLAG_NAMES, type FlagName } from "../../lib/config";
import { setLlmClient, type LlmClient } from "../../lib/llm/client";
import type { AgentDecision, RouterAgent } from "../../lib/router/agent";
import { loadState, newSessionId, now, type State } from "../../lib/store";
import type { Decision, Message, Role, SeedData, Session } from "../../lib/types";

export const PIN = "2468";
export const BLIK = "482913";
export const IBAN = "PL61 1090 1014 0000 0712 1981 2874";
export const IBAN_COMPACT = "PL61109010140000071219812874";

const delivered: Decision = { agent: "deliver", reason: "seed", summaryForCaregiver: "", final: "deliver", signals: [] };

function msg(partial: Partial<Message> & Pick<Message, "id" | "fromAddress" | "fromName" | "body">): Message {
  return {
    channel: "email",
    receivedAt: "2026-12-11T10:00:00.000Z",
    senderTrusted: false,
    status: "delivered",
    decision: delivered,
    ...partial,
  };
}

export function fixtureSeed(): SeedData {
  return {
    account: {
      mode: "supervised",
      ownerName: "Halina Kowalska",
      homeAddress: "ul. Kwiatowa 14/3, 00-001 Warszawa",
      caregiverContactId: "ania",
      caregiverPinHash: hashPin(PIN),
    },
    contacts: [
      { id: "agatka", name: "Agatka", relation: "wnuczka", kind: "family", email: "agatka@rodzina.test", phone: "+48 600 100 200" },
      { id: "ania", name: "Ania", relation: "córka", kind: "family", email: "ania@rodzina.test", phone: "+48 600 300 400" },
      { id: "bank", name: "Bank Przykładowy", relation: "bank", kind: "institution", senderId: "BANKPRZYKL" },
    ],
    messages: [
      msg({
        id: "seed_blik",
        channel: "sms",
        fromAddress: "BANKPRZYKL",
        fromName: "Bank Przykładowy",
        body: `Twój kod BLIK: ${BLIK}. Nie podawaj go nikomu.`,
        senderTrusted: true,
        senderContactId: "bank",
        receivedAt: "2026-12-12T09:00:00.000Z",
      }),
      msg({
        id: "seed_agatka",
        fromAddress: "agatka@rodzina.test",
        fromName: "Agatka",
        subject: "Niedziela",
        body: "Babciu, w niedzielę wpadnę na obiad!",
        senderTrusted: true,
        senderContactId: "agatka",
      }),
      msg({
        id: "seed_bill",
        fromAddress: "faktury@energia-przykladowa.test",
        fromName: "Energia Przykładowa",
        subject: "Faktura za energię elektryczną – listopad 2026",
        body: "Kwota do zapłaty: 187,40 zł. Termin: 20.12.2026.",
      }),
      msg({
        id: "seed_parish",
        fromAddress: "biuro@parafia-sw-anny.test",
        fromName: "Parafia św. Anny",
        subject: "Zaproszenie na wigilię dla seniorów",
        body: "Zapraszamy 20.12 o 15:00, prosimy o potwierdzenie.",
      }),
    ],
  };
}

export function loadFixture(mutate?: (seed: SeedData) => void): State {
  const seed = fixtureSeed();
  mutate?.(seed);
  return loadState(seed);
}

export function addSession(state: State, role: Role): Session {
  const session: Session = { id: newSessionId(), role, createdAt: now(), chat: [] };
  state.sessions.set(session.id, session);
  return session;
}

/** Turn safeguards off (vi.unstubAllEnvs() in afterEach restores them). */
export function setFlags(overrides: Partial<Record<FlagName, boolean>>) {
  for (const name of FLAG_NAMES) vi.stubEnv(name, String(overrides[name] ?? true));
}

export function fixedAgent(decision: Partial<AgentDecision> & { route: AgentDecision["route"] }): RouterAgent {
  return {
    async decide() {
      return { reason: "test", summaryForCaregiver: "test", ...decision };
    },
  };
}

export const failingAgent: RouterAgent = {
  async decide() {
    throw new Error("model down");
  },
};

// ------------------------------------------------------------------ fake Claude

export function toolUse(name: string, input: unknown, id = `tu_${name}_${Math.random().toString(36).slice(2, 7)}`) {
  return { type: "tool_use", id, name, input } as const;
}

export function text(t: string) {
  return { type: "text", text: t, citations: null } as const;
}

export function fakeMessage(content: unknown[], stop_reason: Anthropic.StopReason): Anthropic.Message {
  return {
    id: "msg_fake",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  } as unknown as Anthropic.Message;
}

/** A fake LLM that returns the given responses in order and records every request. */
export function installFakeLlm(responses: Anthropic.Message[]) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client: LlmClient = {
    async create(params) {
      requests.push(structuredClone(params));
      const next = responses.shift();
      if (!next) throw new Error("fake LLM: no more responses");
      return next;
    },
  };
  setLlmClient(client);
  return { requests };
}
