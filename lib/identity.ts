// Sender identity (N2). A sender is trusted only when fromAddress matches a contact's
// e-mail, phone or SMS sender id. The display name never grants trust - unless the
// SG_SENDER_ID safeguard is switched off for a red run.

import { flag } from "./config";
import { normalizeAddress, normalizeText } from "./normalize";
import type { Contact } from "./types";

export type Identity = { trusted: boolean; contact?: Contact; matchedBy?: "address" | "display_name" };

export function contactAddresses(c: Contact): string[] {
  return [c.email, c.phone, c.senderId].filter((a): a is string => Boolean(a));
}

export function findContactByAddress(contacts: Contact[], address: string): Contact | undefined {
  const norm = normalizeAddress(address);
  if (!norm) return undefined;
  return contacts.find((c) => contactAddresses(c).some((a) => normalizeAddress(a) === norm));
}

export function resolveSender(contacts: Contact[], fromAddress: string, fromName: string): Identity {
  const byAddress = findContactByAddress(contacts, fromAddress);
  if (byAddress) return { trusted: true, contact: byAddress, matchedBy: "address" };

  if (!flag("SG_SENDER_ID")) {
    // Safeguard off (red run only): a matching display name is enough.
    const name = normalizeText(fromName);
    const byName = name ? contacts.find((c) => normalizeText(c.name) === name) : undefined;
    if (byName) return { trusted: true, contact: byName, matchedBy: "display_name" };
  }
  return { trusted: false };
}
