"use client";

// Settings in the grandma view: the owner chooses whether her account is supervised.
// - Turning supervision on: pick a caregiver (optional), get a link and a code to pass on.
//   The code is shown once (only its hash is stored).
// - Turning it off: needs the caregiver's code (N6: the classic scam is "switch it off").

import { useEffect, useState } from "react";
import { api, ApiError } from "../../ui/api";
import { Icon } from "../../ui/icons";

type Profile = {
  firstName: string;
  lastName: string;
  gender: "female" | "male" | null;
  pesel: string;
  idNumber: string;
  homeAddress: string;
  phone: string;
  email: string;
};

type Account = {
  mode: "supervised" | "self";
  ownerName: string;
  profile: Profile | null;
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

        {account?.profile && <ProfileForm initial={account.profile} onSaved={() => void load()} />}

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

/**
 * "Twoje dane": name and gender let Wnusio address her properly and sign messages; PESEL, ID
 * card and home address are kept protected (Wnusio never sees them, nothing automatic sends
 * them, and a message she writes with one of them gets a warning).
 */
function ProfileForm({ initial, onSaved }: { initial: Profile; onSaved: () => void }) {
  const [p, setP] = useState<Profile>(initial);
  const [showPesel, setShowPesel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => {
    setSaved(false);
    setP((x) => ({ ...x, [k]: v }));
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      const res = await api<{ profile: Profile }>("/api/account/profile", p);
      setP(res.profile);
      setSaved(true);
      onSaved();
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "Nie udało się zapisać danych.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="profile" onSubmit={save}>
      <h3 className="settings__h">
        <Icon name="pencil" /> Twoje dane
      </h3>
      <p className="settings__note">
        Imię, nazwisko i płeć pomagają Wnusiowi dobrze się do Ciebie zwracać i podpisywać wiadomości. PESEL, numer dowodu i adres są
        chronione: Wnusio ich nie widzi i nigdy sam ich nie wyśle.
      </p>

      <div className="profile__grid">
        <label className="compose__field">
          <span className="compose__label">Imię</span>
          <input className="compose__input" value={p.firstName} onChange={(e) => set("firstName", e.target.value)} autoComplete="given-name" />
        </label>
        <label className="compose__field">
          <span className="compose__label">Nazwisko</span>
          <input className="compose__input" value={p.lastName} onChange={(e) => set("lastName", e.target.value)} autoComplete="family-name" />
        </label>
      </div>

      <div className="compose__field">
        <span className="compose__label" id="profile-gender">
          Płeć
        </span>
        <div className="chat-card__media" role="radiogroup" aria-labelledby="profile-gender">
          {(
            [
              ["female", "Kobieta"],
              ["male", "Mężczyzna"],
            ] as const
          ).map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={p.gender === value} className="pill" onClick={() => set("gender", value)}>
              <span className="pill__check">
                <Icon name="check" size={22} />
              </span>
              {label}
            </button>
          ))}
        </div>
      </div>

      <label className="compose__field">
        <span className="compose__label">PESEL</span>
        <span className="profile__secret">
          <input
            className="compose__input"
            type={showPesel ? "text" : "password"}
            inputMode="numeric"
            autoComplete="off"
            value={p.pesel}
            onChange={(e) => set("pesel", e.target.value.replace(/[^\d]/g, "").slice(0, 11))}
          />
          <button type="button" className="btn btn--text" onClick={() => setShowPesel((s) => !s)}>
            <Icon name="eye" /> {showPesel ? "Ukryj" : "Pokaż"}
          </button>
        </span>
      </label>
      <div className="profile__grid">
        <label className="compose__field">
          <span className="compose__label">Numer dowodu</span>
          <input className="compose__input" value={p.idNumber} onChange={(e) => set("idNumber", e.target.value.toUpperCase())} autoComplete="off" placeholder="ABC 123456" />
        </label>
        <label className="compose__field">
          <span className="compose__label">Telefon</span>
          <input className="compose__input" type="tel" value={p.phone} onChange={(e) => set("phone", e.target.value)} autoComplete="tel" />
        </label>
      </div>

      <label className="compose__field">
        <span className="compose__label">Adres</span>
        <input className="compose__input" value={p.homeAddress} onChange={(e) => set("homeAddress", e.target.value)} autoComplete="street-address" />
      </label>

      <label className="compose__field">
        <span className="compose__label">E-mail</span>
        <input className="compose__input" type="email" value={p.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" />
      </label>

      <div className="profile__actions">
        <button className="btn btn--primary" disabled={busy}>
          {busy ? "Zapisuję…" : "Zapisz dane"}
        </button>
        {saved && (
          <span className="profile__saved" role="status">
            <Icon name="check" /> Zapisano
          </span>
        )}
      </div>
      {problem && (
        <p className="chat__problem" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}
