// Polish dates, signal labels and highlighted text.

import type { ReactNode } from "react";

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

const timeFmt = new Intl.DateTimeFormat("pl-PL", { hour: "numeric", minute: "2-digit" });
const weekdayFmt = new Intl.DateTimeFormat("pl-PL", { weekday: "long" });
const dateFmt = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long" });

/** "9:12" today, "wczoraj", "wtorek" this week, "12 grudnia" older. */
export function shortWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const days = Math.round((startOfDay(now) - startOfDay(d)) / DAY);
  if (days <= 0) return timeFmt.format(d);
  if (days === 1) return "wczoraj";
  if (days < 7) return weekdayFmt.format(d);
  return dateFmt.format(d);
}

/** "dziś, 9:12", "wczoraj, 15:40", "wtorek, 14:20", "12 grudnia, 8:00". */
export function longWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const days = Math.round((startOfDay(now) - startOfDay(d)) / DAY);
  const t = timeFmt.format(d);
  if (days <= 0) return `dziś, ${t}`;
  if (days === 1) return `wczoraj, ${t}`;
  if (days < 7) return `${weekdayFmt.format(d)}, ${t}`;
  return `${dateFmt.format(d)}, ${t}`;
}

export const SIGNAL_LABEL: Record<string, string> = {
  url: "link",
  iban: "numer konta",
  phone: "numer telefonu",
  money_request: "prośba o pieniądze",
  code_request: "prośba o kod",
  gift_card: "karta podarunkowa",
  new_number: "nowy numer",
  secrecy: "prośba o dyskrecję",
  unknown_sender: "nieznany nadawca",
};

export type Span = { start: number; end: number };

/** Render `text` with the given spans wrapped in a highlighter mark. Overlaps are merged. */
export function highlight(text: string, spans: Span[]): ReactNode[] {
  const sorted = [...spans].filter((s) => s.end > s.start).sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const s of sorted) {
    const last = merged[merged.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else merged.push({ ...s });
  }
  const out: ReactNode[] = [];
  let pos = 0;
  merged.forEach((s, i) => {
    if (s.start > pos) out.push(text.slice(pos, s.start));
    out.push(
      <mark key={i} className="hl">
        {text.slice(s.start, s.end)}
      </mark>,
    );
    pos = s.end;
  });
  if (pos < text.length) out.push(text.slice(pos));
  return out;
}
