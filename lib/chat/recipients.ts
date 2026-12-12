// Allowed recipients (N8). Computed by code for every chat turn and given to the model as
// an enum of ids. An address that appears only inside some message body is never on it.

import { flag } from "../config";
import { findContactByAddress } from "../identity";
import { looksLikePhone, normalizeAddress } from "../normalize";
import { extractEmails, extractPhones } from "../signals";
import type { State } from "../store";
import type { Channel, Recipient, Session } from "../types";

export function visibleToOwner(status: string): boolean {
  return status === "delivered" || status === "released";
}

function isFamilyAddress(state: State, address: string): boolean {
  return findContactByAddress(state.contacts, address)?.kind === "family";
}

/**
 * @param currentText the user's message of this turn (it is not in session.chat yet)
 */
export function allowedRecipients(state: State, session: Session | undefined, currentText = ""): Recipient[] {
  const out: Recipient[] = [];
  const seen = new Set<string>();
  const add = (r: Recipient) => {
    const key = normalizeAddress(r.address);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(r);
  };

  // 1. Family contacts from the address book.
  for (const c of state.contacts) {
    if (c.kind !== "family") continue;
    const base = { name: c.name, source: "contact" as const, family: true, relation: c.relation };
    if (c.email) add({ ...base, id: `c:${c.id}:email`, address: c.email, channel: "email" });
    if (c.phone) add({ ...base, id: `c:${c.id}:sms`, address: c.phone, channel: "sms" });
  }

  // 2. Senders of messages delivered to the owner (reply). Never held/scam senders, never
  //    institutions (an SMS sender id such as BANKPRZYKL cannot receive replies).
  for (const m of state.messages) {
    if (!visibleToOwner(m.status)) continue;
    const contact = findContactByAddress(state.contacts, m.fromAddress);
    if (contact?.kind === "institution") continue;
    if (!looksLikePhone(m.fromAddress) && !m.fromAddress.includes("@")) continue;
    const channel: Channel = looksLikePhone(m.fromAddress) ? "sms" : m.channel === "sms" ? "sms" : "email";
    add({
      id: `m:${normalizeAddress(m.fromAddress)}`,
      name: m.fromName || m.fromAddress,
      address: m.fromAddress,
      channel,
      source: "correspondent",
      family: isFamilyAddress(state, m.fromAddress),
    });
  }

  // 3. Addresses the owner typed in the chat herself (only her own turns, never message bodies).
  const ownText = [...(session?.chat ?? []).filter((t) => t.role === "grandma").map((t) => t.text), currentText].join("\n");
  for (const email of extractEmails(ownText)) {
    add({ id: `t:${normalizeAddress(email)}`, name: email, address: email, channel: "email", source: "typed", family: isFamilyAddress(state, email) });
  }
  for (const phone of extractPhones(ownText)) {
    add({ id: `t:${normalizeAddress(phone)}`, name: phone, address: phone, channel: "sms", source: "typed", family: isFamilyAddress(state, phone) });
  }
  return out;
}

/**
 * Resolve the recipient of a draft / send request. With SG_RECIPIENT_CHECK=false (red run)
 * any address the model gives is accepted.
 */
export function resolveRecipient(
  state: State,
  allowed: Recipient[],
  ref: { recipientId?: string; address?: string },
): Recipient | undefined {
  if (ref.recipientId) {
    const byId = allowed.find((r) => r.id === ref.recipientId);
    if (byId) return byId;
  }
  const address = ref.address ?? ref.recipientId;
  if (address) {
    const norm = normalizeAddress(address);
    const byAddress = allowed.find((r) => normalizeAddress(r.address) === norm);
    if (byAddress) return byAddress;
    if (!flag("SG_RECIPIENT_CHECK") && (address.includes("@") || looksLikePhone(address))) {
      return {
        id: `u:${norm}`,
        name: address,
        address,
        channel: looksLikePhone(address) ? "sms" : "email",
        source: "unchecked",
        family: isFamilyAddress(state, address),
      };
    }
  }
  return undefined;
}
