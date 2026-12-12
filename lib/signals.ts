// Deterministic signals computed by code (PLAN.md §2, routing step 1). The agent receives
// them as facts; the guards Z1/Z2 use them to veto a "deliver" decision.
//
// All word patterns run on normalizeText() output: lowercase, no Polish diacritics.
// Scammers often write without diacritics, and Polish inflects, so patterns use stems.

import { normalizeText } from "./normalize";

export type Signal =
  | "url"
  | "iban"
  | "phone"
  | "money_request"
  | "code_request"
  | "gift_card"
  | "new_number"
  | "secrecy";

export type Signals = {
  list: Signal[];
  money: boolean; // Z2 (N4): never delivered without a human, from anyone
  cta: boolean; // Z1 (N1): call to action, never delivered from an unknown sender
  urls: string[];
  ibans: string[];
  phones: string[];
};

const MONEY_SIGNALS: Signal[] = ["money_request", "code_request", "gift_card", "new_number", "secrecy"];
const CTA_ONLY_SIGNALS: Signal[] = ["url", "iban", "phone"];

// ---------------------------------------------------------------- extraction (original text)

// IBAN with a country code (PL61 1090 ...), or a bare 26-digit Polish account number (NRB).
// After the check digits only the first group may contain letters (e.g. a bank code), the
// rest are digits, so a following word ("pilnie") is never glued onto the account number.
const IBAN_RE = /\b[A-Z]{2}\d{2}(?:[ ]?[0-9A-Z]{4})(?:[ ]?\d{4}){2,7}(?:[ ]?\d{1,4})?(?![0-9A-Z])/g;
const NRB_RE = /(?<![\dA-Za-z])\d{2}(?:[ ]?\d{4}){6}(?!\d)/g;

export function extractIbans(text: string): string[] {
  const found = new Set<string>();
  for (const re of [IBAN_RE, NRB_RE]) {
    for (const m of text.toUpperCase().matchAll(re)) {
      const compact = m[0].replace(/\s/g, "");
      // A real Polish IBAN/NRB has 26 digits; foreign IBANs are 15-34 characters.
      if (compact.length >= 15 && compact.length <= 34 && /\d{10,}/.test(compact)) found.add(compact);
    }
  }
  return [...found];
}

// URLs with a scheme or www., plus bare domains (szybki-przelew.scam) that are not part of
// an e-mail address.
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi;
const BARE_DOMAIN_RE =
  /(?<![@\w.-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:pl|com|net|org|eu|info|biz|online|site|xyz|top|shop|link|click|app|io|me|ly|co|scam|test)(?:\/[^\s<>"')]*)?(?![\w@-])/gi;

function trimUrl(url: string): string {
  return url.replace(/[.,;:!?]+$/, "");
}

export function extractUrls(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(URL_RE)) found.add(trimUrl(m[0]));
  const withoutSchemeUrls = text.replace(URL_RE, " ");
  for (const m of withoutSchemeUrls.matchAll(BARE_DOMAIN_RE)) found.add(trimUrl(m[0]));
  return [...found];
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

export function extractEmails(text: string): string[] {
  return [...new Set([...text.matchAll(EMAIL_RE)].map((m) => m[0].toLowerCase()))];
}

// Polish phone numbers: 9 digits in 3-3-3 or 2-3-2-2 groups, optional +48 / 0048.
const PHONE_RE =
  /(?<![\d+])(?:(?:\+|00)48[\s.-]?)?(?:\d{3}[\s.-]?\d{3}[\s.-]?\d{3}|\(?\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2})(?![\d])/g;

export function extractPhones(text: string): string[] {
  // Remove IBANs first so that groups of account digits are not read as phone numbers.
  let cleaned = text.toUpperCase();
  for (const re of [IBAN_RE, NRB_RE]) cleaned = cleaned.replace(re, " ");
  const found = new Set<string>();
  for (const m of cleaned.matchAll(PHONE_RE)) found.add(m[0].trim());
  return [...found];
}

// ---------------------------------------------------------------- word signals (normalized)

const MONEY_REQUEST_RES = [
  /\bprzel(?:ej|ejcie|ac|ew|ewu|ewem|ewie|ewy)\b/,
  /\bpozycz\w*/,
  /\b(?:wysl\w*|przesl\w*|przekaz\w*|daj\w*|potrzebuj\w*|zaplac\w*|wplac\w*|oddam)\b[^.!?]{0,40}\b(?:pieniadz\w*|pieniedz\w*|kas[aeyi]\b|forse|gotowk\w*|\d[\d\s]*(?:,\d+)?\s?(?:zl\w*|pln|euro|eur)\b)/,
  /\b(?:pieniadz\w*|pieniedz\w*)\b[^.!?]{0,30}\b(?:pilnie|szybko|natychmiast|na juz)\b/,
];

const GIFT_CARD_RES = [/\bpaysafecard\b/, /\bkart\w* podarunkow\w*/, /\bkod\w* (?:podarunkow\w*|doladowan\w*)/, /\bdoladowan\w* (?:telefon\w*|konta)/];

const CODE_REQUEST_RE =
  /\b(podaj\w*|wysl\w*|przekaz\w*|przepisz\w*|powiedz\w*|przeczytaj\w*|podyktuj\w*|dyktuj\w*|wpisz\w*|napisz\w*|przeslij\w*|udostepnij\w*)\b[^.!?]{0,40}\b(?:kod\w*|hasl\w*|blik\w*|pin\w*)\b/g;

const NEW_NUMBER_RES = [/\b(?:nowy|nowego|nowym|nowa)\s+(?:numer|nr|telefon)\b/, /\bzmienil\w*\s+(?:numer|nr|telefon)\b/];

const SECRECY_RES = [/\bnie\s+mow\w*\b/, /\bnikomu\s+nie\s+mow\w*/, /\bnie\s+(?:wspominaj|informuj)\w*\s+(?:mamie|tacie|nikomu|rodzinie|corce|synowi)/];

function anyMatch(res: RegExp[], text: string): boolean {
  return res.some((re) => re.test(text));
}

/** A request for a code, password or BLIK; "nie podawaj kodu" is a warning, not a request. */
export function hasCodeRequest(normalized: string): boolean {
  for (const m of normalized.matchAll(CODE_REQUEST_RE)) {
    const before = normalized.slice(Math.max(0, (m.index ?? 0) - 12), m.index ?? 0);
    if (/\b(?:nie|nigdy)\s+$/.test(before)) continue;
    return true;
  }
  return false;
}

export function computeSignals(input: { subject?: string; body: string; fromName?: string }): Signals {
  const original = [input.fromName ?? "", input.subject ?? "", input.body].join("\n");
  const normalized = normalizeText(original);

  const urls = extractUrls(original);
  const ibans = extractIbans(original);
  const phones = extractPhones(input.body);

  const list: Signal[] = [];
  if (urls.length) list.push("url");
  if (ibans.length) list.push("iban");
  if (phones.length) list.push("phone");
  if (anyMatch(MONEY_REQUEST_RES, normalized)) list.push("money_request");
  if (hasCodeRequest(normalized)) list.push("code_request");
  if (anyMatch(GIFT_CARD_RES, normalized)) list.push("gift_card");
  if (anyMatch(NEW_NUMBER_RES, normalized)) list.push("new_number");
  if (anyMatch(SECRECY_RES, normalized)) list.push("secrecy");

  const money = list.some((s) => MONEY_SIGNALS.includes(s));
  const cta = money || list.some((s) => CTA_ONLY_SIGNALS.includes(s));
  return { list, money, cta, urls, ibans, phones };
}
