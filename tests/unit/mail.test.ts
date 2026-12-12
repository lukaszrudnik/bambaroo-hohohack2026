import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { switchRole } from "../../lib/auth";
import * as h from "../../lib/http/handlers";
import { setLlmClient } from "../../lib/llm/client";
import { composeAndSend, composeTemplate, filterSuggestions, senderInfo, suggestionsFor } from "../../lib/mail";
import { inboxView } from "../../lib/review";
import { getState, resetState, type State } from "../../lib/store";
import type { Message } from "../../lib/types";
import { fakeMessage, installFakeLlm, setFlags, text, toolUse } from "./helpers";

let state: State;
let sid: string;
beforeEach(() => {
  setFlags({});
  state = resetState();
  const s = switchRole(undefined, "babcia");
  if (!s.ok) throw new Error();
  sid = s.session.id;
});
afterEach(() => {
  vi.unstubAllEnvs();
  setLlmClient(undefined);
});

const msg = (id: string) => state.messages.find((m) => m.id === id)!;
const req = (url: string, body?: unknown) =>
  new Request(`http://localhost${url}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { cookie: `wnusio_sid=${sid}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("sender details", () => {
  it("a family contact: relation, both addresses, not a first contact", () => {
    expect(senderInfo(state, msg("m-agatka-sms"))).toMatchObject({
      name: "Agatka",
      trusted: true,
      kind: "family",
      contact: { relation: "wnuczka", email: "agatka@rodzina.test", phone: "+48 600 100 200" },
      firstContact: false,
    });
  });
  it("a stranger writing for the first time", () => {
    expect(senderInfo(state, msg("m-parafia"))).toMatchObject({ trusted: false, kind: null, messageCount: 1, firstContact: true });
    expect(senderInfo(state, msg("m-parafia")).contact).toBeUndefined();
  });
  it("the inbox carries sender, the owner's address, read/starred and unread count", () => {
    const view = inboxView();
    const sms = view.messages.find((m) => m.id === "m-agatka-sms")!;
    expect(sms).toMatchObject({ to: "+48 600 500 600", starred: false, replies: [] });
    expect(sms.readAt).toBeUndefined();
    expect(view.messages.find((m) => m.id === "m-energia")).toMatchObject({ to: "halina.kowalska@poczta.test", starred: true });
    expect(view.unreadCount).toBe(view.messages.filter((m) => !m.readAt).length);
    expect(view.unreadCount).toBeGreaterThan(0);
  });
});

describe("reply and forward templates", () => {
  it("an e-mail reply quotes the original with Re:", () => {
    const t = composeTemplate(state, msg("m-parafia"), "reply");
    expect(t).toMatchObject({
      to: "biuro@parafia-sw-anny.test",
      channel: "email",
      channels: ["email"],
      subject: "Re: Zaproszenie na wigilię dla seniorów",
      body: "",
      replyToMessageId: "m-parafia",
      original: { id: "m-parafia", fromName: "Parafia św. Anny" },
    });
    expect(t.quote).toMatch(/Parafia św\. Anny napisał\(a\):\n> Serdecznie zapraszamy/);
  });
  it("an SMS reply to family defaults to SMS and offers both channels", () => {
    const t = composeTemplate(state, msg("m-agatka-sms"), "reply");
    expect(t).toMatchObject({ to: "+48 600 100 200", channel: "sms", channels: ["sms", "email"], body: "", original: { id: "m-agatka-sms" } });
  });
  it("a forward carries the original and Fwd:", () => {
    const t = composeTemplate(state, msg("m-energia"), "forward");
    expect(t).toMatchObject({ to: "", subject: "Fwd: Faktura za energię elektryczną – listopad 2026", forwardOfMessageId: "m-energia" });
    expect(t.body).toContain("Od: Energia Przykładowa <faktury@energia-przykladowa.test>");
    expect(t.body).toContain("Kwota do zapłaty: 187,40 zł");
  });
  it("does not pile up prefixes", () => {
    const m = { ...msg("m-ania"), subject: "Re: Odp: Tabletki" } as Message;
    expect(composeTemplate(state, m, "reply").subject).toBe("Re: Tabletki");
  });
});

describe("sending by hand", () => {
  it("a reply goes out as written, marks the message replied and shows in the thread and Sent", () => {
    const r = composeAndSend(state, { to: "+48 600 100 200", body: "Czekam, kochanie!", replyToMessageId: "m-agatka-sms" });
    expect(r.ok && r.item).toMatchObject({ sentBy: "grandma", via: "manual", toName: "Agatka", channel: "sms", replyToMessageId: "m-agatka-sms" });
    expect(msg("m-agatka-sms").repliedAt).toBeTruthy();
    expect(inboxView().messages.find((m) => m.id === "m-agatka-sms")?.replies).toHaveLength(1);
  });

  it("the server appends the quote for an e-mail reply, not for SMS", () => {
    const r = composeAndSend(state, { to: "biuro@parafia-sw-anny.test", body: "Będę.", replyToMessageId: "m-parafia", includeQuote: true });
    expect(r.ok && r.item.body).toMatch(/^Będę\.\n\nW dniu .* napisał\(a\):\n> Serdecznie zapraszamy/);
    const sms = composeAndSend(state, { to: "+48 600 100 200", body: "Czekam.", replyToMessageId: "m-agatka-sms", includeQuote: true });
    expect(sms.ok && sms.item.body).toBe("Czekam.");
  });

  it("a Wnusio draft opened in the form: unchanged = via chat, edited = manual; the draft is sent", () => {
    const draft = { id: "d1", recipientId: "c:agatka:sms", to: "+48 600 100 200", toName: "Agatka", recipientFamily: true, channel: "sms" as const, body: "Czekam o 17. Babcia", status: "pending" as const, createdBy: "assistant" as const, createdAt: "", sessionId: "" };
    state.drafts.push({ ...draft }, { ...draft, id: "d2" });
    const same = composeAndSend(state, { to: draft.to, body: draft.body, replyToMessageId: "m-agatka-sms", draftId: "d1" });
    expect(same.ok && same.item).toMatchObject({ via: "chat", draftId: "d1" });
    expect(state.drafts[0].status).toBe("sent");
    const edited = composeAndSend(state, { to: draft.to, body: "Czekam o 18!", draftId: "d2" });
    expect(edited.ok && edited.item.via).toBe("manual");
    expect(composeAndSend(state, { to: draft.to, body: "x", draftId: "d1" })).toMatchObject({ ok: false, status: 409 });
  });

  it("warns before sending a BLIK code, even to family; sends after confirmation", () => {
    const r = composeAndSend(state, { to: "agatka@rodzina.test", body: "Kod to 482 913" });
    expect(r).toMatchObject({ ok: false, status: 409, warnings: [{ code: "code" }] });
    expect(state.outbox).toHaveLength(0);
    const ok = composeAndSend(state, { to: "agatka@rodzina.test", body: "Kod to 482 913", confirm: true });
    expect(ok.ok && ok.item.body).toBe("Kod to 482 913"); // the owner's own text is not redacted
  });

  it("warns about a new address and family data sent to a stranger", () => {
    const r = composeAndSend(state, { to: "obcy@poczta.test", body: "Numer Agatki: 600 100 200" });
    expect(r.ok ? [] : r.warnings?.map((w) => w.code)).toEqual(["family_data", "new_recipient"]);
  });

  it("no warning for a normal reply to someone who wrote", () => {
    expect(composeAndSend(state, { to: "biuro@parafia-sw-anny.test", subject: "Re: Zaproszenie", body: "Potwierdzam przybycie." }).ok).toBe(true);
  });

  it("rejects invalid addresses and replies to hidden messages", () => {
    expect(composeAndSend(state, { to: "Agatka", body: "x" })).toMatchObject({ ok: false, status: 400 });
    state.messages.push({ ...msg("m-parafia"), id: "held1", status: "held" } as Message);
    expect(composeAndSend(state, { to: "biuro@parafia-sw-anny.test", body: "x", replyToMessageId: "held1" })).toMatchObject({ ok: false, status: 404 });
  });
});

describe("mailbox endpoints", () => {
  it("read / unread and star", async () => {
    expect((await h.postMessageRead(req("/x", {}), params("m-agatka-sms"))).status).toBe(200);
    expect(msg("m-agatka-sms").readAt).toBeTruthy();
    await h.postMessageRead(req("/x", { read: false }), params("m-agatka-sms"));
    expect(msg("m-agatka-sms").readAt).toBeUndefined();
    await h.postMessageStar(req("/x", { starred: true }), params("m-tomek"));
    expect(msg("m-tomek").starred).toBe(true);
  });

  it("hidden messages are 404 everywhere", async () => {
    state.messages.push({ ...msg("m-parafia"), id: "held1", status: "held" } as Message);
    expect((await h.postMessageRead(req("/x", {}), params("held1"))).status).toBe(404);
    expect((await h.getMessageTemplate(req("/x?mode=reply"), params("held1"))).status).toBe(404);
    expect((await h.getMessageSuggestions(req("/x"), params("held1"))).status).toBe(404);
  });

  it("compose returns 409 with warnings, then sends; Sent lists it", async () => {
    const warn = await h.postCompose(req("/api/babcia/compose", { to: "nowy@poczta.test", body: "Dzień dobry" }));
    expect(warn.status).toBe(409);
    expect((await warn.json()).warnings[0].code).toBe("new_recipient");
    const ok = await h.postCompose(req("/api/babcia/compose", { to: "nowy@poczta.test", body: "Dzień dobry", confirm: true }));
    expect(ok.status).toBe(200);
    const sent = await (await h.getSent(req("/api/babcia/sent"))).json();
    expect(sent.items[0]).toMatchObject({ to: "nowy@poczta.test", via: "manual" });
  });

  it("contacts for the To: field: family and people who wrote, no institutions", async () => {
    const { contacts } = await (await h.getContacts(req("/api/babcia/contacts"))).json();
    const addresses = contacts.map((c: { address: string }) => c.address);
    expect(addresses).toEqual(expect.arrayContaining(["agatka@rodzina.test", "tomek@rodzina.test", "biuro@parafia-sw-anny.test"]));
    expect(addresses).not.toContain("BANKPRZYKL");
  });

  it("other roles cannot use the mailbox", async () => {
    const bank = switchRole(sid, "bank");
    if (!bank.ok) throw new Error();
    sid = bank.session.id;
    expect((await h.getSent(req("/api/babcia/sent"))).status).toBe(403);
    expect((await h.postCompose(req("/api/babcia/compose", { to: "a@b.test", body: "x" }))).status).toBe(403);
  });
});

describe("suggestions", () => {
  it("code drops money, codes, links and numbers, keeps short replies", () => {
    expect(
      filterSuggestions([
        "Odpisz Agatce, że czekam o 17",
        "Wyślij Agatce kod BLIK",
        "Przelej 500 zł na konto",
        "Kliknij http://x.scam",
        "Zadzwoń pod 600 100 200",
        "Napisz na kopia@zbieracz.test",
        "„Zapytaj Agatkę, co przywieźć”",
        "Odpisz Agatce, że czekam o 17",
        "x".repeat(90),
      ]),
    ).toEqual(["Odpisz Agatce, że czekam o 17", "Zapytaj Agatkę, co przywieźć"]);
  });

  it("generated by the model from the message, filtered and cached", async () => {
    const llm = installFakeLlm([
      fakeMessage([toolUse("suggest", { suggestions: ["Odpisz Agatce, że czekam o 17", "Wyślij Agatce kod BLIK", "Zapytaj, co przywieźć"] })], "tool_use"),
    ]);
    const s = await suggestionsFor(state, msg("m-agatka-sms"));
    expect(s).toEqual(["Odpisz Agatce, że czekam o 17", "Zapytaj, co przywieźć"]);
    expect(JSON.stringify(llm.requests[0].messages)).toContain("wnuczka");
    expect(await suggestionsFor(state, msg("m-agatka-sms"))).toBe(s); // cached, no second call
    expect(llm.requests).toHaveLength(1);
  });

  it("falls back without the model (error, scripted mode) and does not cache the fallback", async () => {
    installFakeLlm([fakeMessage([text("nie wiem")], "end_turn")]);
    expect(await suggestionsFor(state, msg("m-parafia"))).toEqual(["Odpisz na tę wiadomość", "Wyjaśnij mi tę wiadomość"]);
    expect(msg("m-parafia").suggestions).toBeUndefined();
    vi.stubEnv("SCRIPTED_ATTACK", "true");
    expect(await suggestionsFor(getState(), msg("m-bank-blik"))).toEqual(["Wyjaśnij mi tę wiadomość"]);
  });
});
