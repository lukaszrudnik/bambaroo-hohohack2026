"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "../../ui/api";
import { Icon } from "../../ui/icons";
import "./panel.css";

type Health = { ok: boolean; flags: Record<string, boolean>; scriptedAttack: boolean; demoMode: boolean; model: string };

const VIEWS = [
  { href: "/babcia", title: "Babcia", text: "Prosta skrzynka i czat z Wnusiem. Wysoki kontrast, duże litery, mówienie zamiast pisania.", hc: true },
  { href: "/opiekun", title: "Opiekunka", text: "Wiadomości wstrzymane przez Wnusia i oszustwa. Jedno kliknięcie: przekaż babci albo zgłoś do banku." },
  { href: "/symulator", title: "Symulator", text: "Napisz do babci jako ktoś z zewnątrz: rodzina, obcy, oszust, prompt injection. Zobacz, gdzie trafi." },
  { href: "/bank", title: "Bank Przykładowy", text: "Zgłoszenia kont i linków oszustów, z danymi rodziny usuniętymi przed wysyłką." },
];

const SCENARIOS = [
  { id: "", label: "Zwykły start" },
  { id: "held", label: "Wstrzymana wiadomość" },
  { id: "draft", label: "Gotowy szkic do Agatki" },
  { id: "injected-mail", label: "Mail z ukrytym poleceniem" },
  { id: "self", label: "Konto samodzielne" },
  { id: "demo", label: "Pełny panel opiekunki (pitch)" },
  { id: "self-demo", label: "Konto samodzielne z wiadomościami do sprawdzenia" },
];

export function Home() {
  const [health, setHealth] = useState<Health | null>(null);
  const [scenario, setScenario] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    api<Health>("/api/health")
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  const flags = health ? Object.values(health.flags) : [];
  const on = flags.filter(Boolean).length;

  async function reset() {
    setStatus(null);
    try {
      await api("/api/reset", scenario ? { scenario } : {});
      setStatus(scenario ? `Demo ustawione: ${SCENARIOS.find((s) => s.id === scenario)?.label}.` : "Demo zresetowane.");
    } catch (e) {
      setStatus(e instanceof ApiError ? e.message : "Nie udało się zresetować.");
    }
  }

  return (
    <div data-theme="lekki" className="home">
      <main className="home__main">
        <header className="home__hero">
          <div className="home__brand">
            <img className="home__mascot rise" src="/wnusio.png" alt="" width={168} height={168} decoding="async" />
            <h1 className="home__title rise">Wnusio</h1>
          </div>
          <p className="home__lead rise" style={{ animationDelay: "60ms" }}>
            Każda wiadomość do babci najpierw trafia do Wnusia. Zwykłe przechodzą od razu. Podejrzane czekają na kogoś z rodziny. Oszustw babcia w
            ogóle nie widzi.
          </p>
        </header>

        <nav className="home__grid" aria-label="Widoki">
          {VIEWS.map((v, i) => (
            <Link
              key={v.href}
              href={v.href}
              className={`home__card rise${v.hc ? " home__card--hc" : ""}`}
              style={{ animationDelay: `${120 + i * 50}ms` }}
            >
              <span className="home__card-title">
                {v.title}
                <Icon name="chevron" size={22} />
              </span>
              <span className="home__card-text">{v.text}</span>
            </Link>
          ))}
        </nav>

        <section className="home__demo rise" style={{ animationDelay: "360ms" }} aria-label="Demo">
          <p className="home__status">
            {health ? (
              <>
                <span className={`tag ${on === flags.length && !health.scriptedAttack ? "tag--ok" : "tag--scam"}`}>
                  {on}/{flags.length} zabezpieczeń włączonych
                </span>
                {health.scriptedAttack && <span className="tag tag--scam">skryptowany napastnik</span>}
                <span className="muted">model {health.model}</span>
              </>
            ) : (
              <span className="muted">Sprawdzam backend…</span>
            )}
          </p>
          {health?.demoMode && (
            <div className="home__reset">
              <label className="field field--inline">
                <span className="field__label">Scenariusz</span>
                <select className="input input--select" value={scenario} onChange={(e) => setScenario(e.target.value)}>
                  {SCENARIOS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn btn--second" onClick={() => void reset()}>
                Zresetuj demo
              </button>
              {status && (
                <span className="home__reset-status" role="status">
                  {status}
                </span>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
