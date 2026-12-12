// The little Markdown Wnusio writes in the chat: paragraphs, **bold**, *italic*, bullet and
// numbered lists, headings. Built as React elements (never innerHTML). Links stay plain text:
// a clickable link written by the model has no place in a scam guard for seniors.

import type { ReactNode } from "react";

type TextBlock = { kind: "p" | "h"; lines: string[] };
type ListBlock = { kind: "ul" | "ol"; items: string[] };
type Block = TextBlock | ListBlock;

const isList = (b: Block | undefined): b is ListBlock => b?.kind === "ul" || b?.kind === "ol";

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;

function blocks(text: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", lines: para });
    para = [];
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const heading = bullet || numbered ? null : HEADING.exec(line);
    const listMatch = bullet ?? numbered;
    if (listMatch) {
      flush();
      const kind = bullet ? "ul" : "ol";
      const last = out[out.length - 1];
      const item = listMatch[1];
      if (isList(last) && last.kind === kind) last.items.push(item);
      else out.push({ kind, items: [item] });
    } else if (heading) {
      flush();
      out.push({ kind: "h", lines: [heading[1]] });
    } else {
      // A plain line right after a list item continues that item.
      const last = out[out.length - 1];
      if (!para.length && isList(last) && /^\s+/.test(raw)) {
        last.items[last.items.length - 1] += ` ${line.trim()}`;
      } else {
        para.push(line);
      }
    }
  }
  flush();
  return out;
}

// **bold** / __bold__, *italic* / _italic_ (underscores only at word edges, so moj_plik stays),
// `code`, [text](link) -> text.
const INLINE =
  /(\*\*|(?<![\p{L}\d])__)(.+?)(?:\*\*|__(?![\p{L}\d]))|(\*|(?<![\p{L}\d])_)(?=\S)(.+?)(?<=\S)(?:\*|_(?![\p{L}\d]))|`([^`]+)`|\[([^\]]+)\]\([^)]*\)/gu;

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let pos = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > pos) out.push(text.slice(pos, at));
    const k = `${key}-${n++}`;
    if (m[2] !== undefined) out.push(<strong key={k}>{inline(m[2], k)}</strong>);
    else if (m[4] !== undefined) out.push(<em key={k}>{inline(m[4], k)}</em>);
    else if (m[5] !== undefined) out.push(<span key={k}>{m[5]}</span>);
    else out.push(m[6]);
    pos = at + m[0].length;
  }
  if (pos < text.length) out.push(text.slice(pos));
  return out;
}

export function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className="md">
      {blocks(text).map((b, i) => {
        const k = `b${i}`;
        if (isList(b)) {
          const List = b.kind;
          return (
            <List key={k}>
              {b.items.map((item, j) => (
                <li key={j}>{inline(item, `${k}-${j}`)}</li>
              ))}
            </List>
          );
        }
        const content = b.lines.flatMap((line, j) => (j ? [<br key={`br${j}`} />, ...inline(line, `${k}-${j}`)] : inline(line, `${k}-${j}`)));
        return b.kind === "h" ? (
          <p key={k} className="md__h">
            <strong>{content}</strong>
          </p>
        ) : (
          <p key={k}>{content}</p>
        );
      })}
    </div>
  );
}

/** The same text without Markdown marks, for reading aloud. */
export function plainText(text: string): string {
  return text
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(\*|_)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
}
