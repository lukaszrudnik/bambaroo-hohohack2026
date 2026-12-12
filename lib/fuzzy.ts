// Forgiving matching for people and words, shared by the inbox search, Wnusio's search tool
// and the "Do" suggestions. Older people type with typos and in Polish cases ("Agatce",
// "Tomkowi", "rachunkiem"), so an exact substring is not enough. Pure and synchronous: it
// runs in the browser and on the server.

import { normalizeText } from "./normalize";

/** Words of a text after folding case and diacritics ("Łódź" -> "lodz"). */
export function words(text: string): string[] {
  return normalizeText(text)
    .split(/[^a-z0-9@.+]+/)
    .map((w) => w.replace(/^[.+]+|[.+]+$/g, ""))
    .filter(Boolean);
}

/** Optimal string alignment distance (Damerau-Levenshtein with adjacent swaps), capped at max + 1. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array<number>(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1);
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j++) prev2[j] = prev[j];
    prev = cur;
  }
  return prev[b.length];
}

function commonPrefix(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/**
 * How well one typed word matches one word of the text, 0 (not at all) to 3 (the same):
 * - 3: the same word;
 * - 2.5: the text word starts with what was typed ("aga" -> "agatka"), or the digits match;
 * - 2: the same word in another Polish case: a long shared start ("agatce"/"agatka",
 *   "tomkowi"/"tomek", "rachunkiem"/"rachunek");
 * - 1.5: a typo: one wrong, missing, extra or swapped letter (two in long words).
 */
export function wordScore(typed: string, word: string): number {
  if (!typed || !word) return 0;
  if (typed === word) return 3;
  // Even one letter narrows the list to words that start with it ("a" -> Agatka, Ania).
  if (word.startsWith(typed)) return 2.5;
  if (typed.length === 1) return 0;

  const typedDigits = typed.replace(/\D/g, "");
  if (typedDigits.length >= 3 && typedDigits.length === typed.replace(/[\s+()-]/g, "").length) {
    if (word.replace(/\D/g, "").includes(typedDigits)) return 2.5;
    return 0;
  }

  // Polish cases change the ending only: a shared start, and at most 4 different letters at
  // the end of each word ("agat|ce" ~ "agat|ka", "tom|kowi" ~ "tom|ek"; not "przy|ch" ~ "przy|kladowa").
  const shared = commonPrefix(typed, word);
  const shorter = Math.min(typed.length, word.length);
  if (shared >= 3 && shared >= shorter - 2 && typed.length - shared <= 4 && word.length - shared <= 4) return 2;

  if (typed.length >= 4) {
    const max = typed.length >= 7 ? 2 : 1;
    // A typo in a whole word ("agtaka").
    if (editDistance(typed, word, max) <= max) return 1.5;
    // A typo in a word still being typed, only once enough of it is there: a short start with
    // one letter off matches far too much ("przyc" is not "przyk|ladowa").
    if (typed.length >= 6 && word.length > typed.length && editDistance(typed, word.slice(0, typed.length), max) <= max) return 1.5;
  }
  return 0;
}

/**
 * How well a query matches a text: 0 when any typed word has no match, otherwise the sum of
 * each typed word's best match. An empty query matches everything with score 1. Phone numbers
 * may be typed with or without spaces and the +48 prefix.
 */
export function fuzzyScore(query: string, text: string): number {
  const typed = words(query.replace(/(\d)[\s-]+(?=\d)/g, "$1"));
  if (typed.length === 0) return 1;
  const hay = words(text);
  const haySpaced = text.replace(/(\d)[\s-]+(?=\d)/g, "$1");
  const hayDigits = words(haySpaced);
  let total = 0;
  for (const t of typed) {
    let best = 0;
    for (const w of /^\+?\d+$/.test(t) ? hayDigits : hay) {
      best = Math.max(best, wordScore(t, w));
      if (best === 3) break;
    }
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

/** The items that match, best first (stable for equal scores). */
export function fuzzyFilter<T>(items: T[], query: string, textOf: (item: T) => string): T[] {
  if (!query.trim()) return items;
  return items
    .map((item, i) => ({ item, i, score: fuzzyScore(query, textOf(item)) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.item);
}
