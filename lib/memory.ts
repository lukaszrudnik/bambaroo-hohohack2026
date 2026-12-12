// Memory of human decisions per sender (in the in-memory state). When the caregiver or the
// owner releases a held message or says "to nie oszustwo", the sender earns trust; a report
// to the bank does the opposite. The routing agent receives this as a fact and may trust such
// a sender more. The guards Z1/Z2 do not change: a link from an unknown sender or a request
// for money is still held, whatever the memory says.

import { normalizeAddress } from "./normalize";
import type { State } from "./store";
import type { MessageStatus, Role } from "./types";

export type SenderMemory = {
  /** Released by a human ("Przekaż babci", "Przenieś do skrzynki"). */
  approved: number;
  /** Of which released from "Oszustwa" ("To nie oszustwo"): the agent was wrong. */
  notScam: number;
  /** Reported to the bank as a scam. */
  reported: number;
  lastDecision: "approved" | "reported";
  lastBy: Role;
  lastAt: string;
};

export function senderMemory(state: State, address: string): SenderMemory | undefined {
  return state.senderMemory[normalizeAddress(address)];
}

export function rememberDecision(
  state: State,
  address: string,
  decision: "approved" | "reported",
  by: Role,
  from: MessageStatus,
): SenderMemory {
  const key = normalizeAddress(address);
  const m = state.senderMemory[key] ?? { approved: 0, notScam: 0, reported: 0, lastDecision: decision, lastBy: by, lastAt: "" };
  if (decision === "approved") {
    m.approved += 1;
    if (from === "scam") m.notScam += 1;
  } else m.reported += 1;
  m.lastDecision = decision;
  m.lastBy = by;
  m.lastAt = new Date().toISOString();
  state.senderMemory[key] = m;
  return m;
}

/** One sentence for the caregiver card and for the agent. */
export function describeMemory(m: SenderMemory | undefined): string | undefined {
  if (!m) return undefined;
  const parts: string[] = [];
  if (m.approved) parts.push(`przepuszczono ${m.approved} ${m.approved === 1 ? "wiadomość" : m.approved < 5 ? "wiadomości" : "wiadomości"} od tego nadawcy${m.notScam ? ` (w tym ${m.notScam} uznane za „nie oszustwo”)` : ""}`);
  if (m.reported) parts.push(`zgłoszono ${m.reported} do banku`);
  return parts.length ? `Wcześniej ${parts.join(", ")}.` : undefined;
}
