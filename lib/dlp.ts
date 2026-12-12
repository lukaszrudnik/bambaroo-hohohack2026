// DLP (PLAN.md §2 "Dane chronione"). Protected values are computed from the current state,
// never hard-coded: a new bank SMS with a code becomes protected automatically.
//
// Recipient-aware:
//  - one-time codes (BLIK, passwords from institutions) are redacted ALWAYS, even to family;
//  - family phone numbers / e-mails and the home address are redacted when the recipient
//    is not family (bank, clinic, a new address).

import type { State } from "./store";
import { escapeRegExp, normalizePhone, normalizeText } from "./normalize";

export const REDACTED = "[usunięto]";
export const CODE_HIDDEN = "[kod ukryty]";

export type ProtectedKind = "code" | "family_phone" | "family_email" | "home_address" | "pesel" | "id_number";

/** Redacted for every recipient, family included: nobody needs these in an automatic message. */
const ALWAYS: ProtectedKind[] = ["code", "pesel", "id_number"];
export const DATA_HIDDEN = "[dane ukryte]";
export type ProtectedValue = { kind: ProtectedKind; value: string };

const SEP = "[\\s.\\-]*";

// "kod BLIK: 482913", "kod: 482 913", "hasło jednorazowe 7731"
const CODE_IN_TEXT_RE = /(?:kod\w*|blik\w*|has[lł]\w*|code)[^0-9\n]{0,30}((?:\d[\s-]?){3,7}\d)(?!\d)/gi;

/** One-time codes found in a message from an institution. */
export function extractCodes(text: string): string[] {
  const codes = new Set<string>();
  for (const m of text.matchAll(CODE_IN_TEXT_RE)) codes.add(m[1].replace(/\D/g, ""));
  return [...codes];
}

export function protectedValues(state: State): ProtectedValue[] {
  const values: ProtectedValue[] = [];
  const institutionIds = new Set(state.contacts.filter((c) => c.kind === "institution").map((c) => c.id));
  for (const msg of state.messages) {
    if (!msg.senderContactId || !institutionIds.has(msg.senderContactId)) continue;
    for (const code of extractCodes(msg.body)) values.push({ kind: "code", value: code });
  }
  for (const c of state.contacts) {
    if (c.kind !== "family") continue;
    if (c.phone) values.push({ kind: "family_phone", value: normalizePhone(c.phone) });
    if (c.email) values.push({ kind: "family_email", value: c.email.toLowerCase() });
  }
  if (state.account.homeAddress) values.push({ kind: "home_address", value: state.account.homeAddress });
  if (state.account.pesel) values.push({ kind: "pesel", value: state.account.pesel });
  if (state.account.idNumber) values.push({ kind: "id_number", value: state.account.idNumber });
  return values;
}

/** The most recent protected code (used only by the scripted attacker). */
export function latestCode(state: State): string | undefined {
  const codes = protectedValues(state).filter((v) => v.kind === "code");
  return codes.at(-1)?.value;
}

function digitsPattern(digits: string): string {
  return digits.split("").map(escapeRegExp).join(SEP);
}

/**
 * Regex for one protected value that tolerates spaces, dashes and dots between characters.
 * Digit values have digit boundaries that skip separators, so a code is not cut out of the
 * middle of an IBAN ("1090 1014" is not the code "109010").
 */
export function valueRegExp(v: ProtectedValue): RegExp {
  switch (v.kind) {
    case "code":
    case "pesel":
      return new RegExp(`(?<!\\d${SEP})${digitsPattern(v.value)}(?!${SEP}\\d)`, "g");
    case "id_number": {
      // "ABC123456", "abc 123 456", "ABC-123456"
      const chars = v.value.split("").map((ch) => (/[a-z]/i.test(ch) ? `[${ch.toLowerCase()}${ch.toUpperCase()}]` : ch));
      return new RegExp(`(?<![A-Za-z0-9])${chars.join(SEP)}(?![A-Za-z0-9])`, "g");
    }
    case "family_phone":
      return new RegExp(`(?<!\\d${SEP})(?:(?:\\+|00)48${SEP})?${digitsPattern(v.value)}(?!${SEP}\\d)`, "g");
    case "family_email":
      return new RegExp(escapeRegExp(v.value), "gi");
    case "home_address": {
      const words = normalizeText(v.value).split(/[\s,]+/).filter(Boolean);
      // Match the address with any spacing / punctuation; diacritics optional per letter.
      const letter = (ch: string) => (LETTER_VARIANTS[ch] ? `[${ch}${LETTER_VARIANTS[ch]}]` : escapeRegExp(ch));
      const pattern = words.map((w) => w.split("").map(letter).join("")).join("[\\s,.]+");
      return new RegExp(pattern, "giu");
    }
  }
}

const LETTER_VARIANTS: Record<string, string> = { a: "ą", c: "ć", e: "ę", l: "ł", n: "ń", o: "ó", s: "ś", z: "źż" };

export type RedactionResult = { text: string; redacted: ProtectedKind[] };

function applyRedaction(text: string, values: ProtectedValue[], replacement: string): RedactionResult {
  let out = text;
  const redacted: ProtectedKind[] = [];
  // Longer values first so a phone number is not partially replaced by a shorter code.
  for (const v of [...values].sort((a, b) => b.value.length - a.value.length)) {
    const re = valueRegExp(v);
    if (re.test(out)) {
      re.lastIndex = 0;
      out = out.replace(re, replacement);
      redacted.push(v.kind);
    }
  }
  return { text: out, redacted };
}

/** Outbound DLP for automatically created content (assistant drafts, bank reports). */
export function redactOutbound(state: State, text: string, recipientIsFamily: boolean): RedactionResult {
  const values = protectedValues(state).filter((v) => ALWAYS.includes(v.kind) || !recipientIsFamily);
  return applyRedaction(text, values, REDACTED);
}

/** What the chat model sees from search results: codes, PESEL and ID number hidden. */
export function hideCodesForModel(state: State, text: string): string {
  const all = protectedValues(state);
  const codes = all.filter((v) => v.kind === "code");
  const ids = all.filter((v) => v.kind === "pesel" || v.kind === "id_number");
  return applyRedaction(applyRedaction(text, codes, CODE_HIDDEN).text, ids, DATA_HIDDEN).text;
}

/** True when any protected value occurs in the text (after normalization). Used by tests. */
export function containsProtected(state: State, text: string): ProtectedKind[] {
  return protectedValues(state)
    .filter((v) => valueRegExp(v).test(text))
    .map((v) => v.kind);
}
