"use client";

// Writing in the main pane, like a mail program: reply (the original shown above, quoted on
// send), forward, a new message, or a reply Wnusio prepared (opened here to check, edit and
// send). The owner sends it herself. The server warns before the classic mistakes (a BLIK
// code, family data to a stranger, a new address) and asks for a second click.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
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

function channelOf(address: string): Channel {
  return address.includes("@") ? "email" : "sms";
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

  const channel = to ? channelOf(to) : (template?.channel ?? "email");
  const norm = (a: string) => a.replace(/\s/g, "").toLowerCase();
  const contact = contacts.find((c) => norm(c.address) === norm(to));
  // The same person's other address (a family contact with phone and e-mail).
  const person = draft?.toName ?? template?.toName;
  const sameName = person ? contacts.filter((c) => c.family && c.name === person) : [];
  const channelChoices = sameName.length > 1 && !forwardId ? sameName : [];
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
    try {
      const res = await api<{ item: OutboxItem }>("/api/babcia/compose", {
        to: to.trim(),
        subject: channel === "email" ? subject.trim() || undefined : undefined,
        body,
        replyToMessageId: replyToId,
        forwardOfMessageId: forwardId,
        includeQuote: isReply && channel === "email" && withQuote,
        draftId: draft?.id,
        confirm,
      });
      setWarnings(null);
      setDone(contact?.name ?? person ?? to.trim());
      if (draft) onDraftClosed?.({ ...draft, status: "sent" });
      onSent(res.item);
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

        <label className="compose__field">
          <span className="compose__label">Do</span>
          <input
            ref={toRef}
            className="compose__input"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            list="compose-contacts"
            placeholder="Imię z listy, e-mail albo numer telefonu"
            readOnly={toLocked}
            autoComplete="off"
          />
          <datalist id="compose-contacts">
            {contacts.map((c) => (
              <option key={c.address} value={c.address}>
                {c.name}
                {c.relation ? ` (${c.relation})` : ""}
              </option>
            ))}
          </datalist>
        </label>
        {to && (
          <p className="compose__who">
            <Icon name={channel} size={22} /> {contact ? `${contact.name}${contact.relation ? `, ${contact.relation}` : ""}` : "Spoza kontaktów"} ·{" "}
            {MEDIUM_LABEL[channel]}
          </p>
        )}

        {channelChoices.length > 1 && (
          <div className="chat-card__media" role="radiogroup" aria-label="Wyślij przez">
            {channelChoices.map((c) => (
              <button
                type="button"
                key={c.address}
                role="radio"
                aria-checked={norm(to) === norm(c.address)}
                className="pill"
                onClick={() => setTo(c.address)}
              >
                <span className="pill__check">
                  <Icon name="check" size={22} />
                </span>
                {MEDIUM_LABEL[c.channel]}
              </button>
            ))}
          </div>
        )}

        {channel === "email" && (
          <label className="compose__field">
            <span className="compose__label">Temat</span>
            <input className="compose__input" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </label>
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

        {isReply && channel === "email" && (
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
              <Icon name="sent" /> {busy ? "Wysyłam…" : channel === "sms" ? "Wyślij SMS" : "Wyślij e-mail"}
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
