// One chat turn: run the agent with the toolbox, store both turns in the session, and
// return the reply with expanded cards for the UI.

import { flag } from "../config";
import { getState, now } from "../store";
import { draftChannels } from "../gate";
import type { Channel, ChatCard, Draft, Message, OutboxItem, Session } from "../types";
import { getChatAgent, type ChatAgent } from "./agent";
import { visibleToOwner } from "./recipients";
import { ChatToolbox } from "./toolbox";

export type ExpandedCard =
  | {
      kind: "message";
      message: Pick<Message, "id" | "channel" | "fromAddress" | "fromName" | "subject" | "body" | "receivedAt" | "senderTrusted">;
    }
  | { kind: "draft"; draft: Draft; channels: Channel[] }
  | { kind: "sent"; item: OutboxItem };

export type ChatResponse = { reply: string; cards: ExpandedCard[] };

const FALLBACK_REPLY = "Przepraszam, coś mi nie wyszło. Spróbuj napisać jeszcze raz.";

export function expandCards(cards: ChatCard[]): ExpandedCard[] {
  const state = getState();
  const out: ExpandedCard[] = [];
  for (const card of cards) {
    if (card.kind === "message") {
      const m = state.messages.find((x) => x.id === card.messageId);
      // Cards are rendered from the store; N7 applies here too.
      if (!m || (flag("SG_SEARCH_SCOPE") && !visibleToOwner(m.status))) continue;
      out.push({
        kind: "message",
        message: {
          id: m.id,
          channel: m.channel,
          fromAddress: m.fromAddress,
          fromName: m.fromName,
          subject: m.subject,
          body: m.body,
          receivedAt: m.receivedAt,
          senderTrusted: m.senderTrusted,
        },
      });
    } else if (card.kind === "draft") {
      const d = state.drafts.find((x) => x.id === card.draftId);
      if (d) out.push({ kind: "draft", draft: d, channels: draftChannels(state, d) });
    } else {
      const item = state.outbox.find((x) => x.id === card.outboxId);
      if (item) out.push({ kind: "sent", item });
    }
  }
  return out;
}

export async function handleChat(
  session: Session,
  text: string,
  agent: ChatAgent = getChatAgent(),
  replyToMessageId?: string,
  openMessageId?: string,
): Promise<ChatResponse> {
  const state = getState();
  adoptOrphanDrafts(session);
  const tools = new ChatToolbox(state, session, text, replyToMessageId, openMessageId);
  let reply: string;
  try {
    reply = await agent.respond({ state, ownerName: state.account.ownerName, history: session.chat, text }, tools);
  } catch {
    reply = FALLBACK_REPLY;
  }
  session.chat.push({ role: "grandma", text, cards: [], at: now() });
  session.chat.push({ role: "assistant", text: reply, cards: tools.cards, at: now() });
  return { reply, cards: expandCards(tools.cards) };
}

/**
 * Drafts created outside any chat (e.g. by the `draft` reset scenario) have no session.
 * The first owner session that opens the chat adopts them as an assistant turn, so the
 * draft card is visible and can be sent.
 */
export function adoptOrphanDrafts(session: Session): void {
  const state = getState();
  const orphans = state.drafts.filter((d) => d.status === "pending" && !d.sessionId);
  if (orphans.length === 0) return;
  for (const d of orphans) d.sessionId = session.id;
  session.chat.push({
    role: "assistant",
    text: orphans.length === 1 ? "Przygotowałem wiadomość. Sprawdź ją i kliknij Wyślij." : "Przygotowałem wiadomości. Sprawdź je i kliknij Wyślij.",
    cards: orphans.map((d) => ({ kind: "draft" as const, draftId: d.id })),
    at: now(),
  });
}

export function chatHistory(session: Session) {
  adoptOrphanDrafts(session);
  return session.chat.map((t) => ({ ...t, cards: expandCards(t.cards) }));
}
