"use client";

// Writing in the main pane, like a mail program: reply (the original shown above, quoted on
// send), forward, a new message, or a reply Wnusio prepared (opened here to check, edit and
// send). The owner sends it herself. The server warns before the classic mistakes (a BLIK
// code, family data to a stranger, a new address) and asks for a second click.

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fuzzyFilter } from "../../lib/fuzzy";
import type { ComposeTemplate, ComposeWarning } from "../../lib/mail";
import type { Channel, Draft, OutboxItem } from "../../lib/types";
import { api, ApiError } from "../../ui/api";
import { longWhen } from "../../ui/format";
import { Icon, MEDIUM_LABEL } from "../../ui/icons";

export type ComposeStart =
  | { mode: "reply" | "forward"; messageId: string }
  | { mode: "new" }
  | { mode: "draft"; draft: Draft };

type Contact = { name: string; relation: string | null; address: string; channel: Channel; family: boolean };

/** The channel of a finished address; undefined while a name is still being typed ("Aga"). */
function channelOf(address: string): Channel | undefined {
  if (address.includes("@")) return "email";
  if (/^[+\d][\d\s().-]{5,}$/.test(address.trim())) return "sms";
  return undefined;
}

function keyOf(start: ComposeStart) {
  return start.mode === "new" ? "new" : start.mode === "draft" ? `draft:${start.draft.id}` : `${start.mode}:${start.messageId}`;
}

export function Composer({
  start,
  onClose,
  onSent,
  onDraftClosed,
  onCorrect,
}: {
  start: ComposeStart;
  onClose: () => void;
  onSent: (item: OutboxItem) => void;
  /** A Wnusio draft was sent or discarded from here (the chat note follows). */
  onDraftClosed?: (draft: Draft) => void;
  /** "Popraw z Wnusiem": continue in the chat about this draft. */
  onCorrect?: (draft: Draft) => void;
}) {
  const [template, setTemplate] = useState<ComposeTemplate | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [withQuote, setWithQuote] = useState(true);
  const [showOriginal, setShowOriginal] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<ComposeWarning[] | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // "E-mail i SMS": the same message to both of the person's addresses.
  const [both, setBoth] = useState(false);
  // Addresses already sent in this attempt, so confirming a warning never sends twice.
  const sentTo = useRef<Set<string>>(new Set());
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const toRef = useRef<HTMLInputElement>(null);

  const draft = start.mode === "draft" ? start.draft : null;
  const replyToId = start.mode === "reply" ? start.messageId : draft?.replyToMessageId;
  const forwardId = start.mode === "forward" ? start.messageId : undefined;
  const isReply = Boolean(replyToId);

  const startKey = keyOf(start);
  useEffect(() => {
    let cancelled = false;
    setTemplate(null);
    setWarnings(null);
    setProblem(null);
    setDone(null);
    setWithQuote(true);
    setShowOriginal(true);
    api<{ contacts: Contact[] }>("/api/babcia/contacts")
      .then((d) => !cancelled && setContacts(d.contacts))
      .catch(() => {});

    const focusBody = () =>
      requestAnimationFrame(() => {
        const el = bodyRef.current;
        el?.focus();
        el?.setSelectionRange(el.value.length, el.value.length);
      });

    if (draft) {
      setTo(draft.to);
      setSubject(draft.subject ?? "");
      setBody(draft.body);
      focusBody();
    } else if (start.mode === "new") {
      setTo("");
      setSubject("");
      setBody("");
      requestAnimationFrame(() => toRef.current?.focus());
    }

    const messageId = replyToId ?? forwardId;
    if (messageId) {
      api<ComposeTemplate>(`/api/babcia/messages/${messageId}/template?mode=${forwardId ? "forward" : "reply"}`)
        .then((t) => {
          if (cancelled) return;
          setTemplate(t);
          if (!draft) {
            setTo(t.to);
            setSubject(t.subject ?? "");
            setBody(t.body);
            if (t.to) {
              requestAnimationFrame(() => {
                const el = bodyRef.current;
                el?.focus();
                el?.setSelectionRange(0, 0);
              });
            } else requestAnimationFrame(() => toRef.current?.focus());
          } else if (!draft.subject) setSubject(t.subject ?? "");
        })
        .catch((e) => !cancelled && setProblem(e instanceof ApiError ? e.message : "Nie udało się otworzyć wiadomości."));
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startKey]);

  // auto-grow
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, 180)}px`;
  }, [body]);

  // Typing a name must not switch the form to SMS (and hide the subject): only a real address decides.
  const channel = (to && channelOf(to)) || template?.channel || "email";
  const withEmail = channel === "email" || both;
  const norm = (a: string) => a.replace(/\s/g, "").toLowerCase();
  const contact = contacts.find((c) => norm(c.address) === norm(to));
  // The same person's other address (a family contact with phone and e-mail).
  const person = draft?.toName ?? template?.toName ?? contact?.name;
  const sameName = person ? contacts.filter((c) => c.name === person) : [];
  const channelChoices =
    sameName.length > 1 && !forwardId ? [...sameName].sort((a, b) => (a.channel === b.channel ? 0 : a.channel === "email" ? -1 : 1)) : [];
  // Another person picked: back to one channel.
  useEffect(() => setBoth(false), [person]);
  const toLocked = (isReply || Boolean(draft)) && channelChoices.length === 0;

  const title = draft
    ? isReply
      ? "Odpowiedź przygotowana przez Wnusia"
      : "Wiadomość przygotowana przez Wnusia"
    : start.mode === "reply"
      ? "Odpowiedź"
      : start.mode === "forward"
        ? "Przekaż dalej"
        : "Nowa wiadomość";

  async function send(confirm = false) {
    if (!to.trim() || !body.trim()) {
      setProblem(!to.trim() ? "Wpisz, do kogo wysłać." : "Wiadomość jest pusta.");
      return;
    }
    setBusy(true);
    setProblem(null);
    if (!confirm) sentTo.current = new Set();
    // One address, or both of the person's (e-mail first, then SMS).
    const targets = both && channelChoices.length > 1 ? channelChoices.map((c) => c.address) : [to.trim()];
    try {
      for (const [i, address] of targets.entries()) {
        if (sentTo.current.has(address)) continue;
        const isEmail = channelOf(address) === "email";
        const res = await api<{ item: OutboxItem }>("/api/babcia/compose", {
          to: address,
          subject: isEmail ? subject.trim() || undefined : undefined,
          body,
          replyToMessageId: replyToId,
          forwardOfMessageId: forwardId,
          includeQuote: isReply && isEmail && withQuote,
          // A Wnusio draft is one message: the first send closes it.
          draftId: i === 0 ? draft?.id : undefined,
          confirm,
        });
        sentTo.current.add(address);
        onSent(res.item);
      }
      setWarnings(null);
      const name = contact?.name ?? person ?? to.trim();
      setDone(targets.length > 1 ? `${name} (e-mail i SMS)` : name);
      if (draft) onDraftClosed?.({ ...draft, status: "sent" });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.data?.warnings?.length) setWarnings(e.data.warnings as ComposeWarning[]);
      else setProblem(e instanceof ApiError ? e.message : "Nie udało się wysłać. Spróbuj jeszcze raz.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (draft) {
      // Closing Wnusio's draft without sending discards it.
      await api(`/api/drafts/${draft.id}/discard`, {}).catch(() => {});
      onDraftClosed?.({ ...draft, status: "discarded" });
    }
    onClose();
  }

  if (done) {
    return (
      <section className="hc-read" aria-label={title}>
        <div className="compose__done fade" role="status">
          <Icon name="check" size={32} />
          <p className="hc-title">Wysłano do {done}</p>
          <button className="btn btn--primary" onClick={onClose}>
            Wróć do wiadomości
          </button>
        </div>
      </section>
    );
  }

  const original = template?.original;

  return (
    <section className="hc-read" aria-label={title}>
      <button className="hc-back" onClick={() => void cancel()}>
        <Icon name="back" size={28} /> Wiadomości
      </button>
      <form
        className="compose fade"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <div className="compose__head">
          <h2 className="hc-title">{title}</h2>
          <button type="button" className="btn btn--text" onClick={() => void cancel()}>
            <Icon name="close" /> {draft ? "Odrzuć" : "Anuluj"}
          </button>
        </div>

        {draft && (
          <p className="compose__wnusio">
            <img src="/wnusio.png" alt="" width={36} height={36} />
            Wnusio przygotował tę wiadomość. Przeczytaj ją, popraw, jeśli chcesz, i kliknij Wyślij.
          </p>
        )}

        {original && (
          <div className="compose__original">
            <button
              type="button"
              className="compose__original-head"
              aria-expanded={showOriginal}
              onClick={() => setShowOriginal((s) => !s)}
            >
              <span>
                {forwardId ? "Przekazujesz" : "Odpowiadasz na"}: <strong>{original.fromName || original.fromAddress}</strong>
                <span className="compose__original-meta">
                  {" "}
                  · {MEDIUM_LABEL[original.channel]} · {longWhen(original.receivedAt)}
                </span>
              </span>
              <Icon name="chevron" size={22} />
            </button>
            {showOriginal && (
              <div className="compose__original-body">
                {original.subject && <p className="compose__original-subject">{original.subject}</p>}
                <p>{original.body}</p>
              </div>
            )}
          </div>
        )}

        <RecipientField
          inputRef={toRef}
          value={to}
          onChange={setTo}
          onPicked={() => requestAnimationFrame(() => bodyRef.current?.focus())}
          contacts={contacts}
          locked={toLocked}
        />
        {to && channelOf(to) && (
          <p className="compose__who">
            <Icon name={channel} size={26} />
            <span className="compose__who-name">{contact ? contact.name : "Spoza kontaktów"}</span>
            <span className="compose__who-meta">{[contact?.relation, both ? "E-mail i SMS" : MEDIUM_LABEL[channel]].filter(Boolean).join(" · ")}</span>
          </p>
        )}

        {channelChoices.length > 1 && (
          <div className="chat-card__media" role="radiogroup" aria-label="Wyślij przez">
            {channelChoices.map((c) => (
              <button
                type="button"
                key={c.address}
                role="radio"
                aria-checked={!both && norm(to) === norm(c.address)}
                className="pill"
                onClick={() => {
                  setBoth(false);
                  setTo(c.address);
                }}
              >
                <span className="pill__check">
                  <Icon name="check" size={22} />
                </span>
                {MEDIUM_LABEL[c.channel]}
              </button>
            ))}
            <button
              type="button"
              role="radio"
              aria-checked={both}
              className="pill"
              onClick={() => {
                setBoth(true);
                setTo(channelChoices[0].address);
              }}
            >
              <span className="pill__check">
                <Icon name="check" size={22} />
              </span>
              E-mail i SMS
            </button>
          </div>
        )}

        {withEmail ? (
          <label className="compose__field">
            <span className="compose__label">Temat</span>
            <input className="compose__input" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </label>
        ) : (
          <p className="compose__note">SMS nie ma tematu. Żeby dodać temat, wybierz wyżej E-mail.</p>
        )}

        <label className="compose__field compose__field--body">
          <span className="compose__label">Treść</span>
          <textarea
            ref={bodyRef}
            className="compose__body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Napisz wiadomość…"
          />
        </label>

        {isReply && withEmail && (
          <label className="compose__quote">
            <input type="checkbox" checked={withQuote} onChange={(e) => setWithQuote(e.target.checked)} />
            Dołącz treść wiadomości, na którą odpowiadasz
          </label>
        )}

        {warnings && (
          <div className="compose__warn" role="alertdialog" aria-label="Sprawdź, zanim wyślesz">
            <p className="compose__warn-title">
              <Icon name="eye" /> Sprawdź, zanim wyślesz
            </p>
            <ul>
              {warnings.map((w) => (
                <li key={w.code}>{w.message}</li>
              ))}
            </ul>
            <div className="compose__actions">
              <button type="button" className="btn btn--primary" onClick={() => setWarnings(null)} disabled={busy}>
                Nie wysyłaj, poprawię
              </button>
              <button type="button" className="btn btn--second" onClick={() => void send(true)} disabled={busy}>
                Wyślij mimo to
              </button>
            </div>
          </div>
        )}

        {problem && (
          <p className="chat__problem" role="alert">
            {problem}
          </p>
        )}

        {!warnings && (
          <div className="compose__actions">
            <button type="submit" className="btn btn--primary" disabled={busy}>
              <Icon name="sent" /> {busy ? "Wysyłam…" : both ? "Wyślij e-mail i SMS" : channel === "sms" ? "Wyślij SMS" : "Wyślij e-mail"}
            </button>
            {draft && onCorrect && (
              <button type="button" className="btn btn--second" onClick={() => onCorrect(draft)} disabled={busy}>
                Popraw z Wnusiem
              </button>
            )}
            <button type="button" className="btn btn--text" onClick={() => void cancel()} disabled={busy}>
              {draft ? "Odrzuć" : "Anuluj"}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}

/** One person of the address book, with every address they can be reached at. */
type Person = { name: string; relation: string | null; family: boolean; contacts: Contact[] };

function people(contacts: Contact[]): Person[] {
  const byKey = new Map<string, Person>();
  for (const c of contacts) {
    const key = `${c.name}|${c.relation ?? ""}`;
    const p = byKey.get(key) ?? { name: c.name, relation: c.relation, family: c.family, contacts: [] };
    p.contacts.push(c);
    byKey.set(key, p);
  }
  // Family first; e-mail before SMS for a new message (the switch under the field changes it).
  return [...byKey.values()]
    .map((p) => ({ ...p, contacts: [...p.contacts].sort((a, b) => (a.channel === b.channel ? 0 : a.channel === "email" ? -1 : 1)) }))
    .sort((a, b) => Number(b.family) - Number(a.family));
}

const isAddress = (v: string) => v.includes("@") || /^[+\d][\d\s().-]{5,}$/.test(v.trim());

/**
 * "Do": type a name, a relation ("wnuczka"), an e-mail or a number, and the matching people
 * appear below, one row per person, big enough to tap. Matching forgives Polish cases and
 * typos (lib/fuzzy.ts). The value is always an address: picking a person fills in theirs, and
 * a typed name that fits exactly one person becomes that person when the field is left.
 */
function RecipientField({
  inputRef,
  value,
  onChange,
  onPicked,
  contacts,
  locked,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (v: string) => void;
  onPicked: () => void;
  contacts: Contact[];
  locked: boolean;
}) {
  const id = useId();
  const listId = `${id}-people`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const norm = (a: string) => a.replace(/\s/g, "").toLowerCase();
  const exact = contacts.some((c) => norm(c.address) === norm(value));
  const all = useMemo(() => people(contacts), [contacts]);
  const matches = useMemo(() => {
    if (!value.trim()) return all.filter((p) => p.family).slice(0, 3);
    return fuzzyFilter(all, value, (p) => `${p.name} ${p.relation ?? ""} ${p.contacts.map((c) => c.address).join(" ")}`).slice(0, 4);
  }, [all, value]);
  const show = open && !locked && !exact && matches.length > 0;

  useEffect(() => setActive(0), [value]);

  function pick(p: Person) {
    onChange(p.contacts[0].address);
    setOpen(false);
    onPicked();
  }

  function resolveTyped() {
    setOpen(false);
    if (locked || exact || !value.trim() || isAddress(value)) return;
    if (matches.length === 1) onChange(matches[0].contacts[0].address);
  }

  return (
    <div className="compose__field">
      <label className="compose__label" htmlFor={`${id}-to`}>
        Do
      </label>
      <div className="recipient">
        <input
          id={`${id}-to`}
          ref={inputRef}
          className="compose__input"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={resolveTyped}
          onKeyDown={(e) => {
            if (!show) {
              if (e.key === "ArrowDown") setOpen(true);
              return;
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => (i + 1) % matches.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => (i - 1 + matches.length) % matches.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(matches[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          placeholder="Wpisz imię, e-mail albo numer"
          readOnly={locked}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={show}
          aria-controls={listId}
          aria-activedescendant={show ? `${listId}-${active}` : undefined}
        />
        {show && (
          <ul className="recipient__list" id={listId} role="listbox" aria-label="Osoby">
            {matches.map((p, i) => (
              <li
                key={`${p.name}|${p.relation ?? ""}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className="recipient__option"
                // mousedown, so the field does not lose focus and close the list first
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(p);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <span className="recipient__name">{p.name}</span>
                <span className="recipient__meta">
                  {[p.relation, p.contacts.length > 1 ? p.contacts.map((c) => MEDIUM_LABEL[c.channel]).join(" i ") : p.contacts[0].address]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
