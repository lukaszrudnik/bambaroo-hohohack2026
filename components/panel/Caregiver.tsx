"use client";

// Caregiver panel: PIN, then "Do sprawdzenia" and "Oszustwa".

import { useEffect, useRef, useState } from "react";
import type { QueueItem } from "../../lib/review";
import { api, ApiError, getSession, usePoll, type SessionInfo } from "../../ui/api";
import { ReviewList } from "../review/ReviewList";
import { PanelPage } from "./TopBar";

export function Caregiver() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const authed = session?.role === "opiekun";

  useEffect(() => {
    getSession()
      .then(setSession)
      .catch(() => setSession({ role: null, mode: "supervised", ownerName: "" }));
  }, []);

  const queue = usePoll(authed ? () => api<{ items: QueueItem[] }>("/api/opiekun/queue") : null, 2500);
  // Another tab switched the shared session to a different role: ask for the PIN again.
  useEffect(() => {
    if (queue.error instanceof ApiError && (queue.error.status === 401 || queue.error.status === 403)) {
      void getSession().then(setSession);
    }
  }, [queue.error]);

  const [tab, setTab] = useState<"review" | "scam">("review");
  const items = queue.data?.items ?? [];
  const counts = { review: items.filter((i) => i.tab === "review").length, scam: items.filter((i) => i.tab === "scam").length };

  if (!session) return <PanelPage>{null}</PanelPage>;
  if (!authed) return <Pin mode={session.mode} onIn={setSession} />;

  return (
    <PanelPage>
      <div className="page-head">
        <div>
          <h1 className="page-title">Panel opiekunki</h1>
          <p className="page-sub">
            {session.ownerName ? `${session.ownerName} · ` : ""}konto nadzorowane
          </p>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Kolejki">
        {(
          [
            ["review", "Do sprawdzenia"],
            ["scam", "Oszustwa"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className="tabs__tab" onClick={() => setTab(id)}>
            {label}
            <span className={`tabs__count${tab === id ? " tabs__count--on" : ""}`}>{counts[id]}</span>
          </button>
        ))}
      </div>
      <ReviewList variant="caregiver" tab={tab} items={items.filter((i) => i.tab === tab)} loading={!queue.data} onChanged={() => void queue.refresh()} />
    </PanelPage>
  );
}

function Pin({ mode, onIn }: { mode: "supervised" | "self"; onIn: (s: SessionInfo) => void }) {
  const [digits, setDigits] = useState(["", "", "", ""]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  async function submit(pin: string) {
    setBusy(true);
    setProblem(null);
    try {
      await api("/api/session/switch", { role: "opiekun", pin });
      onIn(await getSession());
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Nie udało się.");
      setDigits(["", "", "", ""]);
      requestAnimationFrame(() => refs.current[0]?.focus());
    } finally {
      setBusy(false);
    }
  }

  function set(i: number, v: string) {
    const clean = v.replace(/\D/g, "");
    if (clean.length > 1) {
      const next = clean.slice(0, 4).split("");
      while (next.length < 4) next.push("");
      setDigits(next);
      if (next.every(Boolean)) void submit(next.join(""));
      else refs.current[clean.length]?.focus();
      return;
    }
    const next = [...digits];
    next[i] = clean;
    setDigits(next);
    if (clean && i < 3) refs.current[i + 1]?.focus();
    if (next.every(Boolean)) void submit(next.join(""));
  }

  return (
    <PanelPage>
      <div className="pin rise">
        <img className="pin__mascot" src="/wnusio.png" alt="" width={88} height={88} decoding="async" />
        <h1 className="page-title">Panel opiekunki</h1>
        {mode === "self" ? (
          <p className="page-sub">To konto jest w trybie samodzielnym, więc nie ma opiekunki. Wstrzymane wiadomości ogląda sam właściciel w swojej skrzynce.</p>
        ) : (
          <>
            <p className="page-sub">Podaj PIN, żeby zobaczyć wstrzymane wiadomości.</p>
            <form
              className="pin__form"
              onSubmit={(e) => {
                e.preventDefault();
                if (digits.every(Boolean)) void submit(digits.join(""));
              }}
            >
              <div className="pin__boxes" role="group" aria-label="PIN">
                {digits.map((d, i) => (
                  <input
                    key={i}
                    ref={(el) => {
                      refs.current[i] = el;
                    }}
                    className="pin__box"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    type="password"
                    maxLength={4}
                    value={d}
                    aria-label={`Cyfra ${i + 1}`}
                    autoFocus={i === 0}
                    disabled={busy}
                    onChange={(e) => set(i, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Backspace" && !digits[i] && i > 0) refs.current[i - 1]?.focus();
                    }}
                  />
                ))}
              </div>
              <button className="btn btn--primary btn--wide" disabled={busy || !digits.every(Boolean)}>
                Wejdź
              </button>
              {problem && (
                <p className="pin__problem" role="alert">
                  {problem}
                </p>
              )}
              <p className="page-hint">Po trzech błędnych próbach wejście blokuje się na 5 minut.</p>
            </form>
          </>
        )}
      </div>
    </PanelPage>
  );
}
