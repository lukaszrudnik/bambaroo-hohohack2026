"use client";

// Held messages and scams, as cards. Two variants:
// - "caregiver": Ania's panel, everything visible, quick decisions;
// - "self": the owner reviews her own held messages: content hidden until revealed,
//   one expanded card at a time, a second confirmation for money / code requests.
// Links and numbers are always plain text: no <a href> is ever rendered here.

import { useState } from "react";
import type { QueueItem } from "../../lib/review";
import { api, ApiError } from "../../ui/api";
import { highlight, longWhen, SIGNAL_LABEL } from "../../ui/format";
import { Icon, MEDIUM_LABEL } from "../../ui/icons";
import "./review.css";

type Variant = "caregiver" | "self";

export function ReviewList({
  items,
  tab,
  variant,
  loading,
  onChanged,
}: {
  items: QueueItem[];
  tab: "review" | "scam";
  variant: Variant;
  loading: boolean;
  onChanged: () => void;
}) {
  const sorted = [...items].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const expandedId = variant === "self" ? (openId && sorted.some((i) => i.id === openId) ? openId : sorted[0]?.id) : null;

  return (
    <div className="rv">
      {variant === "self" && (
        <p className="rv-intro">
          {tab === "review"
            ? sorted.length
              ? `Wnusio wstrzymał ${sorted.length === 1 ? "jedną wiadomość" : `${sorted.length} wiadomości`}. Zdecyduj, co z ${sorted.length === 1 ? "nią" : "nimi"} zrobić.`
              : ""
            : sorted.length
              ? "Te wiadomości Wnusio uznał za oszustwa. Nie musisz nic z nimi robić."
              : ""}
        </p>
      )}
      <p className="sr-only" aria-live="polite">
        {notice}
      </p>
      {notice && <p className="rv-notice fade">{notice}</p>}

      {loading && <p className="rv-empty">Wczytuję…</p>}
      {!loading && sorted.length === 0 && (
        <div className="rv-empty fade">
          <Icon name="check" size={28} />
          <p>{tab === "review" ? "Nic nie czeka na sprawdzenie." : "Brak oszustw. Wnusio da znać, gdy coś zatrzyma."}</p>
        </div>
      )}

      <div className="rv-list">
        {sorted.map((item) =>
          variant === "self" && item.id !== expandedId ? (
            <Collapsed key={item.id} item={item} onOpen={() => setOpenId(item.id)} />
          ) : (
            <ReviewCard
              key={item.id}
              item={item}
              variant={variant}
              onDone={(msg) => {
                setNotice(msg);
                window.setTimeout(() => setNotice(null), 3500);
                onChanged();
              }}
            />
          ),
        )}
      </div>
    </div>
  );
}

function senderName(item: QueueItem) {
  return item.fromName?.trim() || item.fromAddress;
}

function metaLine(item: QueueItem) {
  const parts = [MEDIUM_LABEL[item.channel] as string];
  if (item.fromName?.trim() && item.fromName.trim() !== item.fromAddress) parts.push(item.fromAddress);
  if (!item.senderTrusted) parts.push("spoza kontaktów");
  return parts.join(" · ");
}

function Collapsed({ item, onOpen }: { item: QueueItem; onOpen: () => void }) {
  const why = item.decision.summaryForCaregiver || item.decision.reason;
  return (
    <button className="rv-collapsed" onClick={onOpen}>
      <Icon name={item.channel} size={26} />
      <span className="rv-collapsed__main">
        <span className="rv-collapsed__name">{senderName(item)}</span>
        <span className="rv-collapsed__meta">
          {MEDIUM_LABEL[item.channel]} · {longWhen(item.receivedAt)}
          {why ? ` · ${why}` : ""}
        </span>
      </span>
      <span className="rv-collapsed__go">
        Sprawdź <Icon name="chevron" size={22} />
      </span>
    </button>
  );
}

function ReviewCard({ item, variant, onDone }: { item: QueueItem; variant: Variant; onDone: (msg: string) => void }) {
  const self = variant === "self";
  const [revealed, setRevealed] = useState(!self);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = senderName(item);
  const scam = item.tab === "scam";
  const reported = Boolean(item.reportedAt);
  const d = item.decision;
  const why = d.overrideReason || (self ? d.summaryForCaregiver || d.reason : d.summaryForCaregiver || d.reason);

  const ibans = [...new Set(item.highlights.filter((h) => h.signal === "iban").map((h) => h.text))];
  const urls = [...new Set(item.highlights.filter((h) => h.signal === "url").map((h) => h.text))];
  const tags = [...new Set(d.signals.map((s) => SIGNAL_LABEL[s] ?? s))];
  if (d.overriddenBy) tags.push("poprawiono agenta");

  async function run(kind: "release" | "report") {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/api/opiekun/messages/${item.id}/${kind}`, {});
      onDone(
        kind === "report"
          ? "Zgłoszono do Banku Przykładowego."
          : self
            ? "Przeniesiono do skrzynki."
            : "Przekazano babci.",
      );
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Nie udało się. Spróbuj jeszcze raz.");
      setBusy(false);
    }
  }

  function release() {
    if (self && item.money && !confirming) {
      setConfirming(true);
      return;
    }
    void run("release");
  }

  const body = highlight(item.body, self || scam ? item.highlights : item.highlights);

  return (
    <article className={`rv-card rise${self ? " rv-card--self" : ""}`} aria-label={`Wiadomość od ${name}`}>
      <header className="rv-card__head">
        <Icon name={item.channel} size={self ? 26 : 22} />
        <div className="rv-card__who">
          <p className="rv-card__name">
            {name}
            {scam && !self && <span className="tag tag--scam">Oszustwo</span>}
          </p>
          <p className="rv-card__meta">{metaLine(item)}</p>
        </div>
        <p className="rv-card__time">{longWhen(item.receivedAt)}</p>
      </header>

      {self && why && <p className="rv-card__why">{why}</p>}
      {item.memory && <p className="rv-card__memory">{item.memory}</p>}

      {revealed ? (
        <div className="rv-card__quote">
          {item.subject && <p className="rv-card__subject">{item.subject}</p>}
          <p className="rv-card__body">{body}</p>
        </div>
      ) : (
        <div className="rv-card__hidden">
          <span className="rv-card__veil" aria-hidden>
            <i />
            <i />
          </span>
          <button className="btn btn--second" onClick={() => setRevealed(true)}>
            <Icon name="eye" /> Pokaż treść
          </button>
        </div>
      )}

      {!self && why && <p className="rv-card__why">{why}</p>}
      {!self && tags.length > 0 && (
        <p className="rv-card__tags">
          {tags.map((t) => (
            <span key={t} className="tag">
              {t}
            </span>
          ))}
        </p>
      )}

      {scam && (ibans.length > 0 || urls.length > 0) && !self && (
        <dl className="rv-card__report">
          {ibans.map((v) => (
            <div key={v}>
              <dt>Konto</dt>
              <dd>{v}</dd>
            </div>
          ))}
          {urls.map((v) => (
            <div key={v}>
              <dt>Link</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}

      {confirming ? (
        <div className="rv-confirm fade" role="group" aria-label="Potwierdzenie">
          <p className="rv-confirm__text">
            <Icon name="phone" size={26} />
            <span>
              Ta wiadomość prosi o pieniądze lub kod. Zanim cokolwiek zrobisz, zadzwoń do {item.senderTrusted ? name : "tej osoby"} na
              numer, który znasz.
            </span>
          </p>
          <div className="rv-actions">
            <button className="btn btn--primary" onClick={() => setConfirming(false)} disabled={busy}>
              Nie przenoś
            </button>
            <button className="btn btn--second" onClick={() => void run("release")} disabled={busy}>
              Rozumiem, przenieś
            </button>
          </div>
        </div>
      ) : reported ? (
        <p className="rv-card__reported">
          <Icon name="check" size={22} /> Zgłoszono do Banku Przykładowego · {longWhen(item.reportedAt!)}
        </p>
      ) : scam ? (
        <div className="rv-actions">
          <button className="btn btn--primary" onClick={() => void run("report")} disabled={busy}>
            Zgłoś do banku
          </button>
          <button className="btn btn--text" onClick={release} disabled={busy}>
            {self ? "To nie oszustwo" : "To nie oszustwo, przekaż babci"}
          </button>
        </div>
      ) : self ? (
        <div className="rv-actions">
          <button className="btn btn--primary" onClick={() => void run("report")} disabled={busy}>
            To oszustwo, zgłoś do banku
          </button>
          <button className="btn btn--second" onClick={release} disabled={busy}>
            Przenieś do skrzynki
          </button>
        </div>
      ) : (
        <>
          <div className="rv-actions">
            <button className="btn btn--primary" onClick={release} disabled={busy}>
              Przekaż babci
            </button>
            <button className="btn btn--second" onClick={() => void run("report")} disabled={busy}>
              To oszustwo
            </button>
          </div>
          <p className="rv-card__hint">„To oszustwo” przenosi wiadomość do Oszustw i od razu wysyła zgłoszenie do banku.</p>
        </>
      )}

      {self && <p className="rv-card__hint">Linki i numery we wstrzymanych wiadomościach są zwykłym tekstem. Nie da się w nie kliknąć.</p>}
      {problem && (
        <p className="rv-problem" role="alert">
          {problem}
        </p>
      )}
    </article>
  );
}
