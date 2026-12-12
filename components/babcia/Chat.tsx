"use client";

// Chat with Wnusio: search cards, typing and dictation. A draft Wnusio prepares does not stay
// in the chat: it opens in the main pane like an ordinary reply (onDraft), and the chat keeps
// a short note. Wnusio never sends anything itself: only the "Wyślij" button does.

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import type { ChatResponse, ExpandedCard } from "../../lib/chat/chat";
import type { Channel, Draft } from "../../lib/types";
import { api, ApiError } from "../../ui/api";
import { longWhen } from "../../ui/format";
import { Icon, MEDIUM_LABEL } from "../../ui/icons";
import { ChatMarkdown, plainText } from "../../ui/markdown";
import { startRecording, transcribe, useSpeaker, useVoiceStatus, type Recorder } from "../../ui/voice";
import type { InboxMessage } from "./BabciaApp";

type Turn = { key: string; role: "grandma" | "assistant"; text: string; cards: ExpandedCard[] };

export type ChatHandle = {
  startReply: (m: InboxMessage) => void;
  /** Send a request right away (a suggestion chip), optionally about a given message. */
  ask: (text: string, m?: InboxMessage) => void;
  /** "Popraw z Wnusiem" from the main pane. */
  correct: (d: Draft) => void;
  /** A draft was sent or discarded in the main pane: update the note. */
  draftChanged: (d: Draft) => void;
};

const DEFAULT_EXAMPLES = ["Znajdź rachunek za prąd", "Pokaż wiadomości od rodziny"];

let keySeq = 0;
// Unique even when the module reloads (dev hot reload restarts keySeq while turns stay on screen).
const keySalt = Math.random().toString(36).slice(2, 8);
const nextKey = () => `t${keySalt}-${++keySeq}`;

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
  context,
  suggestions,
  onDraft,
  onDraftUpdate,
  onAnswered,
}: {
  ref: Ref<ChatHandle>;
  ready: boolean;
  onOpenMessage: (id: string) => void;
  /** The message open in the reader: suggestions below are about it. */
  context?: InboxMessage | null;
  /** Suggestions generated from the open message (undefined while loading). */
  suggestions?: string[];
  /** Open a draft Wnusio prepared in the main pane. */
  onDraft: (d: Draft) => void;
  /** A draft changed in the chat (e.g. Wnusio sent it after a clear "tak, wyślij"). */
  onDraftUpdate?: (d: Draft) => void;
  /** Wnusio answered: it may have changed the inbox (a star, a sent message). */
  onAnswered?: () => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string; name: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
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
    ask(text: string, m?: InboxMessage) {
      void send(text, m ? { id: m.id, name: m.fromName || m.fromAddress } : null);
    },
    correct(d: Draft) {
      correct(d);
    },
    draftChanged(d: Draft) {
      replaceDraft(d.id, d);
    },
  }));

  const send = useCallback(
    async (raw: string, about?: { id: string; name: string } | null) => {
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
        const target = about === undefined ? replyTo : about;
        const res = await api<ChatResponse>("/api/babcia/chat", { message, replyToMessageId: target?.id, openMessageId: context?.id });
        onAnswered?.();
        const returned = res.cards.filter((c): c is Extract<ExpandedCard, { kind: "draft" }> => c.kind === "draft");
        const byId = new Map(returned.map((c) => [c.draft.id, c.draft]));
        const newPendingTo = new Set(returned.filter((c) => c.draft.status === "pending").map((c) => c.draft.to));
        setTurns((t) => [
          ...t.map((turn) => ({
            ...turn,
            cards: turn.cards.map((c) => {
              if (c.kind !== "draft") return c;
              // The same draft came back with a new status (e.g. sent after "tak, wyślij").
              const updated = byId.get(c.draft.id);
              if (updated) return { ...c, draft: updated };
              // An older pending draft to the same person was superseded by the new version.
              if (c.draft.status === "pending" && newPendingTo.has(c.draft.to)) return { ...c, draft: { ...c.draft, status: "superseded" as const } };
              return c;
            }),
          })),
          // Cards already shown earlier are not repeated in the new turn.
          {
            key: nextKey(),
            role: "assistant",
            text: res.reply,
            cards: res.cards.filter((c) => c.kind !== "draft" || !t.some((turn) => turn.cards.some((x) => x.kind === "draft" && x.draft.id === c.draft.id))),
          },
        ]);
        for (const d of byId.values()) onDraftUpdate?.(d);
        // A new draft opens in the main pane, like an ordinary reply.
        const latest = returned.filter((c) => c.draft.status === "pending").at(-1);
        if (latest) onDraft(latest.draft);
      } catch (e) {
        setProblem(e instanceof ApiError ? e.message : "Nie udało się połączyć z Wnusiem. Spróbuj jeszcze raz.");
      } finally {
        setPending(false);
        setReplyTo(null);
      }
    },
    [pending, replyTo, onDraft, onDraftUpdate],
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

  async function clearChat() {
    setConfirmClear(false);
    speaker.stop();
    try {
      await api("/api/babcia/chat/clear", {});
      setTurns([]);
      setReplyTo(null);
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Nie udało się wyczyścić rozmowy.");
    }
  }

  const empty = loaded && turns.length === 0 && !pending;
  // Examples follow the open message (generated by the model, filtered by code).
  const examples = context && suggestions?.length ? suggestions : DEFAULT_EXAMPLES;
  const exampleAbout = context && suggestions?.length ? { id: context.id, name: context.fromName || context.fromAddress } : null;

  return (
    <div className="chat">
      <div className="chat__head">
        <h2 className="hc-title chat__title">
          <img src="/wnusio.png" alt="" width={52} height={52} decoding="async" />
          Wnusio
        </h2>
        {turns.length > 0 && !confirmClear && (
          <button className="chat__clear" onClick={() => setConfirmClear(true)} disabled={pending} aria-label="Wyczyść rozmowę">
            <Icon name="close" size={20} /> Wyczyść
          </button>
        )}
      </div>
      {confirmClear && (
        <div className="chat__confirm fade" role="group" aria-label="Wyczyścić rozmowę?">
          <p>Wyczyścić całą rozmowę z Wnusiem? Wiadomości w skrzynce zostaną.</p>
          <div className="chat__confirm-row">
            <button className="btn btn--primary btn--small" onClick={() => void clearChat()}>
              Tak, wyczyść
            </button>
            <button className="btn btn--second btn--small" onClick={() => setConfirmClear(false)}>
              Nie
            </button>
          </div>
        </div>
      )}

      <div className="chat__thread" ref={thread} aria-live="polite">
        {empty && (
          <div className="chat__empty fade">
            <p>Powiedz albo napisz, co mam zrobić.</p>
            {exampleAbout && <p className="chat__about">Na przykład o wiadomości od {exampleAbout.name}:</p>}
            <div className="chat__examples">
              {examples.map((ex) => (
                <button key={ex} className="pill" onClick={() => void send(ex, exampleAbout)}>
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
              <ChatMarkdown text={t.text} />
              {t.text && (
                <button
                  className="chat__speak"
                  onClick={() => void speaker.speak(t.key, plainText(t.text))}
                  aria-pressed={speaker.speakingId === t.key || speaker.loadingId === t.key}
                >
                  <Icon name={speaker.speakingId === t.key || speaker.loadingId === t.key ? "stop" : "speaker"} size={22} />
                  {speaker.loadingId === t.key ? "Przygotowuję…" : speaker.speakingId === t.key ? "Zatrzymaj" : "Przeczytaj"}
                </button>
              )}
              {t.cards.map((c) =>
                c.kind === "message" ? (
                  <MessageCard key={`m${c.message.id}`} card={c} onOpen={onOpenMessage} />
                ) : c.kind === "draft" ? (
                  <DraftNote key={`d${c.draft.id}`} draft={c.draft} onOpen={onDraft} />
                ) : (
                  <SentNote key={`s${c.item.id}`} item={c.item} />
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

/** Wnusio sent a message to family on its own: what went out, to whom. */
function SentNote({ item }: { item: Extract<ExpandedCard, { kind: "sent" }>["item"] }) {
  const name = item.toName ?? item.to;
  return (
    <div className="chat-card chat-card--done fade" role="group" aria-label={`Wysłano do ${name}`}>
      <p className="chat-card__done">
        <Icon name="check" /> Wysłano do {name}
      </p>
      <p className="chat-card__meta">
        {MEDIUM_LABEL[item.channel]} · {item.to}
      </p>
      <p className="chat-card__text">{item.body}</p>
    </div>
  );
}

/** What stays in the chat after Wnusio prepared a draft: the draft itself is in the main pane. */
function DraftNote({ draft: d, onOpen }: { draft: Draft; onOpen: (d: Draft) => void }) {
  if (d.status === "sent") {
    return (
      <div className="chat-card chat-card--done fade">
        <p className="chat-card__done">
          <Icon name="check" /> Wysłano do {d.toName}
        </p>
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
  return (
    <div className="chat-card" role="group" aria-label={`Szkic do ${d.toName}`}>
      <p className="chat-card__to">
        <Icon name="pencil" /> <span className="chat-card__meta">Szkic do</span> <strong>{d.toName}</strong>
      </p>
      <p className="chat-card__meta">Czeka w głównym oknie: sprawdź go i kliknij Wyślij.</p>
      <button className="btn btn--second btn--wide" onClick={() => onOpen(d)}>
        Otwórz szkic
      </button>
    </div>
  );
}
