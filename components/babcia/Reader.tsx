"use client";

// Reading pane, like a mail program: full sender details, the owner's own address, star,
// mark unread, reply / forward by hand, suggestions for Wnusio generated from this message,
// and the owner's replies underneath (a simple thread).

import { useEffect, useState } from "react";
import type { OutboxItem } from "../../lib/types";
import { api } from "../../ui/api";
import { longWhen } from "../../ui/format";
import { Icon, MEDIUM_LABEL } from "../../ui/icons";
import { useSpeaker } from "../../ui/voice";
import type { InboxMessage } from "./BabciaApp";

export function Reader({
  message,
  ownerName,
  suggestions,
  onReply,
  onForward,
  onAsk,
  onStar,
  onUnread,
  onBack,
}: {
  message: InboxMessage | null;
  ownerName: string;
  suggestions: string[] | undefined;
  onReply: (m: InboxMessage) => void;
  onForward: (m: InboxMessage) => void;
  onAsk: (text: string, m: InboxMessage) => void;
  onStar: (m: InboxMessage) => void;
  onUnread: (m: InboxMessage) => void;
  onBack: () => void;
}) {
  const speech = useSpeaker();
  const id = message?.id;
  const { stop } = speech;
  useEffect(() => stop, [id, stop]);
  const [details, setDetails] = useState(false);
  useEffect(() => setDetails(false), [id]);

  if (!message) {
    return (
      <section className="hc-read" aria-label="Czytanie">
        <p className="hc-read__empty">Wybierz wiadomość z listy.</p>
      </section>
    );
  }

  const s = message.sender;
  const name = s.name;
  const speaking = speech.speakingId === message.id;
  const loading = speech.loadingId === message.id;
  const spoken = `${name} pisze. ${message.subject ? message.subject + ". " : ""}${message.body}`;
  const who = s.contact ? `${s.contact.relation} · w kontaktach` : s.kind === "institution" ? "instytucja · w kontaktach" : "spoza kontaktów";

  return (
    <section className="hc-read" aria-label="Czytanie">
      <button className="hc-back" onClick={onBack}>
        <Icon name="back" size={28} /> Wiadomości
      </button>
      <article key={message.id} className="hc-read__article fade">
        <div className="hc-read__top">
          <h2 className="hc-title">{message.subject || name}</h2>
          <button
            className={`hc-star${message.starred ? " hc-star--on" : ""}`}
            aria-pressed={message.starred}
            aria-label={message.starred ? "Usuń z ważnych" : "Oznacz jako ważne"}
            onClick={() => onStar(message)}
          >
            <Icon name="star" size={30} />
          </button>
        </div>

        <dl className="mailhead">
          <div className="mailhead__row">
            <dt>Od</dt>
            <dd>
              <strong>{name}</strong> <span className="mailhead__addr">&lt;{s.address}&gt;</span>
              <span className="mailhead__who">{who}</span>
            </dd>
          </div>
          <div className="mailhead__row">
            <dt>Do</dt>
            <dd>
              {ownerName || "Ty"}
              {message.to && <span className="mailhead__addr"> &lt;{message.to}&gt;</span>}
            </dd>
          </div>
          <div className="mailhead__row">
            <dt>Kiedy</dt>
            <dd>
              <Icon name={message.channel} size={22} /> {MEDIUM_LABEL[message.channel]} · {longWhen(message.receivedAt)}
            </dd>
          </div>
          {details && s.contact && (
            <div className="mailhead__row">
              <dt>Kontakt</dt>
              <dd>
                {s.contact.phone && (
                  <span className="mailhead__line">
                    <Icon name="phone" size={20} /> {s.contact.phone}
                  </span>
                )}
                {s.contact.email && (
                  <span className="mailhead__line">
                    <Icon name="email" size={20} /> {s.contact.email}
                  </span>
                )}
              </dd>
            </div>
          )}
          {details && (
            <div className="mailhead__row">
              <dt>Historia</dt>
              <dd>
                {s.firstContact
                  ? "Pierwsza wiadomość od tego nadawcy."
                  : `Masz ${s.messageCount} ${s.messageCount === 1 ? "wiadomość" : s.messageCount < 5 ? "wiadomości" : "wiadomości"} od tego nadawcy.`}
                {message.repliedAt && ` Odpowiedź wysłana: ${longWhen(message.repliedAt)}.`}
              </dd>
            </div>
          )}
        </dl>
        <button className="btn btn--text mailhead__more" onClick={() => setDetails((d) => !d)} aria-expanded={details}>
          {details ? "Mniej szczegółów" : "Więcej o nadawcy"}
        </button>

        {s.firstContact && <p className="hc-read__first">Ta osoba pisze do Ciebie pierwszy raz.</p>}

        <p className="hc-read__body">{message.body}</p>

        <div className="hc-read__actions">
          <button className="btn btn--primary" onClick={() => onReply(message)}>
            <Icon name="reply" /> Odpisz
          </button>
          <button className="btn btn--second" onClick={() => onForward(message)}>
            <Icon name="forward" /> Przekaż dalej
          </button>
          <button className="btn btn--second" onClick={() => void speech.speak(message.id, spoken)} aria-pressed={speaking || loading}>
            <Icon name={speaking || loading ? "stop" : "speaker"} />
            {loading ? "Przygotowuję głos…" : speaking ? "Zatrzymaj czytanie" : "Przeczytaj na głos"}
          </button>
          <button className="btn btn--text" onClick={() => onUnread(message)}>
            Oznacz jako nieprzeczytaną
          </button>
        </div>

        <div className="hc-suggest" aria-live="polite">
          <p className="hc-suggest__label">
            <img src="/wnusio.png" alt="" width={32} height={32} /> Wnusio może pomóc:
          </p>
          <div className="hc-suggest__chips">
            {suggestions === undefined && <span className="hc-suggest__loading">Myślę…</span>}
            {suggestions?.map((sug) => (
              <button key={sug} className="pill" onClick={() => onAsk(sug, message)}>
                „{sug}”
              </button>
            ))}
          </div>
        </div>

        {message.replies.length > 0 && <Thread replies={message.replies} />}
      </article>
    </section>
  );
}

function Thread({ replies }: { replies: InboxMessage["replies"] }) {
  return (
    <section className="thread" aria-label="Twoje odpowiedzi">
      <h3 className="thread__title">
        <Icon name="reply" /> Twoje odpowiedzi
      </h3>
      {replies.map((r) => (
        <div key={r.id} className="thread__item">
          <p className="thread__meta">
            Do {r.to} · {MEDIUM_LABEL[r.channel]} · {longWhen(r.at)}
            {r.via === "chat" ? " · z Wnusiem" : r.via === "chat-confirmed" ? " · wysłał Wnusio po Twoim potwierdzeniu" : ""}
          </p>
          <p className="thread__body">{r.body.replace(/\n\nW dniu [\s\S]*$/, "")}</p>
        </div>
      ))}
    </section>
  );
}

/** A message from the Sent folder. */
export function SentReader({ item, onBack, onOpenOriginal }: { item: OutboxItem | null; onBack: () => void; onOpenOriginal: (id: string) => void }) {
  if (!item) {
    return (
      <section className="hc-read" aria-label="Wysłane">
        <p className="hc-read__empty">Wybierz wysłaną wiadomość z listy.</p>
      </section>
    );
  }
  return (
    <section className="hc-read" aria-label="Wysłane">
      <button className="hc-back" onClick={onBack}>
        <Icon name="back" size={28} /> Wiadomości
      </button>
      <article key={item.id} className="hc-read__article fade">
        <h2 className="hc-title">{item.subject || `Do ${item.toName ?? item.to}`}</h2>
        <dl className="mailhead">
          <div className="mailhead__row">
            <dt>Do</dt>
            <dd>
              <strong>{item.toName ?? item.to}</strong> {item.toName && <span className="mailhead__addr">&lt;{item.to}&gt;</span>}
            </dd>
          </div>
          <div className="mailhead__row">
            <dt>Kiedy</dt>
            <dd>
              <Icon name={item.channel} size={22} /> {MEDIUM_LABEL[item.channel]} · {longWhen(item.at)}
              {item.via === "chat" ? " · przygotował Wnusio" : item.via === "chat-confirmed" ? " · wysłał Wnusio po Twoim potwierdzeniu" : ""}
            </dd>
          </div>
        </dl>
        <p className="hc-read__body">{item.body}</p>
        {(item.replyToMessageId || item.forwardOfMessageId) && (
          <div className="hc-read__actions">
            <button className="btn btn--second" onClick={() => onOpenOriginal((item.replyToMessageId ?? item.forwardOfMessageId)!)}>
              {item.replyToMessageId ? "Pokaż wiadomość, na którą odpowiadasz" : "Pokaż przekazaną wiadomość"}
            </button>
          </div>
        )}
      </article>
    </section>
  );
}
