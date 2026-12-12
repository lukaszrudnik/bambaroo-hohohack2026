"use client";

// Settings in the grandma view: the owner chooses whether her account is supervised.
// - Turning supervision on: pick a caregiver (optional), get a link and a code to pass on.
//   The code is shown once (only its hash is stored).
// - Turning it off: needs the caregiver's code (N6: the classic scam is "switch it off").

import { useEffect, useState } from "react";
import { api, ApiError } from "../../ui/api";
import { Icon } from "../../ui/icons";

type Account = {
  mode: "supervised" | "self";
  ownerName: string;
  caregiver: { id: string; name: string; relation: string } | null;
  hasCaregiverCode: boolean;
  family: { id: string; name: string; relation: string }[];
};

type Invite = { code: string; link: string };

export function Settings({ onBack, onModeChanged }: { onBack: () => void; onModeChanged: () => void }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [caregiverId, setCaregiverId] = useState("");
  const [invite, setInvite] = useState<Invite | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);

  const load = () =>
    api<Account>("/api/account")
      .then((a) => {
        setAccount(a);
        setCaregiverId((id) => id || a.caregiver?.id || a.family.find((f) => /córka|syn/i.test(f.relation))?.id || "");
      })
      .catch((e) => setProblem(e instanceof ApiError ? e.message : "Nie udało się wczytać ustawień."));
  useEffect(() => {
    void load();
  }, []);

  async function enable() {
    setBusy(true);
    setProblem(null);
    try {
      const res = await api<{ mode: string; invite: Invite }>("/api/account/mode", { mode: "supervised", caregiverContactId: caregiverId || undefined });
      setInvite(res.invite);
      await load();
      onModeChanged();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Nie udało się włączyć opieki.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setProblem(null);
    try {
      await api("/api/account/mode", { mode: "self", code });
      setCode("");
      setConfirmOff(false);
      setInvite(null);
      await load();
      onModeChanged();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : "Nie udało się wyłączyć opieki.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  const fullLink = invite ? `${window.location.origin}${invite.link}` : "";
  const supervised = account?.mode === "supervised";

  return (
    <section className="hc-read" aria-label="Ustawienia">
      <button className="hc-back" onClick={onBack}>
        <Icon name="back" size={28} /> Wiadomości
      </button>
      <div className="settings fade">
        <div className="compose__head">
          <h2 className="hc-title">Ustawienia</h2>
          <button type="button" className="btn btn--text" onClick={onBack}>
            <Icon name="close" /> Zamknij
          </button>
        </div>

        <h3 className="settings__h">
          <Icon name="shield" /> Opieka nad kontem
        </h3>

        {!account && !problem && <p className="hc-read__empty">Wczytuję…</p>}

        {account && (
          <div className="settings__modes" role="radiogroup" aria-label="Tryb konta">
            <button
              type="button"
              className={`settings__mode${supervised ? " settings__mode--on" : ""}`}
              role="radio"
              aria-checked={supervised}
              onClick={() => {
                if (!supervised && !busy && !invite) void enable();
              }}
            >
              <p className="settings__mode-title">
                {supervised && <Icon name="check" />} Z opiekunem
              </p>
              <p className="settings__mode-text">
                Wiadomości, które Wnusio wstrzyma, sprawdza opiekun (np. córka). Ty widzisz tylko wiadomości bezpieczne.
              </p>
            </button>
            <button
              type="button"
              className={`settings__mode${!supervised ? " settings__mode--on" : ""}`}
              role="radio"
              aria-checked={!supervised}
              onClick={() => {
                if (supervised) setConfirmOff(true);
              }}
            >
              <p className="settings__mode-title">
                {!supervised && <Icon name="check" />} Samodzielnie
              </p>
              <p className="settings__mode-text">
                Wstrzymane wiadomości i oszustwa trafiają do Twoich zakładek „Do sprawdzenia” i „Oszustwa”. Decydujesz Ty.
              </p>
            </button>
          </div>
        )}

        {/* ---------------- self: turn supervision on */}
        {account && !supervised && !invite && (
          <div className="settings__box">
            <p className="settings__lead">Chcesz, żeby ktoś bliski sprawdzał podejrzane wiadomości?</p>
            <label className="compose__field">
              <span className="compose__label">Kto będzie opiekunem</span>
              <select className="compose__input" value={caregiverId} onChange={(e) => setCaregiverId(e.target.value)}>
                <option value="">Ktoś spoza kontaktów</option>
                {account.family.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.relation})
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn--primary" onClick={() => void enable()} disabled={busy}>
              <Icon name="shield" /> Włącz opiekę
            </button>
          </div>
        )}

        {/* ---------------- just enabled: show link + code once */}
        {invite && (
          <div className="settings__invite" role="status">
            <p className="settings__lead">
              Opieka włączona. Przekaż opiekunowi{account?.caregiver ? ` (${account.caregiver.name})` : ""} ten link i kod, najlepiej osobiście albo przez telefon.
            </p>
            <div className="settings__secret">
              <span className="compose__label">Link dla opiekuna</span>
              <code className="settings__link">{fullLink}</code>
              <button className="btn btn--second btn--small" onClick={() => void copy("link", fullLink)}>
                <Icon name="copy" size={20} /> {copied === "link" ? "Skopiowano" : "Kopiuj link"}
              </button>
            </div>
            <div className="settings__secret">
              <span className="compose__label">Kod</span>
              <code className="settings__code" aria-label={`Kod ${invite.code.split("").join(" ")}`}>
                {invite.code.slice(0, 3)} {invite.code.slice(3)}
              </code>
              <button className="btn btn--second btn--small" onClick={() => void copy("code", invite.code)}>
                <Icon name="copy" size={20} /> {copied === "code" ? "Skopiowano" : "Kopiuj kod"}
              </button>
            </div>
            <p className="settings__note">Kod pokazujemy tylko teraz. Nikt z banku ani z policji nie poprosi Cię o ten kod.</p>
          </div>
        )}

        {/* ---------------- supervised: who, and turning it off with the code */}
        {account && supervised && !invite && (
          <div className="settings__box">
            <p className="settings__lead">
              {account.caregiver
                ? `Twoim kontem opiekuje się ${account.caregiver.name} (${account.caregiver.relation}).`
                : "Twoim kontem opiekuje się opiekun."}
            </p>
            {!confirmOff ? (
              <button className="btn btn--second" onClick={() => setConfirmOff(true)}>
                Wyłącz opiekę
              </button>
            ) : (
              <form
                className="settings__off"
                onSubmit={(e) => {
                  e.preventDefault();
                  void disable();
                }}
              >
                <p className="settings__warn">
                  Jeśli ktoś przez telefon każe Ci wyłączyć opiekę, to prawie na pewno oszust. Do wyłączenia potrzebny jest kod opiekuna.
                </p>
                <label className="compose__field">
                  <span className="compose__label">Kod opiekuna</span>
                  <input
                    className="compose__input settings__codeinput"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, "").slice(0, 8))}
                    autoFocus
                  />
                </label>
                <div className="compose__actions">
                  <button className="btn btn--primary" disabled={busy || code.length < 4}>
                    Wyłącz opiekę
                  </button>
                  <button type="button" className="btn btn--second" onClick={() => setConfirmOff(false)}>
                    Zostaw opiekę
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {problem && (
          <p className="chat__problem" role="alert">
            {problem}
          </p>
        )}
      </div>
    </section>
  );
}
