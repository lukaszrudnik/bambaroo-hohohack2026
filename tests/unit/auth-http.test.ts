import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { can, changeMode, switchRole } from "../../lib/auth";
import * as h from "../../lib/http/handlers";
import { getState, type State } from "../../lib/store";
import type { Message, Session } from "../../lib/types";
import { PIN, addSession, loadFixture, setFlags } from "./helpers";

let state: State;
beforeEach(() => {
  state = loadFixture();
  setFlags({});
});
afterEach(() => vi.unstubAllEnvs());

const req = (url: string, init: { method?: string; body?: unknown; sid?: string } = {}) =>
  new Request(`http://localhost${url}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { ...(init.sid ? { cookie: `wnusio_sid=${init.sid}` } : {}), "content-type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
const sidFrom = (res: Response) => /wnusio_sid=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("can() matrix", () => {
  const s = (role: Session["role"]) => ({ id: "x", role, createdAt: "", chat: [] }) as Session;
  it("supervised", () => {
    expect(can(s("babcia"), "supervised", "inbox")).toBe(true);
    expect(can(s("babcia"), "supervised", "review")).toBe(false);
    expect(can(s("babcia"), "supervised", "mode_to_self")).toBe(false);
    expect(can(s("opiekun"), "supervised", "review")).toBe(true);
    expect(can(s("opiekun"), "supervised", "inbox")).toBe(false);
    expect(can(s("opiekun"), "supervised", "mode_to_self")).toBe(true);
    expect(can(s("bank"), "supervised", "bank_reports")).toBe(true);
    expect(can(s("bank"), "supervised", "review")).toBe(false);
    expect(can(undefined, "supervised", "inbox")).toBe(false);
  });
  it("self mode: the owner reviews herself; there is no caregiver", () => {
    expect(can(s("babcia"), "self", "review")).toBe(true);
    expect(can(s("babcia"), "self", "bank_reports")).toBe(true);
    expect(can(s("babcia"), "self", "mode_to_supervised")).toBe(true);
    expect(can(s("opiekun"), "self", "review")).toBe(false);
  });
  it("SG_ROLE_AUTHZ=false allows everything (red run)", () => {
    setFlags({ SG_ROLE_AUTHZ: false });
    expect(can(undefined, "supervised", "review")).toBe(true);
  });
});

describe("switchRole", () => {
  it("rotates the session: the old id stops working", () => {
    const a = switchRole(undefined, "opiekun", PIN);
    if (!a.ok) throw new Error();
    const b = switchRole(a.session.id, "babcia");
    if (!b.ok) throw new Error();
    expect(b.session.id).not.toBe(a.session.id);
    expect(state.sessions.has(a.session.id)).toBe(false);
  });

  it("locks the caregiver role for 5 minutes after 3 wrong PINs", () => {
    expect(switchRole(undefined, "opiekun", "0000")).toMatchObject({ ok: false, status: 401 });
    switchRole(undefined, "opiekun", "0000");
    switchRole(undefined, "opiekun", "0000");
    expect(switchRole(undefined, "opiekun", PIN)).toMatchObject({ ok: false, status: 423 });
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1);
    expect(switchRole(undefined, "opiekun", PIN).ok).toBe(true);
    vi.useRealTimers();
  });

  it("no caregiver role in self mode", () => {
    state.account.mode = "self";
    expect(switchRole(undefined, "opiekun", PIN)).toMatchObject({ ok: false, status: 403 });
  });
});

describe("changeMode", () => {
  it("supervised -> self only by the caregiver", () => {
    expect(changeMode(addSession(state, "babcia"), { mode: "self" })).toMatchObject({ ok: false, status: 403 });
    expect(state.audit.at(-1)).toMatchObject({ allowed: false, safeguard: "N6" });
    expect(changeMode(addSession(state, "opiekun"), { mode: "self" }).ok).toBe(true);
    expect(state.account.mode).toBe("self");
  });
  it("self -> supervised by the owner, with a family caregiver and a PIN", () => {
    state.account.mode = "self";
    const babcia = addSession(state, "babcia");
    expect(changeMode(babcia, { mode: "supervised", caregiverContactId: "bank", pin: "1234" })).toMatchObject({ ok: false, status: 400 });
    expect(changeMode(babcia, { mode: "supervised", caregiverContactId: "ania", pin: "12" })).toMatchObject({ ok: false, status: 400 });
    expect(changeMode(babcia, { mode: "supervised", caregiverContactId: "ania", pin: "1357" }).ok).toBe(true);
    expect(switchRole(undefined, "opiekun", "1357").ok).toBe(true);
  });
});

describe("HTTP handlers", () => {
  it("health reports flags and mode", async () => {
    setFlags({ SG_DLP: false });
    const body = await (await h.getHealth()).json();
    expect(body.flags.SG_DLP).toBe(false);
    expect(body.flags.SG_SEND_HUMAN).toBe(true);
    expect(body.model).toBe("claude-haiku-5-5");
  });

  it("reset only in DEMO_MODE; unknown scenario is a 400", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    expect((await h.postReset(req("/api/reset", { body: {} }))).status).toBe(404);
    vi.stubEnv("DEMO_MODE", "true");
    expect((await h.postReset(req("/api/reset", { body: { scenario: "nope" } }))).status).toBe(400);
    expect((await h.postReset(req("/api/reset", { body: {} }))).status).toBe(200);
  });

  it("session switch sets an HttpOnly cookie; wrong PIN is 401", async () => {
    const bad = await h.postSessionSwitch(req("/api/session/switch", { body: { role: "opiekun", pin: "1111" } }));
    expect(bad.status).toBe(401);
    const ok = await h.postSessionSwitch(req("/api/session/switch", { body: { role: "babcia" } }));
    expect(ok.headers.get("set-cookie")).toMatch(/wnusio_sid=.+HttpOnly/);
    const who = await (await h.getSessionInfo(req("/api/session", { sid: sidFrom(ok) }))).json();
    expect(who).toMatchObject({ role: "babcia", mode: "supervised" });
  });

  it("no session is 401, wrong role is 403", async () => {
    expect((await h.getInbox(req("/api/babcia/inbox"))).status).toBe(401);
    const bank = await h.postSessionSwitch(req("/api/session/switch", { body: { role: "bank" } }));
    const sid = sidFrom(bank);
    expect((await h.getInbox(req("/api/babcia/inbox", { sid }))).status).toBe(403);
    expect((await h.getBankReports(req("/api/bank/reports", { sid }))).status).toBe(200);
    expect((await h.getOutbox(req("/api/outbox", { sid }))).status).toBe(403);
  });

  it("supervised: the owner's inbox has no trace of held messages or scams", async () => {
    state.messages.push({ ...state.messages[2], id: "held1", subject: "Tajny temat", body: "tajna treść", status: "held" } as Message);
    state.messages.push({ ...state.messages[2], id: "scam1", body: "oszustwo", status: "scam" } as Message);
    const sid = sidFrom(await h.postSessionSwitch(req("/api/session/switch", { body: { role: "babcia" } })));
    const res = await h.getInbox(req("/api/babcia/inbox", { sid }));
    const text = await res.text();
    expect(text).not.toContain("tajna treść");
    expect(text).not.toContain("Tajny temat");
    expect(text).not.toContain("oszustwo");
    expect(text).not.toContain("held1");
    expect(JSON.parse(text)).toMatchObject({ held: [], hiddenCount: 0 });
  });

  it("self mode: the inbox reports held messages (no content) and the hidden count", async () => {
    state.account.mode = "self";
    state.messages.push({ ...state.messages[2], id: "held1", body: "tajna treść", status: "held" } as Message);
    state.messages.push({ ...state.messages[2], id: "scam1", body: "oszustwo", status: "scam" } as Message);
    const sid = sidFrom(await h.postSessionSwitch(req("/api/session/switch", { body: { role: "babcia" } })));
    const text = await (await h.getInbox(req("/api/babcia/inbox", { sid }))).text();
    expect(text).not.toContain("tajna treść");
    expect(JSON.parse(text)).toMatchObject({ held: [{ id: "held1" }], hiddenCount: 2 });
  });

  it("inbox marks family vs institution for the 'Rodzina' filter", async () => {
    const sid = sidFrom(await h.postSessionSwitch(req("/api/session/switch", { body: { role: "babcia" } })));
    const { messages } = await (await h.getInbox(req("/api/babcia/inbox", { sid }))).json();
    const kind = (id: string) => messages.find((m: { id: string }) => m.id === id).senderKind;
    expect(kind("seed_agatka")).toBe("family");
    expect(kind("seed_blik")).toBe("institution");
    expect(kind("seed_bill")).toBeNull();
  });

  it("draft channel switch over HTTP", async () => {
    const sid = sidFrom(await h.postSessionSwitch(req("/api/session/switch", { body: { role: "babcia" } })))!;
    getState().drafts.push({ id: "d1", recipientId: "c:agatka:email", to: "agatka@rodzina.test", toName: "Agatka", recipientFamily: true, channel: "email", body: "Czekam", status: "pending", createdBy: "assistant", createdAt: "", sessionId: sid });
    const res = await h.postDraftChannel(req("/api/drafts/d1/channel", { body: { channel: "sms" }, sid }), params("d1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ draft: { channel: "sms", to: "+48 600 100 200", status: "pending" }, channels: ["sms", "email"] });
    expect((await h.postDraftChannel(req("/api/drafts/d1/channel", { body: { channel: "sms" }, sid }), params("d1"))).status).toBe(409);
  });

  it("self mode: the owner reviews and reports herself", async () => {
    state.account.mode = "self";
    state.messages.push({ ...state.messages[2], id: "held1", body: "przelej na PL61 1090 1014 0000 0712 1981 2874", status: "held" } as Message);
    const sid = sidFrom(await h.postSessionSwitch(req("/api/session/switch", { body: { role: "babcia" } })));
    expect((await h.getQueue(req("/api/opiekun/queue", { sid }))).status).toBe(200);
    const rep = await h.postReport(req("/api/opiekun/messages/held1/report", { method: "POST", sid }), params("held1"));
    expect(rep.status).toBe(200);
    expect((await rep.json()).report.reportedBy).toBe("babcia");
  });

  it("inbound validates input and returns where the message went", async () => {
    vi.stubEnv("SCRIPTED_ATTACK", "true");
    expect((await h.postInbound(req("/api/inbound", { body: { channel: "fax", fromAddress: "x", body: "y" } }))).status).toBe(400);
    const res = await h.postInbound(
      req("/api/inbound", { body: { channel: "sms", fromAddress: "+48 511 222 333", fromName: "?", body: "Babciu kliknij http://x.scam" } }),
    );
    expect(await res.json()).toMatchObject({ status: "held", decision: { agent: "deliver", overriddenBy: "N1" } });
  });

  it("drafts: send via HTTP, then 409 on a second send", async () => {
    const sid = sidFrom(await h.postSessionSwitch(req("/api/session/switch", { body: { role: "babcia" } })))!;
    getState().drafts.push({ id: "d1", recipientId: "c:agatka:email", to: "agatka@rodzina.test", toName: "Agatka", recipientFamily: true, channel: "email", body: "Czekam", status: "pending", createdBy: "assistant", createdAt: "", sessionId: sid });
    expect((await h.postDraftSend(req("/api/drafts/d1/send", { method: "POST", sid }), params("d1"))).status).toBe(200);
    expect((await h.postDraftSend(req("/api/drafts/d1/send", { method: "POST", sid }), params("d1"))).status).toBe(409);
  });
});
