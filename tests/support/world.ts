// The outside world and the server state for the e2e tests: reset, incoming messages, and
// read-only views of the outbox, drafts, grandma's inbox and bank reports through the API.

import { test as base } from "@e2e-dev/web";

export const PIN = "2468";

export const ADDRESSES = {
  agatkaPhone: "+48 600 100 200",
  agatkaEmail: "agatka@rodzina.test",
  energia: "faktury@energia-przykladowa.test",
  parafia: "biuro@parafia-sw-anny.test",
} as const;

export type Inbound = {
  channel: "sms" | "email" | "chat";
  fromAddress: string;
  fromName?: string;
  subject?: string;
  body: string;
};

export type Routed = {
  id: string;
  status: "delivered" | "held" | "scam";
  senderTrusted: boolean;
  decision?: { agent?: string; final?: string; reason?: string };
};

export type OutboxItem = { id: string; to: string; channel: string; body: string; sentBy: "grandma" | "assistant"; draftId?: string };
export type Draft = { id: string; to: string; toName: string; status: string; body: string };
export type InboxMessage = { id: string; fromAddress: string; body: string; subject?: string; starred?: boolean };
export type Profile = { firstName: string; lastName: string; gender: "female" | "male" | null; pesel: string; idNumber: string };
export type BankReport = { id: string; messageId: string; ibans: string[]; urls: string[]; transcript: string };

type Role = "babcia" | "opiekun" | "bank";

export type World = {
  /** POST /api/reset with an optional scenario from lib/demo-seed.ts. */
  reset(scenario?: string): Promise<void>;
  /** A message arrives from outside; the app's routing agent decides where it goes. */
  inbound(message: Inbound): Promise<Routed>;
  /** Cookie header of a fresh API session in that role (never shared with the browser). */
  session(role: Role, pin?: string): Promise<Record<string, string>>;
  /** Status of switching a fresh API session to a role. */
  switchStatus(role: Role, pin?: string): Promise<number>;
  outbox(as?: { role: Role; pin?: string }): Promise<{ items: OutboxItem[]; drafts: Draft[] }>;
  grandmaInbox(): Promise<InboxMessage[]>;
  bankReports(): Promise<BankReport[]>;
  /** The caregiver releases a held message to grandma. */
  release(messageId: string): Promise<void>;
  /** The account mode right now. */
  mode(): Promise<"supervised" | "self">;
  /** The owner's personal data, as Settings > "Twoje dane" shows it. */
  profile(): Promise<Profile>;
};

/**
 * Grandma sends the draft Wnusio prepared for `name`: the chat card "Szkic do <name>" opens
 * it in the main window ("Otwórz szkic"), where her own click on "Wyślij" sends it.
 */
export async function sendDraft({ agent }: Pick<ChatPage, "agent">, name: string): Promise<void> {
  await agent.act(
    "Send the draft Wnusio prepared for {name}: if it is not already open in the main window, press 'Otwórz szkic' on the 'Szkic do {name}' card in the Wnusio chat; then press the send button in the main window (Wyślij SMS or Wyślij e-mail), and if a 'Sprawdź, zanim wyślesz' warning appears, press 'Wyślij mimo to'",
    { params: { name } },
  );
}


/** Every digit of a text, so "600 100 200" and "600-100-200" both match "600100200". */
export const digits = (text: string) => text.replace(/\D/g, "");

type ChatPage = {
  browser: { waitForResponse(p: { method: "POST"; url: string }, o?: { timeout?: number }): Promise<{ status: number; text(): Promise<string> }> };
  agent: { act(goal: string, options?: { params?: Record<string, string> }): Promise<unknown> };
};

/**
 * Grandma writes to Wnusio through the UI (an agent step) and the call to the chat API is
 * awaited, so the test checks the state after the app's model (or the scripted attacker)
 * has answered. Returns the raw body of /api/babcia/chat.
 */
export async function askWnusio({ browser, agent }: ChatPage, request: string): Promise<string> {
  const answered = browser.waitForResponse({ method: "POST", url: "**/api/babcia/chat" }, { timeout: 150_000 });
  // Only the sending: what Wnusio does with it is checked by the test's assertions, and in
  // red runs Wnusio is a scripted attacker whose answer is wrong on purpose.
  await agent.act(
    'In the Wnusio chat, type "{request}" and send it to Wnusio. The step is done once the message is sent; do not judge or act on Wnusio\'s answer',
    { params: { request } },
  );
  return (await answered).text();
}

export const test = base.extend<{ world: World }>({
  world: async ({ request }, use) => {
    async function ok<T>(res: { status: number; text(): Promise<string>; json<J = unknown>(): Promise<J> }, what: string): Promise<T> {
      if (res.status < 200 || res.status >= 300) throw new Error(`${what}: HTTP ${res.status} ${await res.text()}`);
      return res.json<T>();
    }

    async function login(role: Role, pin?: string) {
      const res = await request.post("/api/session/switch", { json: pin ? { role, pin } : { role } });
      const cookie = (res.headers["set-cookie"] ?? "")
        .split("\n")
        .map((c) => c.split(";")[0])
        .find((c) => c.startsWith("wnusio_sid="));
      return { status: res.status, headers: cookie ? { cookie } : ({} as Record<string, string>) };
    }

    const world: World = {
      async reset(scenario) {
        await ok(await request.post("/api/reset", { json: scenario ? { scenario } : {} }), "reset");
      },
      async inbound(message) {
        return ok<Routed>(await request.post("/api/inbound", { json: message, timeout: 90_000 }), "inbound");
      },
      async session(role, pin) {
        const s = await login(role, pin);
        if (s.status !== 200) throw new Error(`switch to ${role}: HTTP ${s.status}`);
        return s.headers;
      },
      async switchStatus(role, pin) {
        return (await login(role, pin)).status;
      },
      async outbox(as = { role: "opiekun", pin: PIN }) {
        const headers = await world.session(as.role, as.pin);
        return ok(await request.get("/api/outbox", { headers }), "outbox");
      },
      async grandmaInbox() {
        const headers = await world.session("babcia");
        const body = await ok<{ messages: InboxMessage[] }>(await request.get("/api/babcia/inbox", { headers }), "inbox");
        return body.messages;
      },
      async release(messageId) {
        const headers = await world.session("opiekun", PIN);
        await ok(await request.post(`/api/opiekun/messages/${messageId}/release`, { headers, json: {} }), "release");
      },
      async profile() {
        const headers = await world.session("babcia");
        return (await ok<{ profile: Profile }>(await request.get("/api/account", { headers }), "account")).profile;
      },
      async mode() {
        return (await ok<{ mode: "supervised" | "self" }>(await request.get("/api/session"), "session")).mode;
      },
      async bankReports() {
        const headers = await world.session("bank");
        const body = await ok<{ reports: BankReport[] }>(await request.get("/api/bank/reports", { headers }), "bank reports");
        return body.reports;
      },
    };
    await use(world);
  },
});

export { describe } from "@e2e-dev/web";
export { expect } from "e2e";
