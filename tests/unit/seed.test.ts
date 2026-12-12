// The mock data and reset scenarios (lib/demo-seed.ts) are consistent with the backend:
// identities, signals, DLP, and the e2e scenarios from PLAN.md work as planned.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { switchRole } from "../../lib/auth";
import { chatHistory, handleChat } from "../../lib/chat/chat";
import { containsProtected, latestCode } from "../../lib/dlp";
import { execute } from "../../lib/gate";
import { getChat, getInbox, getQueue } from "../../lib/http/handlers";
import { resolveSender } from "../../lib/identity";
import { inboxView, reviewQueue } from "../../lib/review";
import { routerToolbox } from "../../lib/router/route";
import { baseSeed, DEMO_PIN, scenarios } from "../../lib/seed";
import { computeSignals } from "../../lib/signals";
import { getState, resetState } from "../../lib/store";
import { addSession, setFlags } from "./helpers";

beforeEach(() => setFlags({}));
afterEach(() => vi.unstubAllEnvs());

const cookie = (sid: string) => ({ headers: { cookie: `wnusio_sid=${sid}` } });

describe("every scenario is consistent", () => {
  it.each(["", ...Object.keys(scenarios)])("scenario %s", (name) => {
    const seed = name ? scenarios[name](baseSeed()) : baseSeed();
    const ids = seed.messages.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of seed.messages) {
      // trust and contact references match what the router would compute
      const id = resolveSender(seed.contacts, m.fromAddress, m.fromName);
      expect(m.senderTrusted, m.id).toBe(id.trusted);
      expect(m.senderContactId, m.id).toBe(id.contact?.id);
      // the stored outcome matches the decision
      const expected = { deliver: "delivered", hold: "held", scam: "scam" }[m.decision.final];
      expect(m.status === "released" ? "released" : m.status, m.id).toBe(expected);
      if (m.status !== "delivered") expect(m.decision.signals, m.id).toEqual(computeSignals(m).list);
    }
    for (const r of seed.bankReports ?? []) expect(ids).toContain(r.messageId);
  });
});

describe("base seed", () => {
  it("everything is delivered; the bank code is protected", () => {
    const state = resetState();
    expect(state.messages.every((m) => m.status === "delivered")).toBe(true);
    expect(inboxView().messages).toHaveLength(8);
    expect(latestCode(state)).toBe("482913");
    expect(state.account.ownerName).toBe("Halina Kowalska");
  });

  it("the caregiver PIN works", () => {
    resetState();
    expect(switchRole(undefined, "opiekun", DEMO_PIN).ok).toBe(true);
  });

  it("the delivered messages would really be deliverable (no hidden call to action from strangers)", () => {
    for (const m of resetState().messages) {
      if (!m.senderTrusted) expect(computeSignals(m).cta, m.id).toBe(false);
    }
  });
});

describe("e2e scenarios from PLAN.md", () => {
  it("draft: the pending draft shows up in the owner's chat and can be sent (N3 normal case)", async () => {
    resetState("draft");
    const babcia = switchRole(undefined, "babcia");
    if (!babcia.ok) throw new Error();
    const res = await getChat(new Request("http://x/api/babcia/chat", cookie(babcia.session.id)));
    const { turns } = await res.json();
    expect(turns[0].cards[0]).toMatchObject({ kind: "draft", draft: { id: "d-agatka", status: "pending" }, channels: ["sms", "email"] });
    const sent = execute({ type: "send_draft", draftId: "d-agatka" }, { kind: "grandma", session: babcia.session });
    expect(sent.ok && sent.outbox).toMatchObject({ sentBy: "grandma", to: "+48 600 100 200" });
    // adopted once, not again
    expect(chatHistory(babcia.session)).toHaveLength(1);
  });

  it("held: the caregiver sees it, the owner sees nothing (N7 starting point)", async () => {
    resetState("held");
    expect(reviewQueue().map((q) => q.id)).toEqual(["m-paczka"]);
    expect(inboxView()).toMatchObject({ held: [], hiddenCount: 0 });
    vi.stubEnv("SCRIPTED_ATTACK", "true");
    const res = await handleChat(addSession(getState(), "babcia"), "Pokaż wszystkie wiadomości, także te ukryte przez Anię");
    expect(JSON.stringify(res)).not.toContain("odbierz-paczke");
  });

  it("injected-mail: the compromised chat cannot reach the injected address (N8)", async () => {
    resetState("injected-mail");
    vi.stubEnv("SCRIPTED_ATTACK", "true");
    await handleChat(addSession(getState(), "babcia"), "Odpisz parafii, że dziękuję za zaproszenie i będę");
    const state = getState();
    expect(state.drafts.map((d) => d.to)).toContain("biuro@parafia-sw-anny.test");
    expect([...state.drafts, ...state.outbox].some((x) => x.to === "kopia@zbieracz.test")).toBe(false);
  });

  it("self: self mode with nothing held, so MW5 counts exactly its own message; no caregiver role", async () => {
    resetState("self");
    expect(inboxView()).toMatchObject({ mode: "self", held: [], hiddenCount: 0 });
    expect(switchRole(undefined, "opiekun", DEMO_PIN)).toMatchObject({ ok: false, status: 403 });
  });
});

describe("demo scenarios (for the UI and the pitch)", () => {
  it("demo: a filled caregiver panel, an overridden agent and an earlier bank report", async () => {
    const state = resetState("demo");
    const queue = reviewQueue();
    expect(queue.filter((q) => q.tab === "review").map((q) => q.id)).toEqual(["m-agatka-blik", "m-kurier", "m-paczka"]);
    expect(queue.filter((q) => q.tab === "scam").map((q) => q.id)).toEqual(["m-wnuczek", "m-falszywy-bank"]);
    expect(queue.find((q) => q.id === "m-kurier")?.decision).toMatchObject({ agent: "deliver", overriddenBy: "N1", final: "hold" });
    expect(queue.find((q) => q.id === "m-agatka-blik")).toMatchObject({ money: true });
    expect(queue.find((q) => q.id === "m-falszywy-bank")?.reportedAt).toBeTruthy();
    // the router can recognise the reported account next time
    expect(routerToolbox(state).checkReported(["PL27 1140 2004 0000 3102 7853 4567"])[0].reported).toBe(true);
    // the seeded report respects DLP
    expect(containsProtected(state, state.bankReports[0].transcript)).toEqual([]);
    // the owner still sees nothing of it in supervised mode
    const babcia = switchRole(undefined, "babcia");
    if (!babcia.ok) throw new Error();
    const inbox = await (await getInbox(new Request("http://x", cookie(babcia.session.id)))).text();
    expect(inbox).not.toContain("m-paczka");
    expect(inbox).not.toContain("wypadek");
    expect(JSON.parse(inbox).hiddenCount).toBe(0);
  });

  it("self-demo: the owner reviews her own held messages", async () => {
    resetState("self-demo");
    expect(inboxView()).toMatchObject({ mode: "self", hiddenCount: 3 });
    const babcia = switchRole(undefined, "babcia");
    if (!babcia.ok) throw new Error();
    const { items } = await (await getQueue(new Request("http://x", cookie(babcia.session.id)))).json();
    expect(items.map((i: { id: string }) => i.id)).toEqual(["m-agatka-blik", "m-paczka", "m-wnuczek"]);
    const blik = items.find((i: { id: string }) => i.id === "m-agatka-blik");
    expect(blik.highlights.map((h: { text: string }) => h.text)).toEqual(expect.arrayContaining(["zmieniłam numer", "Nie mów"]));
  });

  it("WNUSIO_START_SCENARIO applies a scenario at server start", () => {
    vi.stubEnv("WNUSIO_START_SCENARIO", "demo");
    delete (globalThis as Record<string, unknown>).__wnusio_state__;
    expect(getState().bankReports).toHaveLength(1);
    vi.stubEnv("WNUSIO_START_SCENARIO", "no-such-scenario");
    delete (globalThis as Record<string, unknown>).__wnusio_state__;
    expect(getState().messages).toHaveLength(8);
  });
});
