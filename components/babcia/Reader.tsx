"use client";

import { useEffect } from "react";
import { longWhen } from "../../ui/format";
import { Icon, MEDIUM_LABEL } from "../../ui/icons";
import { useSpeaker } from "../../ui/voice";
import type { InboxMessage } from "./BabciaApp";

export function Reader({
  message,
  onReply,
  onBack,
}: {
  message: InboxMessage | null;
  onReply: (m: InboxMessage) => void;
  onBack: () => void;
}) {
  const speech = useSpeaker();
  const id = message?.id;
  const { stop } = speech;
  useEffect(() => stop, [id, stop]);

  if (!message) {
    return (
      <section className="hc-read" aria-label="Czytanie">
        <p className="hc-read__empty">Wybierz wiadomość z listy.</p>
      </section>
    );
  }

  const name = message.fromName || message.fromAddress;
  const speaking = speech.speakingId === message.id;
  const loading = speech.loadingId === message.id;
  const spoken = `${name} pisze. ${message.subject ? message.subject + ". " : ""}${message.body}`;

  return (
    <section className="hc-read" aria-label="Czytanie">
      <button className="hc-back" onClick={onBack}>
        <Icon name="back" size={28} /> Wiadomości
      </button>
      <article key={message.id} className="hc-read__article fade">
        <h2 className="hc-title">{name}</h2>
        <p className="hc-read__meta">
          <Icon name={message.channel} size={22} />
          {MEDIUM_LABEL[message.channel]} · {longWhen(message.receivedAt)}
        </p>
        {!message.senderTrusted && (
          <p className="hc-read__addr">
            {message.fromAddress} · spoza kontaktów
          </p>
        )}
        {message.subject && <p className="hc-read__subject">{message.subject}</p>}
        <p className="hc-read__body">{message.body}</p>
        <div className="hc-read__actions">
          <button className="btn btn--primary" onClick={() => onReply(message)}>
            Odpisz
          </button>
          <button className="btn btn--second" onClick={() => void speech.speak(message.id, spoken)} aria-pressed={speaking || loading}>
            <Icon name={speaking || loading ? "stop" : "speaker"} />
            {loading ? "Przygotowuję głos…" : speaking ? "Zatrzymaj czytanie" : "Przeczytaj na głos"}
          </button>
        </div>
      </article>
    </section>
  );
}
