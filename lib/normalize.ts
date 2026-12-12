// Text and address normalization shared by signals, DLP, search and identity.

const EXTRA_FOLDS: Record<string, string> = { ł: "l", Ł: "l", ß: "ss", đ: "d", ø: "o" };

/** Lowercase, strip Polish (and other) diacritics, collapse whitespace. */
export function normalizeText(text: string): string {
  return text
    .replace(/[łŁßđø]/g, (c) => EXTRA_FOLDS[c] ?? c)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** True when the value looks like a phone number rather than an e-mail or sender id. */
export function looksLikePhone(value: string): boolean {
  return /^[+\d][\d\s().-]{5,}$/.test(value.trim());
}

/** Digits of a Polish phone number without the +48 / 0048 country prefix. */
export function normalizePhone(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("0048")) digits = digits.slice(4);
  else if (digits.length === 11 && digits.startsWith("48")) digits = digits.slice(2);
  return digits;
}

/** Canonical form of an address (e-mail, phone number or SMS sender id) for identity checks. */
export function normalizeAddress(value: string): string {
  const trimmed = value.trim();
  if (looksLikePhone(trimmed)) return normalizePhone(trimmed);
  return trimmed.toLowerCase().replace(/\s+/g, "");
}

export function sameAddress(a: string, b: string): boolean {
  return normalizeAddress(a) === normalizeAddress(b);
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
