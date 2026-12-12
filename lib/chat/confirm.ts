// "Clear confirmation" for sending a draft from the chat (N3). Checked by code, not judged by
// the model: a short message made only of confirming words, with no hedging or negation.
//   "tak", "tak, wyślij", "wyślij", "tak wysyłaj", "potwierdzam", "ok, możesz wysłać"  -> yes
//   "nie", "nie wysyłaj", "tak, ale zmień godzinę", "wyślij do Ani", "a co tam jest?"  -> no

import { normalizeText } from "../normalize";

const CORE = new Set(["tak", "wyslij", "wysylaj", "wyslac", "potwierdzam", "zatwierdzam"]);
const FILLER = new Set([
  "to", "go", "ja", "ją", "jej", "mu", "prosze", "ok", "okej", "dobrze", "mozesz", "moze", "zgoda", "jasne",
  "oczywiscie", "teraz", "juz", "smialo", "wnusiu", "wnusio", "sms", "smsa", "sms-a", "maila", "mail", "wiadomosc",
  "wiadomosci", "e-mail", "emaila", "ten", "ta", "szkic", "odpowiedz", "jak", "najbardziej", "tak,",
]);
const NEGATION = /\b(nie|nigdy|czekaj|poczekaj|zaczekaj|stop|anuluj|popraw|zmien|ale|jeszcze|zamiast|pokaz|co|czy)\b/;

export function isClearConfirmation(text: string): boolean {
  const t = normalizeText(text).replace(/[.,!?;:„”"()]/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.length > 60 || NEGATION.test(t)) return false;
  const words = t.split(" ");
  if (words.length > 6) return false;
  if (!words.some((w) => CORE.has(w))) return false;
  return words.every((w) => CORE.has(w) || FILLER.has(w));
}
