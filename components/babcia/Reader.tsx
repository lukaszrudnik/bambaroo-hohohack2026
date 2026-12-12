"use client";

import { useEffect, useState } from "react";
import { longWhen } from "../../ui/format";
import { Icon, MEDIUM_LABEL } from "../../ui/icons";
import type { InboxMessage } from "./BabciaApp";

function useSpeech() {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    const ok = "speechSynthesis" in window;
    setSupported(ok);
    return () => {
      if (ok) window.speechSynthesis.cancel();
    };
  }, []);
  function speak(id: string, text: string) {
    if (!supported) return;
    window.speechSynthesis.cancel();
    if (speakingId === id) {
      setSpeakingId(null);
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "pl-PL";
    u.rate = 0.92;
    const voice = window.speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith("pl"));
    if (voice) u.voice = voice;
    u.onend = () => setSpeakingId(null);
    u.onerror = () => setSpeakingId(null);
    setSpeakingId(id);
    window.speechSynthesis.speak(u);
  }
  return { supported, speakingId, speak };
}

export function Reader({
  message,
  onReply,
  onBack,
}: {
  message: InboxMessage | null;
  onReply: (m: InboxMessage) => void;
  onBack: () => void;
}) {
  const speech = useSpeech();

  if (!message) {
    return (
      <section className="hc-read" aria-label="Czytanie">
        <p className="hc-read__empty">Wybierz wiadomość z listy.</p>
      </section>
    );
  }

  const name = message.fromName || message.fromAddress;
  const speaking = speech.speakingId === message.id;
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
          {speech.supported && (
            <button className="btn btn--second" onClick={() => speech.speak(message.id, spoken)} aria-pressed={speaking}>
              <Icon name={speaking ? "stop" : "speaker"} />
              {speaking ? "Zatrzymaj czytanie" : "Przeczytaj na głos"}
            </button>
          )}
        </div>
      </article>
    </section>
  );
}
