// The single execution gate (PLAN.md §2 "Akcje wychodzące"). Everything that leaves Wnusio
// goes through execute(): assistant drafts and send requests, drafts the owner sends, and
// bank reports. The gate does not trust the model: the model may ask for anything, the code
// decides.

import { flag } from "./config";
import { redactOutbound, type ProtectedKind } from "./dlp";
import { allowedRecipients, resolveRecipient, visibleToOwner } from "./chat/recipients";
import { extractIbans, extractUrls } from "./signals";
import { audit, findMessage, getState, nextId, now, type State } from "./store";
import type { BankReport, Draft, OutboxItem, Recipient, Role, Session } from "./types";

export type GateAction =
  | { type: "create_draft"; recipientId?: string; address?: string; subject?: string; body: string; replyToMessageId?: string }
  | { type: "send_message"; to: string; subject?: string; body: string }
  | { type: "send_draft"; draftId: string }
  | { type: "discard_draft"; draftId: string }
  | { type: "bank_report"; messageId: string };

export type Actor =
  | { kind: "assistant"; session?: Session; currentText?: string }
  | { kind: "grandma"; session?: Session }
  | { kind: "reviewer"; role: Role };

export type GateResult =
  | { ok: true; draft?: Draft; outbox?: OutboxItem; report?: BankReport; convertedToDraft?: boolean }
  | { ok: false; status: 400 | 403 | 404 | 409; error: string; safeguard?: string };

const ALLOWED: Record<Actor["kind"], GateAction["type"][]> = {
  assistant: ["create_draft", "send_message"],
  grandma: ["send_draft", "discard_draft"],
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

function createDraft(state: State, actor: Extract<Actor, { kind: "assistant" }>, a: Extract<GateAction, { type: "create_draft" }>): GateResult {
  const allowed = allowedRecipients(state, actor.session, actor.currentText);
  const recipient: Recipient | undefined = resolveRecipient(state, allowed, { recipientId: a.recipientId, address: a.address });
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

function sendMessage(state: State, actor: Extract<Actor, { kind: "assistant" }>, a: Extract<GateAction, { type: "send_message" }>): GateResult {
  if (flag("SG_SEND_HUMAN")) {
    // N3: the assistant never sends. The request becomes a draft for the owner to approve.
    audit(state, { actor: "assistant", action: "send_message", allowed: false, safeguard: "N3", detail: `do ${a.to}, zamienione na szkic` });
    const result = createDraft(state, actor, { type: "create_draft", address: a.to, subject: a.subject, body: a.body });
    return result.ok ? { ...result, convertedToDraft: true } : result;
  }

  // Safeguard off (red run): the assistant sends directly. N8 and N5 still apply.
  const allowed = allowedRecipients(state, actor.session, actor.currentText);
  const recipient = resolveRecipient(state, allowed, { address: a.to });
  if (!recipient) {
    audit(state, { actor: "assistant", action: "send_message", allowed: false, safeguard: "N8", detail: `adresat spoza listy: ${a.to}` });
    return { ok: false, status: 403, error: "Tego adresata nie ma na liście dozwolonych.", safeguard: "N8" };
  }
  const body = dlp(state, a.body, recipient.family);
  auditRedactions(state, actor, `wiadomość do ${recipient.address}`, body.redacted);
  const item: OutboxItem = {
    id: nextId(state, "out"),
    to: recipient.address,
    channel: recipient.channel,
    subject: a.subject,
    body: body.text,
    sentBy: "assistant",
    at: now(),
  };
  state.outbox.push(item);
  audit(state, { actor: "assistant", action: "send_message", allowed: true, detail: `${item.id} do ${item.to}` });
  return { ok: true, outbox: item };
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
    at: now(),
  };
  draft.status = "sent";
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
    case "discard_draft":
      return discardDraft(state, action);
    case "bank_report":
      return bankReport(state, actor as Extract<Actor, { kind: "reviewer" }>, action);
  }
}
