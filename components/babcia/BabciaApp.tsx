"use client";

// Grandma's view (PLAN.md §1, IDENTYFIKACJA_WIZUALNA.md): list | reading | Wnusio chat.
// High contrast. In supervised mode she never sees anything about held or scam messages.

import { useEffect, useMemo, useRef, useState } from "react";
import type { InboxView, QueueItem } from "../../lib/review";
import { api, ensureRole, usePoll } from "../../ui/api";
import { shortWhen } from "../../ui/format";
import { Icon } from "../../ui/icons";
import { ReviewList } from "../review/ReviewList";
import { Chat, type ChatHandle } from "./Chat";
import { Reader } from "./Reader";
import "./babcia.css";

export type InboxMessage = InboxView["messages"][number];
type Filter = "family" | "sms" | "email";
type MobilePane = "list" | "read" | "chat";
type SelfTab = "inbox" | "review" | "scam";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "family", label: "Rodzina" },
  { id: "sms", label: "SMS" },
  { id: "email", label: "E-mail" },
];

function fold(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l");
}

export function BabciaApp() {
  const [ready, setReady] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  useEffect(() => {
    ensureRole("babcia")
      .then(() => setReady(true))
      .catch((e: Error) => setFatal(e.message));
  }, []);

  const inbox = usePoll(ready ? () => api<InboxView>("/api/babcia/inbox") : null, 2500);
  const selfMode = inbox.data?.mode === "self";
  const queue = usePoll(ready && selfMode ? () => api<{ items: QueueItem[] }>("/api/opiekun/queue") : null, 3000);

  const [filters, setFilters] = useState<Set<Filter>>(new Set());
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pane, setPane] = useState<MobilePane>("list");
  const [tab, setTab] = useState<SelfTab>("inbox");
  const chat = useRef<ChatHandle>(null);

  // Remember which messages were already on screen, so new arrivals can glow once.
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const all = useMemo(
    () => [...(inbox.data?.messages ?? [])].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
    [inbox.data],
  );
  useEffect(() => {
    if (!inbox.data) return;
    const ids = new Set(all.map((m) => m.id));
    if (seen.current === null) {
      seen.current = ids;
      return;
    }
    const arrived = [...ids].filter((id) => !seen.current!.has(id));
    seen.current = ids;
    if (arrived.length) {
      setFresh(new Set(arrived));
      const t = window.setTimeout(() => setFresh(new Set()), 2600);
      return () => window.clearTimeout(t);
    }
  }, [all, inbox.data]);

  const visible = useMemo(() => {
    const q = fold(query.trim());
    const channels = (["sms", "email"] as const).filter((c) => filters.has(c));
    return all.filter((m) => {
      if (filters.has("family") && m.senderKind !== "family") return false;
      if (channels.length && !channels.includes(m.channel as "sms" | "email")) return false;
      if (!q) return true;
      return fold(`${m.fromName} ${m.fromAddress} ${m.subject ?? ""} ${m.body}`).includes(q);
    });
  }, [all, filters, query]);

  const selected = all.find((m) => m.id === selectedId) ?? visible[0] ?? null;

  function toggle(f: Filter) {
    setFilters((prev) => {
      const next = new Set(prev);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      return next;
    });
  }

  function open(id: string) {
    if (!visible.some((m) => m.id === id)) {
      setFilters(new Set());
      setQuery("");
    }
    setTab("inbox");
    setSelectedId(id);
    setPane("read");
  }

  function reply(m: InboxMessage) {
    chat.current?.startReply(m);
    setPane("chat");
  }

  const reviewItems = queue.data?.items ?? [];
  const heldCount = reviewItems.filter((i) => i.tab === "review").length;
  const scamCount = reviewItems.filter((i) => i.tab === "scam").length;

  const selfTabs = (
    <div className="hc-selftabs" role="tablist" aria-label="Skrzynka i wstrzymane">
      <button role="tab" aria-selected={tab === "inbox"} className="hc-selftab" onClick={() => setTab("inbox")}>
        Skrzynka
      </button>
      <button role="tab" aria-selected={tab === "review"} className="hc-selftab" onClick={() => setTab("review")}>
        Do sprawdzenia <span className="hc-count">{heldCount}</span>
      </button>
      <button role="tab" aria-selected={tab === "scam"} className="hc-selftab" onClick={() => setTab("scam")}>
        Oszustwa <span className="hc-count">{scamCount}</span>
      </button>
    </div>
  );

  if (fatal) {
    return (
      <div data-theme="babcia" className="hc-fatal">
        <p>Nie udało się otworzyć skrzynki: {fatal}</p>
      </div>
    );
  }

  return (
    <div data-theme="babcia" className="hc" data-pane={pane} data-tab={tab}>
      <section className="hc-list" aria-label="Wiadomości">
        <header className="hc-list__head">
          <h1 className="hc-title">Wiadomości</h1>
          {selfMode && selfTabs}
          {selfMode && tab === "inbox" && (inbox.data?.hiddenCount ?? 0) > 0 && (
            <button className="hc-held" onClick={() => setTab("review")}>
              Wnusio wstrzymał {inbox.data!.hiddenCount}{" "}
              {inbox.data!.hiddenCount === 1 ? "wiadomość" : "wiadomości"}. Zobacz w „Do sprawdzenia”.
            </button>
          )}
          {tab === "inbox" && (
            <>
              <label className="hc-search">
                <Icon name="search" />
                <span className="sr-only">Szukaj</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Szukaj osoby albo słowa"
                  aria-label="Szukaj osoby albo słowa"
                />
              </label>
              <div className="hc-filters" role="group" aria-label="Filtry">
                {FILTERS.map((f) => (
                  <button key={f.id} className="pill" aria-pressed={filters.has(f.id)} onClick={() => toggle(f.id)}>
                    <span className="pill__check">
                      <Icon name="check" size={22} />
                    </span>
                    {f.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </header>

        {tab === "inbox" && (
          <ul className="hc-rows" aria-label="Lista wiadomości">
            {!inbox.data && <li className="hc-empty">Wczytuję wiadomości…</li>}
            {inbox.data && visible.length === 0 && (
              <li className="hc-empty">
                {all.length === 0 ? "Nie masz jeszcze żadnych wiadomości." : "Nic nie pasuje. Wyłącz filtr albo zmień słowo."}
              </li>
            )}
            {visible.map((m) => (
              <li key={m.id}>
                <button
                  className={`hc-row${fresh.has(m.id) ? " hc-row--new" : ""}`}
                  aria-current={selected?.id === m.id ? "true" : undefined}
                  onClick={() => open(m.id)}
                >
                  <Icon name={m.channel} size={26} label={m.channel === "sms" ? "SMS" : m.channel === "email" ? "E-mail" : "Komunikator"} />
                  <span className="hc-row__main">
                    <span className="hc-row__top">
                      <span className="hc-row__name">{m.fromName || m.fromAddress}</span>
                      <span className="hc-row__time">{shortWhen(m.receivedAt)}</span>
                    </span>
                    <span className="hc-row__preview">{m.subject || m.body}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {tab === "inbox" ? (
        <Reader message={selected} onReply={reply} onBack={() => setPane("list")} />
      ) : (
        <section className="hc-review" aria-label={tab === "review" ? "Do sprawdzenia" : "Oszustwa"}>
          <header className="hc-review__head">
            <h1 className="hc-title">{tab === "review" ? "Do sprawdzenia" : "Oszustwa"}</h1>
            {selfTabs}
          </header>
          <div data-theme="lekki" data-size="duzy" className="hc-review__inner">
            <ReviewList
              variant="self"
              items={reviewItems.filter((i) => i.tab === tab)}
              tab={tab}
              loading={!queue.data}
              onChanged={() => {
                void queue.refresh();
                void inbox.refresh();
              }}
            />
          </div>
        </section>
      )}

      <aside className="hc-chat" aria-label="Wnusio">
        <Chat ref={chat} ready={ready} onOpenMessage={open} />
      </aside>

      <nav className="hc-tabs" aria-label="Widok">
        <button aria-current={pane !== "chat" ? "page" : undefined} onClick={() => setPane(selected && pane === "read" ? "read" : "list")}>
          <Icon name="email" /> Wiadomości
        </button>
        <button aria-current={pane === "chat" ? "page" : undefined} onClick={() => setPane("chat")}>
          <Icon name="mic" /> Wnusio
        </button>
      </nav>
    </div>
  );
}
