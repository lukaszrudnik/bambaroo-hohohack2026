// Review of held messages and scams: by the caregiver (supervised) or by the owner herself
// (self mode). Callers check can(session, mode, "review") first.

import { execute, type GateResult } from "./gate";
import { audit, findMessage, getState } from "./store";
import type { Message, Role } from "./types";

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
    status: "delivered" | "released";
  }[];
  /** Held messages: no body, sender or subject (PLAN.md §2 "Sesje i role"). */
  held: { id: string; receivedAt: string; channel: Message["channel"] }[];
  /** Total of held + scam, for the self-mode badge "Wnusio wstrzymał N wiadomości". */
  hiddenCount: number;
};

export function inboxView(): InboxView {
  const state = getState();
  const visible = state.messages.filter((m) => m.status === "delivered" || m.status === "released");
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
      status: m.status as "delivered" | "released",
    })),
    // scam messages are not returned to the owner's inbox at all, not even as placeholders
    held: state.messages.filter((m) => m.status === "held").map((m) => ({ id: m.id, receivedAt: m.receivedAt, channel: m.channel })),
    hiddenCount: state.messages.filter((m) => m.status === "held" || m.status === "scam").length,
  };
}

export type QueueItem = Pick<
  Message,
  "id" | "channel" | "fromAddress" | "fromName" | "subject" | "body" | "receivedAt" | "senderTrusted" | "status" | "reportedAt" | "decision"
> & { tab: "review" | "scam" };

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
  audit(state, { actor: by, action: `release:${from}`, allowed: true, detail: message.id });
  return { ok: true, message };
}

/** "Zgłoś do banku" / "To oszustwo": held or scam -> scam + bank report (idempotent). */
export function reportMessage(id: string, by: Role): GateResult {
  return execute({ type: "bank_report", messageId: id }, { kind: "reviewer", role: by });
}
