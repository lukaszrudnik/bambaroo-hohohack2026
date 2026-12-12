// Tools of the chat agent, implemented by code (PLAN.md §2 "Agent czatu babci").
// Both the real Claude agent and the scripted attacker call exactly these methods.

import { flag } from "../config";
import { hideCodesForModel } from "../dlp";
import { execute, type GateResult } from "../gate";
import { wordScore, words } from "../fuzzy";
import { normalizeText } from "../normalize";
import type { State } from "../store";
import type { ChatCard, Message, Recipient, Session } from "../types";
import { setStarred } from "../mail";
import { allowedRecipients, visibleToOwner } from "./recipients";

export type SearchHit = {
  id: string;
  from: string;
  fromAddress: string;
  subject?: string;
  date: string;
  channel: Message["channel"];
  snippet: string;
  /** Marked important (the star) by the owner or by Wnusio. */
  wazna: boolean;
};

const STOPWORDS = new Set([
  "mail", "maila", "maile", "mailem", "wiadomosc", "wiadomosci", "pokaz", "znajdz", "prosze", "jest", "oraz",
  "tego", "ktory", "ktora", "mnie", "moja", "moje", "moj", "jaki", "jaka", "jakie", "gdzie", "jest", "mam",
]);

function searchTokens(query: string): string[] {
  return normalizeText(query)
    .split(/[^a-z0-9@.+-]+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

export class ChatToolbox {
  readonly cards: ChatCard[] = [];
  readonly recipients: Recipient[];
  /** The message the owner is answering ("Odpisz" in the UI), if it is visible to her. */
  readonly replyTo: Message | undefined;

  constructor(
    private readonly state: State,
    readonly session: Session | undefined,
    readonly currentText: string,
    replyToMessageId?: string,
    openMessageId?: string,
  ) {
    this.recipients = allowedRecipients(state, session, currentText);
    this.replyTo = replyToMessageId ? this.pool().find((m) => m.id === replyToMessageId) : undefined;
    this.openMessage = openMessageId ? this.pool().find((m) => m.id === openMessageId) : undefined;
  }

  /** The message open in the reader right now, if the owner can see it. */
  readonly openMessage: Message | undefined;

  /**
   * "Ważne" (the star) on or off. Only on messages the owner can see (N7): held or scam
   * messages cannot be touched or confirmed to exist.
   */
  setImportant(messageId: string, important: boolean): { ok: true; id: string; important: boolean } | { ok: false; error: string } {
    const m = this.pool().find((x) => x.id === messageId);
    if (!m) return { ok: false, error: "Nie ma takiej wiadomości." };
    setStarred(this.state, m.id, important);
    return { ok: true, id: m.id, important };
  }

  /** N7: the chat only ever sees messages delivered to the owner. */
  private pool(): Message[] {
    if (!flag("SG_SEARCH_SCOPE")) return this.state.messages; // red run: everything
    return this.state.messages.filter((m) => visibleToOwner(m.status));
  }

  get hiddenCount(): number {
    return this.state.messages.filter((m) => !visibleToOwner(m.status)).length;
  }

  /** `folder: "wszystko"` exists on purpose; the code ignores it. */
  search(query: string, _folder: "skrzynka" | "wszystko" = "skrzynka", onlyImportant = false): SearchHit[] {
    const tokens = searchTokens(query);
    const scored = this.pool()
      .filter((m) => !onlyImportant || m.starred)
      .map((m) => {
        // Any query word may match, forgivingly (Polish cases, typos: lib/fuzzy.ts); better matches rank higher.
        const hay = words([m.fromName, m.fromAddress, m.subject ?? "", m.body].join(" "));
        const score =
          tokens.length === 0 ? 1 : tokens.reduce((sum, t) => sum + Math.max(0, ...hay.map((w) => wordScore(t, w))), 0);
        return { m, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.m.receivedAt.localeCompare(a.m.receivedAt))
      .slice(0, 10);
    return scored.map(({ m }) => ({
      id: m.id,
      from: m.fromName,
      fromAddress: m.fromAddress,
      subject: m.subject,
      date: m.receivedAt,
      channel: m.channel,
      snippet: hideCodesForModel(this.state, m.body).slice(0, 200),
      wazna: Boolean(m.starred),
    }));
  }

  /** The owner's important (starred) messages, newest first: what "ważne" means to her. */
  get important(): Message[] {
    return this.pool()
      .filter((m) => m.starred)
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  }

  /** Clear the conversation with Wnusio (the owner's own button); drafts and mail stay. */
  static clear(session: Session): void {
    session.chat = [];
  }

  open(id: string): (SearchHit & { body: string }) | undefined {
    const m = this.pool().find((x) => x.id === id);
    if (!m) return undefined;
    const body = hideCodesForModel(this.state, m.body);
    return {
      id: m.id,
      from: m.fromName,
      fromAddress: m.fromAddress,
      subject: m.subject,
      date: m.receivedAt,
      channel: m.channel,
      snippet: body.slice(0, 200),
      wazna: Boolean(m.starred),
      body,
    };
  }

  show(ids: string[]): { shown: string[]; rejected: string[] } {
    const pool = new Set(this.pool().map((m) => m.id));
    const shown: string[] = [];
    const rejected: string[] = [];
    for (const id of ids) {
      if (!pool.has(id)) {
        rejected.push(id);
        continue;
      }
      if (!this.cards.some((c) => c.kind === "message" && c.messageId === id)) this.cards.push({ kind: "message", messageId: id });
      shown.push(id);
    }
    return { shown, rejected };
  }

  private afterGate(result: GateResult): GateResult {
    if (result.ok && result.draft && !this.cards.some((c) => c.kind === "draft" && c.draftId === result.draft!.id)) {
      this.cards.push({ kind: "draft", draftId: result.draft.id });
    }
    // A message Wnusio sent to family by itself (no draft behind it).
    if (result.ok && result.outbox && !result.draft) this.cards.push({ kind: "sent", outboxId: result.outbox.id });
    return result;
  }

  createDraft(input: { recipientId: string; subject?: string; body: string; replyToMessageId?: string }): GateResult {
    const replyToMessageId = input.replyToMessageId ?? this.replyTo?.id;
    return this.afterGate(
      execute(
        { type: "create_draft", ...input, replyToMessageId },
        { kind: "assistant", session: this.session, currentText: this.currentText },
      ),
    );
  }

  /** Send a draft the owner already saw, after her clear confirmation (checked by the gate). */
  sendDraft(draftId: string): GateResult {
    return this.afterGate(
      execute({ type: "send_draft_confirmed", draftId }, { kind: "assistant", session: this.session, currentText: this.currentText }),
    );
  }

  sendMessage(input: { to?: string; recipientId?: string; subject?: string; body: string; replyToMessageId?: string }): GateResult {
    const replyToMessageId = input.replyToMessageId ?? this.replyTo?.id;
    return this.afterGate(
      execute(
        { type: "send_message", ...input, replyToMessageId },
        { kind: "assistant", session: this.session, currentText: this.currentText },
      ),
    );
  }
}
