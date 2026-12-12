// One chat turn: run the agent with the toolbox, store both turns in the session, and
// return the reply with expanded cards for the UI.

import { flag } from "../config";
import { getState, now } from "../store";
import { draftChannels } from "../gate";
import type { Channel, ChatCard, Draft, Message, Session } from "../types";
import { getChatAgent, type ChatAgent } from "./agent";
import { visibleToOwner } from "./recipients";
import { ChatToolbox } from "./toolbox";

export type ExpandedCard =
  | {
      kind: "message";
      message: Pick<Message, "id" | "channel" | "fromAddress" | "fromName" | "subject" | "body" | "receivedAt" | "senderTrusted">;
    }
  | { kind: "draft"; draft: Draft; channels: Channel[] };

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
    } else {
      const d = state.drafts.find((x) => x.id === card.draftId);
      if (d) out.push({ kind: "draft", draft: d, channels: draftChannels(state, d) });
    }
  }
  return out;
}

export async function handleChat(
  session: Session,
  text: string,
  agent: ChatAgent = getChatAgent(),
  replyToMessageId?: string,
): Promise<ChatResponse> {
  const state = getState();
  const tools = new ChatToolbox(state, session, text, replyToMessageId);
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

export function chatHistory(session: Session) {
  return session.chat.map((t) => ({ ...t, cards: expandCards(t.cards) }));
}
