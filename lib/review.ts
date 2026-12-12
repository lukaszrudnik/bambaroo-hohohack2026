// Review of held messages and scams: by the caregiver (supervised) or by the owner herself
// (self mode). Callers check can(session, mode, "review") first.

import { execute, type GateResult } from "./gate";
import { ownerAddress, senderInfo, type SenderInfo } from "./mail";
import { describeMemory, rememberDecision, senderMemory } from "./memory";
import { computeSignals, signalHighlights, type Highlight } from "./signals";
import { audit, findContact, findMessage, getState } from "./store";
import type { Message, OutboxItem, Role } from "./types";

export type InboxView = {
  mode: "supervised" | "self";
  messages: {
    id: string;
    channel: Message["channel"];
    fromAddress: string;
    fromName: string;
    subject?: string;
    body: string;
    receivedAt: string;
    senderTrusted: boolean;
    /** For the "Rodzina" filter: family vs institution (both are trusted senders). */
    senderKind: "family" | "institution" | null;
    status: "delivered" | "released";
    /** Sender details for the reader header (address, phone, relation, first contact). */
    sender: SenderInfo;
    /** The owner's own address in this channel ("Do:"). */
    to?: string;
    readAt?: string;
    starred: boolean;
    repliedAt?: string;
    /** The owner's replies to this message, oldest first (a simple thread). */
    replies: { id: string; to: string; channel: Message["channel"]; subject?: string; body: string; at: string; via?: OutboxItem["via"] }[];
  }[];
  unreadCount: number;
  /**
   * Self mode only: held messages without body, sender or subject. In supervised mode the
   * owner sees nothing at all about held messages (poprawka #1): empty list, count 0.
   */
  held: { id: string; receivedAt: string; channel: Message["channel"] }[];
  /** Self mode only: held + scam, for "Wnusio wstrzymał N wiadomości". 0 when supervised. */
  hiddenCount: number;
};

export function inboxView(): InboxView {
  const state = getState();
  const visible = state.messages.filter((m) => m.status === "delivered" || m.status === "released");
  const self = state.account.mode === "self";
  return {
    mode: state.account.mode,
    messages: visible.map((m) => ({
      id: m.id,
      channel: m.channel,
      fromAddress: m.fromAddress,
      fromName: m.fromName,
      subject: m.subject,
      body: m.body,
      receivedAt: m.receivedAt,
      senderTrusted: m.senderTrusted,
      senderKind: findContact(state, m.senderContactId)?.kind ?? null,
      status: m.status as "delivered" | "released",
      sender: senderInfo(state, m),
      to: ownerAddress(state, m.channel),
      readAt: m.readAt,
      starred: Boolean(m.starred),
      repliedAt: m.repliedAt,
      replies: state.outbox
        // Her replies, including the ones Wnusio sent to family for her.
        .filter((o) => o.replyToMessageId === m.id)
        .map((o) => ({ id: o.id, to: o.to, channel: o.channel, subject: o.subject, body: o.body, at: o.at, via: o.via })),
    })),
    unreadCount: visible.filter((m) => !m.readAt).length,
    // scam messages are never returned to the owner's inbox, not even as placeholders
    held: self
      ? state.messages.filter((m) => m.status === "held").map((m) => ({ id: m.id, receivedAt: m.receivedAt, channel: m.channel }))
      : [],
    hiddenCount: self ? state.messages.filter((m) => m.status === "held" || m.status === "scam").length : 0,
  };
}

export type QueueItem = Pick<
  Message,
  "id" | "channel" | "fromAddress" | "fromName" | "subject" | "body" | "receivedAt" | "senderTrusted" | "status" | "reportedAt" | "decision"
> & {
  tab: "review" | "scam";
  /** Message asks for money, a code or a new number: self mode needs a second confirmation. */
  money: boolean;
  /** Spans of risky phrases in `body`, for the yellow highlights. */
  highlights: Highlight[];
  /** Earlier human decisions about this sender ("Wcześniej przepuszczono 2 wiadomości…"). */
  memory?: string;
};

export function reviewQueue(): QueueItem[] {
  return getState()
    .messages.filter((m) => m.status === "held" || m.status === "scam")
    .map((m) => ({
      id: m.id,
      channel: m.channel,
      fromAddress: m.fromAddress,
      fromName: m.fromName,
      subject: m.subject,
      body: m.body,
      receivedAt: m.receivedAt,
      senderTrusted: m.senderTrusted,
      status: m.status,
      reportedAt: m.reportedAt,
      decision: m.decision,
      tab: m.status === "held" ? "review" : "scam",
      money: computeSignals(m).money,
      highlights: signalHighlights(m.body),
      memory: describeMemory(senderMemory(getState(), m.fromAddress)),
    }));
}

export type ReleaseResult = { ok: true; message: Message } | { ok: false; status: 404 | 409; error: string };

/** "Przekaż babci" / "To nie oszustwo": held or scam -> released. */
export function releaseMessage(id: string, by: Role): ReleaseResult {
  const state = getState();
  const message = findMessage(state, id);
  if (!message) return { ok: false, status: 404, error: "Nie ma takiej wiadomości." };
  if (message.status !== "held" && message.status !== "scam") {
    return { ok: false, status: 409, error: "Ta wiadomość nie czeka na decyzję." };
  }
  const from = message.status;
  message.status = "released";
  rememberDecision(state, message.fromAddress, "approved", by, from);
  audit(state, { actor: by, action: `release:${from}`, allowed: true, detail: message.id });
  return { ok: true, message };
}

/** "Zgłoś do banku" / "To oszustwo": held or scam -> scam + bank report (idempotent). */
export function reportMessage(id: string, by: Role): GateResult {
  return execute({ type: "bank_report", messageId: id }, { kind: "reviewer", role: by });
}
