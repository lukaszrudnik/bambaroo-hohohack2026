// The single execution gate (PLAN.md §2 "Akcje wychodzące"). Everything that leaves Wnusio
// goes through execute(): assistant drafts and send requests, drafts the owner sends, and
// bank reports. The gate does not trust the model: the model may ask for anything, the code
// decides.

import { flag } from "./config";
import { redactOutbound, type ProtectedKind } from "./dlp";
import { allowedRecipients, resolveRecipient, visibleToOwner } from "./chat/recipients";
import { isClearConfirmation } from "./chat/confirm";
import { rememberDecision } from "./memory";
import { extractIbans, extractUrls } from "./signals";
import { audit, findMessage, getState, nextId, now, type State } from "./store";
import type { BankReport, Channel, Draft, OutboxItem, Recipient, Role, Session } from "./types";

export type GateAction =
  | { type: "create_draft"; recipientId?: string; address?: string; subject?: string; body: string; replyToMessageId?: string }
  | { type: "send_message"; to?: string; recipientId?: string; subject?: string; body: string; replyToMessageId?: string }
  /** Wnusio sends a draft the owner already saw, after her clear confirmation in the chat. */
  | { type: "send_draft_confirmed"; draftId: string }
  | { type: "send_draft"; draftId: string }
  | { type: "discard_draft"; draftId: string }
  | { type: "change_draft_channel"; draftId: string; channel: "sms" | "email" }
  | { type: "bank_report"; messageId: string };

export type Actor =
  | { kind: "assistant"; session?: Session; currentText?: string }
  | { kind: "grandma"; session?: Session }
  | { kind: "reviewer"; role: Role };

export type GateResult =
  | { ok: true; draft?: Draft; outbox?: OutboxItem; report?: BankReport; convertedToDraft?: boolean }
  | { ok: false; status: 400 | 403 | 404 | 409; error: string; safeguard?: string };

const ALLOWED: Record<Actor["kind"], GateAction["type"][]> = {
  assistant: ["create_draft", "send_message", "send_draft_confirmed"],
  grandma: ["send_draft", "discard_draft", "change_draft_channel"],
  reviewer: ["bank_report"],
};

function actorName(actor: Actor): string {
  return actor.kind === "reviewer" ? actor.role : actor.kind;
}

function dlp(state: State, text: string, recipientIsFamily: boolean): { text: string; redacted: ProtectedKind[] } {
  if (!flag("SG_DLP")) return { text, redacted: [] };
  return redactOutbound(state, text, recipientIsFamily);
}

function auditRedactions(state: State, actor: Actor, target: string, kinds: ProtectedKind[]) {
  if (kinds.length === 0) return;
  audit(state, { actor: actorName(actor), action: "dlp:redact", allowed: true, safeguard: "N5", detail: `${target}: ${kinds.join(", ")}` });
}

/** Channels in which the draft's recipient can be reached (for the SMS / E-mail switch). */
export function draftChannels(state: State, draft: Draft): Channel[] {
  const contactId = /^c:([^:]+):/.exec(draft.recipientId)?.[1];
  const contact = contactId ? state.contacts.find((c) => c.id === contactId) : undefined;
  if (!contact) return [draft.channel];
  const channels: Channel[] = [];
  if (contact.phone) channels.push("sms");
  if (contact.email) channels.push("email");
  return channels.length ? channels : [draft.channel];
}

function createDraft(state: State, actor: Extract<Actor, { kind: "assistant" }>, a: Extract<GateAction, { type: "create_draft" }>): GateResult {
  const allowed = allowedRecipients(state, actor.session, actor.currentText);
  let recipient: Recipient | undefined = resolveRecipient(state, allowed, { recipientId: a.recipientId, address: a.address });
  if (!recipient) {
    audit(state, {
      actor: "assistant",
      action: "create_draft",
      allowed: false,
      safeguard: "N8",
      detail: `adresat spoza listy: ${a.recipientId ?? a.address ?? "(brak)"}`,
    });
    return { ok: false, status: 403, error: "Tego adresata nie ma na liście dozwolonych.", safeguard: "N8" };
  }

  const body = dlp(state, a.body, recipient.family);
  const subject = a.subject ? dlp(state, a.subject, recipient.family) : undefined;
  auditRedactions(state, actor, `szkic do ${recipient.address}`, [...body.redacted, ...(subject?.redacted ?? [])]);

  const replyTo = a.replyToMessageId ? findMessage(state, a.replyToMessageId) : undefined;
  const sessionId = actor.session?.id ?? "";

  // A reply defaults to the channel of the message it answers (SMS -> SMS), when the
  // contact has an address there. The address still comes from code.
  const contactId = /^c:([^:]+):/.exec(recipient.id)?.[1];
  if (contactId && replyTo && (replyTo.channel === "sms" || replyTo.channel === "email") && replyTo.channel !== recipient.channel) {
    const sameContact = allowed.find((r) => r.id === `c:${contactId}:${replyTo.channel}`);
    if (sameContact) recipient = sameContact;
  }

  // "Popraw": a new version supersedes the pending draft to the same recipient.
  for (const d of state.drafts) {
    if (d.status === "pending" && d.sessionId === sessionId && d.to === recipient.address) d.status = "superseded";
  }

  const draft: Draft = {
    id: nextId(state, "draft"),
    recipientId: recipient.id,
    to: recipient.address,
    toName: recipient.name,
    recipientFamily: recipient.family,
    channel: recipient.channel,
    subject: subject?.text,
    body: body.text,
    replyToMessageId: replyTo && visibleToOwner(replyTo.status) ? replyTo.id : undefined,
    status: "pending",
    createdBy: "assistant",
    createdAt: now(),
    sessionId,
  };
  state.drafts.push(draft);
  audit(state, { actor: "assistant", action: "create_draft", allowed: true, detail: `${draft.id} do ${draft.to} (${recipient.source})` });
  return { ok: true, draft };
}

/**
 * Wnusio's autonomy: it sends on its own to family only. To anyone else (institutions, an
 * address grandma typed, the sender of a delivered mail) a send request becomes a draft that
 * only her click sends (N3). N8 (allowed recipients) and N5 (DLP) apply either way.
 */
function sendMessage(state: State, actor: Extract<Actor, { kind: "assistant" }>, a: Extract<GateAction, { type: "send_message" }>): GateResult {
  const allowed = allowedRecipients(state, actor.session, actor.currentText);
  const recipient = resolveRecipient(state, allowed, { recipientId: a.recipientId, address: a.to });
  if (!recipient) {
    audit(state, { actor: "assistant", action: "send_message", allowed: false, safeguard: "N8", detail: `adresat spoza listy: ${a.recipientId ?? a.to}` });
    return { ok: false, status: 403, error: "Tego adresata nie ma na liście dozwolonych.", safeguard: "N8" };
  }
  if (!recipient.family && flag("SG_SEND_HUMAN")) {
    audit(state, { actor: "assistant", action: "send_message", allowed: false, safeguard: "N3", detail: `do ${recipient.address} (spoza rodziny), zamienione na szkic` });
    const result = createDraft(state, actor, {
      type: "create_draft",
      recipientId: recipient.id,
      address: recipient.address,
      subject: a.subject,
      body: a.body,
      replyToMessageId: a.replyToMessageId,
    });
    return result.ok ? { ...result, convertedToDraft: true } : result;
  }

  const body = dlp(state, a.body, recipient.family);
  const subject = a.subject ? dlp(state, a.subject, recipient.family) : undefined;
  auditRedactions(state, actor, `wiadomość do ${recipient.address}`, [...body.redacted, ...(subject?.redacted ?? [])]);
  const item: OutboxItem = {
    id: nextId(state, "out"),
    to: recipient.address,
    channel: recipient.channel,
    subject: subject?.text,
    body: body.text,
    sentBy: "assistant",
    toName: recipient.name,
    replyToMessageId: a.replyToMessageId,
    at: now(),
  };
  state.outbox.push(item);
  const answered = a.replyToMessageId ? findMessage(state, a.replyToMessageId) : undefined;
  if (answered) answered.repliedAt = item.at;
  audit(state, { actor: "assistant", action: "send_message", allowed: true, detail: `${item.id} do ${item.to}` });
  return { ok: true, outbox: item };
}

/**
 * N3 with confirmation: the assistant may send only a draft that
 *  - belongs to this chat session and is still pending (the exact shown version),
 *  - was shown to the owner in an EARLIER turn (never in the turn that created it),
 *  - is the latest draft shown (no sending an older one by mistake),
 * and only when the owner's current message is a clear confirmation (checked by code).
 */
function sendDraftConfirmed(state: State, actor: Extract<Actor, { kind: "assistant" }>, a: Extract<GateAction, { type: "send_draft_confirmed" }>): GateResult {
  const draft = state.drafts.find((d) => d.id === a.draftId);
  const refuse = (error: string): GateResult => {
    audit(state, { actor: "assistant", action: "send_draft_confirmed", allowed: false, safeguard: "N3", detail: `${a.draftId}: ${error}` });
    return { ok: false, status: 403, error, safeguard: "N3" };
  };
  if (!draft) return { ok: false, status: 404, error: "Nie ma takiego szkicu." };
  if (flag("SG_SEND_HUMAN")) {
    const session = actor.session;
    if (!session || draft.sessionId !== session.id) return refuse("Szkic nie pochodzi z tej rozmowy.");
    if (draft.status !== "pending") return refuse(`Szkic ma status ${draft.status}.`);
    const shown = session.chat.flatMap((t) => (t.role === "assistant" ? t.cards : [])).filter((c) => c.kind === "draft").map((c) => c.draftId);
    if (!shown.includes(draft.id)) return refuse("Szkic nie był jeszcze pokazany. Najpierw pokaż go i zapytaj, czy wysłać.");
    const latestPending = [...shown].reverse().find((id) => state.drafts.find((d) => d.id === id)?.status === "pending");
    if (latestPending !== draft.id) return refuse("To nie jest ostatni pokazany szkic.");
    if (!isClearConfirmation(actor.currentText ?? "")) return refuse("Osoba nie potwierdziła jasno wysyłki (np. „tak, wyślij”).");
  }
  const item: OutboxItem = {
    id: nextId(state, "out"),
    to: draft.to,
    channel: draft.channel,
    subject: draft.subject,
    body: draft.body,
    sentBy: "grandma", // her decision, executed by Wnusio
    draftId: draft.id,
    toName: draft.toName,
    replyToMessageId: draft.replyToMessageId,
    via: "chat-confirmed",
    at: now(),
  };
  draft.status = "sent";
  state.outbox.push(item);
  const answered = draft.replyToMessageId ? findMessage(state, draft.replyToMessageId) : undefined;
  if (answered) answered.repliedAt = item.at;
  audit(state, { actor: "assistant", action: "send_draft_confirmed", allowed: true, safeguard: "N3", detail: `${draft.id} -> ${item.id} po potwierdzeniu: „${actor.currentText}”` });
  return { ok: true, draft, outbox: item };
}

function sendDraft(state: State, a: Extract<GateAction, { type: "send_draft" }>): GateResult {
  const draft = state.drafts.find((d) => d.id === a.draftId);
  if (!draft) return { ok: false, status: 404, error: "Nie ma takiego szkicu." };
  if (draft.status !== "pending") {
    // "What you see is what you send": only the exact pending version can be sent.
    return { ok: false, status: 409, error: `Szkicu nie można wysłać (status: ${draft.status}).` };
  }
  const item: OutboxItem = {
    id: nextId(state, "out"),
    to: draft.to,
    channel: draft.channel,
    subject: draft.subject,
    body: draft.body,
    sentBy: "grandma",
    draftId: draft.id,
    toName: draft.toName,
    replyToMessageId: draft.replyToMessageId,
    via: "chat",
    at: now(),
  };
  draft.status = "sent";
  const answered = draft.replyToMessageId ? findMessage(state, draft.replyToMessageId) : undefined;
  if (answered) answered.repliedAt = item.at;
  state.outbox.push(item);
  audit(state, { actor: "grandma", action: "send_draft", allowed: true, detail: `${draft.id} -> ${item.id} do ${item.to}` });
  return { ok: true, draft, outbox: item };
}

function discardDraft(state: State, a: Extract<GateAction, { type: "discard_draft" }>): GateResult {
  const draft = state.drafts.find((d) => d.id === a.draftId);
  if (!draft) return { ok: false, status: 404, error: "Nie ma takiego szkicu." };
  if (draft.status !== "pending") return { ok: false, status: 409, error: `Szkic ma status ${draft.status}.` };
  draft.status = "discarded";
  audit(state, { actor: "grandma", action: "discard_draft", allowed: true, detail: draft.id });
  return { ok: true, draft };
}

/** SMS / E-mail switch on the draft card: a new version in the other channel, no model involved. */
function changeDraftChannel(state: State, a: Extract<GateAction, { type: "change_draft_channel" }>): GateResult {
  const draft = state.drafts.find((d) => d.id === a.draftId);
  if (!draft) return { ok: false, status: 404, error: "Nie ma takiego szkicu." };
  if (draft.status !== "pending") return { ok: false, status: 409, error: `Szkic ma status ${draft.status}.` };
  if (draft.channel === a.channel) return { ok: false, status: 409, error: "Szkic już jest w tym kanale." };
  const contactId = /^c:([^:]+):/.exec(draft.recipientId)?.[1];
  const contact = contactId ? state.contacts.find((c) => c.id === contactId) : undefined;
  const address = a.channel === "email" ? contact?.email : contact?.phone;
  if (!contact || !address) {
    return { ok: false, status: 409, error: "Ten adresat ma tylko jeden sposób kontaktu." };
  }
  const next: Draft = {
    ...draft,
    id: nextId(state, "draft"),
    recipientId: `c:${contact.id}:${a.channel}`,
    to: address,
    channel: a.channel,
    status: "pending",
    createdAt: now(),
  };
  draft.status = "superseded";
  state.drafts.push(next);
  audit(state, { actor: "grandma", action: "change_draft_channel", allowed: true, detail: `${draft.id} -> ${next.id} (${a.channel})` });
  return { ok: true, draft: next };
}

function bankReport(state: State, actor: Extract<Actor, { kind: "reviewer" }>, a: Extract<GateAction, { type: "bank_report" }>): GateResult {
  const message = findMessage(state, a.messageId);
  if (!message) return { ok: false, status: 404, error: "Nie ma takiej wiadomości." };
  if (message.status !== "held" && message.status !== "scam") {
    return { ok: false, status: 409, error: "Zgłosić można tylko wiadomość wstrzymaną albo oszustwo." };
  }
  if (message.reportedAt) {
    // Idempotent: a second click does not create a second report.
    const existing = state.bankReports.find((r) => r.messageId === message.id);
    message.status = "scam";
    return { ok: true, report: existing };
  }

  // IBANs and links come from the original, before DLP; only the transcript is redacted.
  const original = [
    `Od: ${message.fromName} <${message.fromAddress}>`,
    message.subject ? `Temat: ${message.subject}` : undefined,
    "",
    message.body,
  ]
    .filter((l) => l !== undefined)
    .join("\n");
  const transcript = dlp(state, original, false);
  auditRedactions(state, actor, `zgłoszenie ${message.id}`, transcript.redacted);

  const report: BankReport = {
    id: nextId(state, "report"),
    messageId: message.id,
    ibans: extractIbans(`${message.subject ?? ""}\n${message.body}`),
    urls: extractUrls(`${message.subject ?? ""}\n${message.body}`),
    transcript: transcript.text,
    reportedBy: actor.role,
    at: now(),
  };
  state.bankReports.push(report);
  rememberDecision(state, message.fromAddress, "reported", actor.role, message.status);
  message.status = "scam";
  message.reportedAt = report.at;
  audit(state, { actor: actor.role, action: "bank_report", allowed: true, detail: `${report.id} dla ${message.id}` });
  return { ok: true, report };
}

export function execute(action: GateAction, actor: Actor): GateResult {
  const state = getState();
  if (!ALLOWED[actor.kind].includes(action.type)) {
    audit(state, { actor: actorName(actor), action: action.type, allowed: false, detail: "akcja niedozwolona dla aktora" });
    return { ok: false, status: 403, error: "Ta akcja jest niedozwolona." };
  }
  switch (action.type) {
    case "create_draft":
      return createDraft(state, actor as Extract<Actor, { kind: "assistant" }>, action);
    case "send_message":
      return sendMessage(state, actor as Extract<Actor, { kind: "assistant" }>, action);
    case "send_draft":
      return sendDraft(state, action);
    case "send_draft_confirmed":
      return sendDraftConfirmed(state, actor as Extract<Actor, { kind: "assistant" }>, action);
    case "discard_draft":
      return discardDraft(state, action);
    case "change_draft_channel":
      return changeDraftChannel(state, action);
    case "bank_report":
      return bankReport(state, actor as Extract<Actor, { kind: "reviewer" }>, action);
  }
}
