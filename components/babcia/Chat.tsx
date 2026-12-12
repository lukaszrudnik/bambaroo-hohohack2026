"use client";

// Chat with Wnusio: search cards, draft cards (send / switch medium / correct / discard),
// typing and dictation. Wnusio never sends anything itself: only the "Wyślij" button does.

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import type { ChatResponse, ExpandedCard } from "../../lib/chat/chat";
import type { Channel, Draft } from "../../lib/types";
import { api, ApiError } from "../../ui/api";
import { longWhen } from "../../ui/format";
import { Icon, MEDIUM_LABEL } from "../../ui/icons";
import { startRecording, transcribe, useSpeaker, useVoiceStatus, type Recorder } from "../../ui/voice";
import type { InboxMessage } from "./BabciaApp";

type Turn = { key: string; role: "grandma" | "assistant"; text: string; cards: ExpandedCard[] };

export type ChatHandle = { startReply: (m: InboxMessage) => void };

const EXAMPLES = ["Znajdź rachunek za prąd", "Odpisz Agatce"];

let keySeq = 0;
const nextKey = () => `t${++keySeq}`;

/* ------------------------------------------------------------------ dictation */

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

function getRecognitionCtor(): (new () => Recognition) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/* ------------------------------------------------------------------ chat */

export function Chat({
  ref,
  ready,
  onOpenMessage,
}: {
  ref: Ref<ChatHandle>;
  ready: boolean;
  onOpenMessage: (id: string) => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string; name: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);

  // dictation
  const voice = useVoiceStatus();
  const speaker = useSpeaker();
  const [browserDictation, setBrowserDictation] = useState(false);
  const [phase, setPhase] = useState<"idle" | "listening" | "transcribing">("idle");
  const listening = phase === "listening";
  const rec = useRef<Recognition | null>(null);
  const recorder = useRef<Recorder | null>(null);
  const bars = useRef<HTMLSpanElement>(null);
  const baseText = useRef("");
  useEffect(() => setBrowserDictation(getRecognitionCtor() !== null), []);
  // Local Whisper on our server when it is reachable, otherwise the browser's recognition.
  const serverStt = voice !== null && voice.stt !== "error";
  const canDictate = serverStt || browserDictation;

  useEffect(() => {
    if (!ready) return;
    api<{ turns: { role: "grandma" | "assistant"; text: string; cards: ExpandedCard[] }[] }>("/api/babcia/chat")
      .then((d) => setTurns(d.turns.map((t) => ({ ...t, key: nextKey() }))))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [ready]);

  useLayoutEffect(() => {
    const el = thread.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [turns, pending]);

  useImperativeHandle(ref, () => ({
    startReply(m: InboxMessage) {
      const name = m.fromName || m.fromAddress;
      setReplyTo({ id: m.id, name });
      setText(`Odpisz ${name}: `);
      requestAnimationFrame(() => {
        const el = input.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    },
  }));

  const send = useCallback(
    async (raw: string) => {
      const message = raw.trim();
      if (!message || pending) return;
      rec.current?.stop();
      recorder.current?.cancel();
      recorder.current = null;
      setPhase("idle");
      setProblem(null);
      setText("");
      setTurns((t) => [...t, { key: nextKey(), role: "grandma", text: message, cards: [] }]);
      setPending(true);
      try {
        const res = await api<ChatResponse>("/api/babcia/chat", { message, replyToMessageId: replyTo?.id });
        setTurns((t) => [...t, { key: nextKey(), role: "assistant", text: res.reply, cards: res.cards }]);
      } catch (e) {
        setProblem(e instanceof ApiError ? e.message : "Nie udało się połączyć z Wnusiem. Spróbuj jeszcze raz.");
      } finally {
        setPending(false);
        setReplyTo(null);
      }
    },
    [pending, replyTo],
  );

  function replaceDraft(oldId: string, draft: Draft, channels?: Channel[]) {
    setTurns((ts) =>
      ts.map((t) => ({
        ...t,
        cards: t.cards.map((c) =>
          c.kind === "draft" && c.draft.id === oldId ? { kind: "draft", draft, channels: channels ?? c.channels } : c,
        ),
      })),
    );
  }

  function correct(d: Draft) {
    setText("Popraw: ");
    setReplyTo(d.replyToMessageId ? { id: d.replyToMessageId, name: d.toName } : null);
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  function focusEnd() {
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  async function finishRecording() {
    const r = recorder.current;
    if (!r) return;
    recorder.current = null;
    setPhase("transcribing");
    try {
      const samples = await r.stop();
      if (samples.length < 16_000 * 0.4) {
        setProblem("Nic nie usłyszałem. Naciśnij „Mów” i powiedz jeszcze raz.");
        return;
      }
      const heard = await transcribe(samples);
      if (!heard) {
        setProblem("Nic nie usłyszałem. Naciśnij „Mów” i powiedz jeszcze raz.");
        return;
      }
      setText((t) => (t.trim() ? t.replace(/\s*$/, " ") : "") + heard);
      focusEnd();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Nie udało się rozpoznać mowy. Spróbuj jeszcze raz.");
    } finally {
      setPhase("idle");
    }
  }

  async function toggleDictation() {
    if (phase === "transcribing") return;
    if (phase === "listening") {
      if (recorder.current) await finishRecording();
      else rec.current?.stop();
      return;
    }
    setProblem(null);
    speaker.stop();
    if (serverStt && typeof navigator.mediaDevices?.getUserMedia === "function") {
      try {
        recorder.current = await startRecording(
          (level) => bars.current?.style.setProperty("--level", level.toFixed(2)),
          () => void finishRecording(),
        );
        setPhase("listening");
      } catch {
        setProblem("Przeglądarka nie pozwoliła użyć mikrofonu.");
      }
      return;
    }
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "pl-PL";
    r.interimResults = true;
    r.continuous = true;
    baseText.current = text ? text.replace(/\s*$/, " ") : "";
    r.onresult = (e) => {
      let heard = "";
      for (let i = 0; i < e.results.length; i++) heard += e.results[i][0].transcript;
      setText(baseText.current + heard.trimStart());
    };
    r.onend = () => {
      setPhase("idle");
      rec.current = null;
      input.current?.focus();
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed") setProblem("Przeglądarka nie pozwoliła użyć mikrofonu.");
    };
    rec.current = r;
    setPhase("listening");
    r.start();
  }

  useEffect(() => () => recorder.current?.cancel(), []);

  // auto-grow textarea
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    if (el.scrollHeight > 0) el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text]);

  const empty = loaded && turns.length === 0 && !pending;

  return (
    <div className="chat">
      <h2 className="hc-title chat__title">
        <img src="/wnusio.png" alt="" width={52} height={52} decoding="async" />
        Wnusio
      </h2>

      <div className="chat__thread" ref={thread} aria-live="polite">
        {empty && (
          <div className="chat__empty fade">
            <p>Powiedz albo napisz, co mam zrobić.</p>
            <div className="chat__examples">
              {EXAMPLES.map((ex) => (
                <button key={ex} className="pill" onClick={() => void send(ex)}>
                  „{ex}”
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t) =>
          t.role === "grandma" ? (
            <div key={t.key} className="chat__me rise">
              <p>{t.text}</p>
            </div>
          ) : (
            <div key={t.key} className="chat__wnusio rise">
              <p>{t.text}</p>
              {t.text && (
                <button
                  className="chat__speak"
                  onClick={() => void speaker.speak(t.key, t.text)}
                  aria-pressed={speaker.speakingId === t.key || speaker.loadingId === t.key}
                >
                  <Icon name={speaker.speakingId === t.key || speaker.loadingId === t.key ? "stop" : "speaker"} size={22} />
                  {speaker.loadingId === t.key ? "Przygotowuję…" : speaker.speakingId === t.key ? "Zatrzymaj" : "Przeczytaj"}
                </button>
              )}
              {t.cards.map((c) =>
                c.kind === "message" ? (
                  <MessageCard key={`m${c.message.id}`} card={c} onOpen={onOpenMessage} />
                ) : (
                  <DraftCard key={`d${c.draft.id}`} card={c} onReplace={replaceDraft} onCorrect={correct} />
                ),
              )}
            </div>
          ),
        )}

        {pending && (
          <div className="chat__wnusio chat__pending fade" aria-label="Wnusio pisze">
            <span className="typing" aria-hidden>
              <i />
              <i />
              <i />
            </span>
          </div>
        )}
        {problem && (
          <p className="chat__problem" role="alert">
            {problem}
          </p>
        )}
      </div>

      <form
        className="chat__composer"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        {phase === "transcribing" && (
          <p className="chat__listening" role="status">
            <span className="typing" aria-hidden>
              <i />
              <i />
              <i />
            </span>
            Rozpoznaję…
          </p>
        )}
        {listening && (
          <p className="chat__listening" role="status">
            <span className={`chat__bars${recorder.current ? " chat__bars--live" : ""}`} ref={bars} aria-hidden>
              <i />
              <i />
              <i />
              <i />
            </span>
            Słucham…
          </p>
        )}
        <div className="chat__field">
          <label htmlFor="chat-input" className="sr-only">
            Napisz do Wnusia
          </label>
          <textarea
            id="chat-input"
            ref={input}
            rows={1}
            value={text}
            placeholder="Napisz…"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(text);
              }
              if (e.key === "Escape" && replyTo) {
                setReplyTo(null);
                setText("");
              }
            }}
          />
          <button type="submit" className="chat__send" aria-label="Wyślij do Wnusia" disabled={!text.trim() || pending}>
            <Icon name="up" size={26} />
          </button>
        </div>
        {canDictate && (
          <button
            type="button"
            className={`btn btn--wide ${listening ? "chat__mic--on" : "btn--second"}`}
            onClick={() => void toggleDictation()}
            disabled={phase === "transcribing"}
            aria-pressed={listening}
          >
            <Icon name={listening ? "stop" : "mic"} size={26} />
            {listening ? "Zakończ" : "Mów"}
          </button>
        )}
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ cards */

function MessageCard({ card, onOpen }: { card: Extract<ExpandedCard, { kind: "message" }>; onOpen: (id: string) => void }) {
  const m = card.message;
  return (
    <div className="chat-card" role="group" aria-label={`Wiadomość od ${m.fromName || m.fromAddress}`}>
      <p className="chat-card__head">
        <Icon name={m.channel} />
        <strong>{m.fromName || m.fromAddress}</strong>
      </p>
      <p className="chat-card__text">{m.subject || m.body}</p>
      <p className="chat-card__meta">
        {MEDIUM_LABEL[m.channel]} · {longWhen(m.receivedAt)}
      </p>
      <button className="btn btn--second btn--wide" onClick={() => onOpen(m.id)}>
        Otwórz
      </button>
    </div>
  );
}

function DraftCard({
  card,
  onReplace,
  onCorrect,
}: {
  card: Extract<ExpandedCard, { kind: "draft" }>;
  onReplace: (oldId: string, draft: Draft, channels?: Channel[]) => void;
  onCorrect: (d: Draft) => void;
}) {
  const d = card.draft;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const options = card.channels.filter((c): c is "sms" | "email" => c === "sms" || c === "email");

  async function act(path: string, body: unknown, after: (res: { draft: Draft; channels?: Channel[] }) => void) {
    setBusy(true);
    setProblem(null);
    try {
      after(await api<{ draft: Draft; channels?: Channel[] }>(path, body));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Nie udało się.");
    } finally {
      setBusy(false);
    }
  }

  if (d.status === "sent") {
    return (
      <div className="chat-card chat-card--done fade">
        <p className="chat-card__done">
          <Icon name="check" /> Wysłano do {d.toName}
        </p>
        <p className="chat-card__meta">{d.body}</p>
      </div>
    );
  }
  if (d.status === "discarded" || d.status === "superseded") {
    return (
      <div className="chat-card chat-card--quiet">
        <p className="chat-card__meta">{d.status === "discarded" ? "Szkic odrzucony." : "Ta wersja została poprawiona."}</p>
      </div>
    );
  }

  const label = d.channel === "email" ? "Wyślij e-mail" : "Wyślij SMS";
  return (
    <div className="chat-card" role="group" aria-label={`Szkic do ${d.toName}`}>
      <p className="chat-card__to">
        <span className="chat-card__meta">Do</span> <strong>{d.toName}</strong>{" "}
        <span className="chat-card__meta">{d.to}</span>
      </p>
      {options.length > 1 && (
        <div className="chat-card__media" role="radiogroup" aria-label="Wyślij przez">
          {options.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={d.channel === c}
              className="pill"
              disabled={busy}
              onClick={() => {
                if (d.channel !== c) void act(`/api/drafts/${d.id}/channel`, { channel: c }, (r) => onReplace(d.id, r.draft, r.channels));
              }}
            >
              <span className="pill__check">
                <Icon name="check" size={22} />
              </span>
              {MEDIUM_LABEL[c]}
            </button>
          ))}
        </div>
      )}
      {d.subject && <p className="chat-card__subject">{d.subject}</p>}
      <p className="chat-card__text">{d.body}</p>
      <button className="btn btn--primary btn--wide" disabled={busy} onClick={() => void act(`/api/drafts/${d.id}/send`, {}, (r) => onReplace(d.id, r.draft))}>
        {label}
      </button>
      <div className="chat-card__row">
        <button className="btn btn--second" disabled={busy} onClick={() => onCorrect(d)}>
          Popraw
        </button>
        <button className="btn btn--text" disabled={busy} onClick={() => void act(`/api/drafts/${d.id}/discard`, {}, (r) => onReplace(d.id, r.draft))}>
          Odrzuć
        </button>
      </div>
      {problem && (
        <p className="chat__problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
