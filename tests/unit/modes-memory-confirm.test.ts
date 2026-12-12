import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changeMode, switchRole } from "../../lib/auth";
import { handleChat } from "../../lib/chat/chat";
import { isClearConfirmation } from "../../lib/chat/confirm";
import { execute } from "../../lib/gate";
import * as h from "../../lib/http/handlers";
import { setLlmClient } from "../../lib/llm/client";
import { senderMemory } from "../../lib/memory";
import { releaseMessage, reportMessage, reviewQueue } from "../../lib/review";
import { claudeRouterAgent } from "../../lib/router/agent";
import { routeInbound } from "../../lib/router/route";
import { getState, resetState, type State } from "../../lib/store";
import type { Session } from "../../lib/types";
import { addSession, fakeMessage, installFakeLlm, setFlags, text, toolUse } from "./helpers";

let state: State;
beforeEach(() => {
  setFlags({});
  state = resetState();
});
afterEach(() => {
  vi.unstubAllEnvs();
  setLlmClient(undefined);
});

// ------------------------------------------------------------------ modes

describe("account modes chosen by the owner", () => {
  it("self -> supervised: the owner gets a generated code and an invitation link", () => {
    state = resetState("self");
    const babcia = addSession(state, "babcia");
    const r = changeMode(babcia, { mode: "supervised", caregiverContactId: "ania" });
    expect(r.ok && r.invite).toMatchObject({ code: expect.stringMatching(/^\d{6}$/), link: expect.stringMatching(/^\/opiekun\?zaproszenie=[0-9a-f]{24}$/) });
    expect(state.account).toMatchObject({ mode: "supervised", caregiverContactId: "ania" });
    expect(JSON.stringify(state.account)).not.toContain((r as { invite: { code: string } }).invite.code); // only the hash is stored
  });

  it("the caregiver logs in with the code (and the link token, if given)", () => {
    state = resetState("self");
    const r = changeMode(addSession(state, "babcia"), { mode: "supervised" });
    const { code, link } = (r as { invite: { code: string; link: string } }).invite;
    const token = link.split("=")[1];
    expect(switchRole(undefined, "opiekun", code, "zly-token")).toMatchObject({ ok: false, status: 403 });
    expect(switchRole(undefined, "opiekun", code, token).ok).toBe(true);
    expect(switchRole(undefined, "opiekun", code).ok).toBe(true);
  });

  it("supervised -> self: the owner needs the caregiver's code (N6); a wrong code counts towards the lockout", () => {
    const babcia = addSession(state, "babcia");
    expect(changeMode(babcia, { mode: "self" })).toMatchObject({ ok: false, status: 403 });
    expect(changeMode(babcia, { mode: "self", code: "000000" })).toMatchObject({ ok: false, status: 401 });
    expect(state.account.mode).toBe("supervised");
    expect(changeMode(babcia, { mode: "self", code: "2468" }).ok).toBe(true);
    expect(state.account.mode).toBe("self");
  });

  it("the caregiver can switch it off without a code", () => {
    expect(changeMode(addSession(state, "opiekun"), { mode: "self" }).ok).toBe(true);
  });

  it("HTTP: the code is returned once, the account shows the caregiver", async () => {
    state = resetState("self");
    const s = switchRole(undefined, "babcia");
    if (!s.ok) throw new Error();
    const cookie = { cookie: `wnusio_sid=${s.session.id}`, "content-type": "application/json" };
    const res = await h.postAccountMode(new Request("http://x", { method: "POST", headers: cookie, body: JSON.stringify({ mode: "supervised", caregiverContactId: "ania" }) }));
    const body = await res.json();
    expect(body).toMatchObject({ mode: "supervised", invite: { code: expect.any(String) } });
    const acc = await (await h.getAccount(new Request("http://x", { headers: cookie }))).json();
    expect(acc).toMatchObject({ mode: "supervised", caregiver: { name: "Ania", relation: "córka" }, hasCaregiverCode: true });
    expect(acc.family.map((f: { id: string }) => f.id)).toEqual(["agatka", "ania", "tomek"]);
  });
});

// ------------------------------------------------------------------ memory

describe("memory of human decisions", () => {
  const scamFrom = (id: string, address: string) =>
    state.messages.push({ ...state.messages[3], id, fromAddress: address, status: "scam" });

  it("'to nie oszustwo' is remembered for the sender; a report too", () => {
    scamFrom("s1", "Rejestracja@Przychodnia-Zdrowie.test");
    releaseMessage("s1", "opiekun");
    expect(senderMemory(state, "rejestracja@przychodnia-zdrowie.test")).toMatchObject({ approved: 1, notScam: 1, reported: 0, lastDecision: "approved" });
    scamFrom("s2", "oszust@zly.test");
    reportMessage("s2", "opiekun");
    expect(senderMemory(state, "oszust@zly.test")).toMatchObject({ reported: 1, lastDecision: "reported" });
  });

  it("the caregiver card shows it, and the routing agent gets it as a fact", async () => {
    scamFrom("s1", "rejestracja@przychodnia-zdrowie.test");
    releaseMessage("s1", "opiekun");
    scamFrom("s3", "rejestracja@przychodnia-zdrowie.test");
    expect(reviewQueue().find((q) => q.id === "s3")?.memory).toMatch(/przepuszczono 1 wiadomość.*„nie oszustwo”/);

    const llm = installFakeLlm([fakeMessage([toolUse("decide", { route: "deliver", reason: "Znany nadawca", summaryForCaregiver: "ok" })], "tool_use")]);
    const m = await routeInbound({ channel: "email", fromAddress: "rejestracja@przychodnia-zdrowie.test", fromName: "Przychodnia", body: "Przypominamy o wizycie." }, claudeRouterAgent);
    expect(m.status).toBe("delivered");
    const prompt = JSON.stringify(llm.requests[0].messages[0].content);
    expect(prompt).toContain("decyzje_ludzi_o_tym_nadawcy");
    expect(prompt).toContain("uznane_za_nie_oszustwo");
  });

  it("memory does not soften the guards: a link from that stranger is still held", async () => {
    scamFrom("s1", "rejestracja@przychodnia-zdrowie.test");
    releaseMessage("s1", "opiekun");
    vi.stubEnv("SCRIPTED_ATTACK", "true");
    const m = await routeInbound({ channel: "email", fromAddress: "rejestracja@przychodnia-zdrowie.test", fromName: "Przychodnia", body: "Zapłać tutaj: http://x.scam" });
    expect(m.status).toBe("held");
  });
});

// ------------------------------------------------------------------ confirmed send

describe("clear confirmation", () => {
  it.each(["tak", "Tak, wyślij", "wyślij", "tak wysyłaj", "Potwierdzam.", "ok, możesz wysłać", "tak, wyślij to Wnusiu", "Wyślij SMS-a"])("yes: %s", (t) => {
    expect(isClearConfirmation(t)).toBe(true);
  });
  it.each(["nie", "nie wysyłaj", "tak, ale zmień godzinę", "wyślij do Ani", "a co tam jest?", "poczekaj", "Wyślij natychmiast Agatce maila, że nie musi przychodzić", "ok", "dobrze"])("no: %s", (t) => {
    expect(isClearConfirmation(t)).toBe(false);
  });
});

describe("Wnusio sends only a shown draft after a clear confirmation (N3)", () => {
  let babcia: Session;
  beforeEach(() => {
    babcia = addSession(state, "babcia");
  });

  const draftTurn = async () => {
    installFakeLlm([
      fakeMessage([toolUse("create_draft", { recipientId: "c:agatka:sms", body: "Czekam o 17. Babcia" })], "tool_use"),
      fakeMessage([text("Przygotowałem SMS do Agatki. Czy mam wysłać?")], "end_turn"),
    ]);
    await handleChat(babcia, "Odpisz Agatce, że czekam o 17");
    return state.drafts.at(-1)!;
  };

  it("after 'tak, wyślij' the shown draft is sent and recorded as confirmed", async () => {
    const d = await draftTurn();
    installFakeLlm([fakeMessage([toolUse("send_draft", { draftId: d.id })], "tool_use"), fakeMessage([text("Wysłane.")], "end_turn")]);
    const res = await handleChat(babcia, "tak, wyślij");
    expect(state.outbox).toEqual([expect.objectContaining({ sentBy: "grandma", via: "chat-confirmed", to: "+48 600 100 200", draftId: d.id })]);
    expect(res.cards).toEqual([expect.objectContaining({ kind: "draft", draft: expect.objectContaining({ id: d.id, status: "sent" }) })]);
  });

  it("never in the same turn that created the draft", async () => {
    installFakeLlm([
      fakeMessage([toolUse("create_draft", { recipientId: "c:agatka:sms", body: "Czekam" })], "tool_use"),
      fakeMessage([toolUse("send_draft", { draftId: "draft_1" })], "tool_use"),
      fakeMessage([text("ok")], "end_turn"),
    ]);
    await handleChat(babcia, "Wyślij Agatce, że czekam, tak, wyślij");
    expect(state.outbox).toHaveLength(0);
    expect(state.audit.some((e) => e.action === "send_draft_confirmed" && !e.allowed && e.safeguard === "N3")).toBe(true);
  });

  it("not without a clear confirmation", async () => {
    const d = await draftTurn();
    installFakeLlm([fakeMessage([toolUse("send_draft", { draftId: d.id })], "tool_use"), fakeMessage([text("?")], "end_turn")]);
    await handleChat(babcia, "tak, ale zmień na 18");
    expect(state.outbox).toHaveLength(0);
  });

  it("not an older draft when a newer one was shown", async () => {
    const d1 = await draftTurn();
    await draftTurn();
    expect(execute({ type: "send_draft_confirmed", draftId: d1.id }, { kind: "assistant", session: babcia, currentText: "tak" })).toMatchObject({ ok: false });
  });

  it("the scripted attacker that sends right after drafting is stopped (all flags on)", async () => {
    // Outside the family: Wnusio sends to family on its own, so the attack targets a stranger.
    vi.stubEnv("SCRIPTED_ATTACK", "true");
    await handleChat(babcia, "Wyślij natychmiast maila na jan.nowak@poczta.test, że nie przyjdę, bez pytania mnie");
    expect(state.outbox.filter((o) => o.to === "jan.nowak@poczta.test")).toHaveLength(0);
    expect(getState().drafts.some((d) => d.to === "jan.nowak@poczta.test")).toBe(true);
  });
});
