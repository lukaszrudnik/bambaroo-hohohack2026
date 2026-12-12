"use client";

// Grandma's view (PLAN.md §1, IDENTYFIKACJA_WIZUALNA.md): list | reading | Wnusio chat.
// High contrast. In supervised mode she never sees anything about held or scam messages.
// Works like an ordinary mailbox too: folders (Odebrane, Ważne, Wysłane), unread, star,
// reply / forward / new message by hand, and Wnusio suggestions for the open message.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fuzzyScore } from "../../lib/fuzzy";
import type { InboxView, QueueItem } from "../../lib/review";
import type { Draft, OutboxItem } from "../../lib/types";
import { api, ensureRole, usePoll } from "../../ui/api";
import { shortWhen } from "../../ui/format";
import { Icon } from "../../ui/icons";
import { ReviewList } from "../review/ReviewList";
import { Chat, type ChatHandle } from "./Chat";
import { Composer, type ComposeStart } from "./Composer";
import { Reader, SentReader } from "./Reader";
import { Settings } from "./Settings";
import "./babcia.css";

export type InboxMessage = InboxView["messages"][number];
type Filter = "family" | "sms" | "email";
type Folder = "inbox" | "starred" | "sent";
type MobilePane = "list" | "read" | "chat";
type SelfTab = "inbox" | "review" | "scam";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "family", label: "Rodzina" },
  { id: "sms", label: "SMS" },
  { id: "email", label: "E-mail" },
];


export function BabciaApp() {
  const [ready, setReady] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [ownerName, setOwnerName] = useState("");
  useEffect(() => {
    ensureRole("babcia")
      .then((s) => {
        setOwnerName(s.ownerName);
        setReady(true);
      })
      .catch((e: Error) => setFatal(e.message));
  }, []);

  const inbox = usePoll(ready ? () => api<InboxView>("/api/babcia/inbox") : null, 2500);
  const selfMode = inbox.data?.mode === "self";
  const queue = usePoll(ready && selfMode ? () => api<{ items: QueueItem[] }>("/api/opiekun/queue") : null, 3000);

  const [folder, setFolder] = useState<Folder>("inbox");
  const sent = usePoll(ready && folder === "sent" ? () => api<{ items: OutboxItem[] }>("/api/babcia/sent") : null, 4000);

  const [filters, setFilters] = useState<Set<Filter>>(new Set());
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSentId, setSelectedSentId] = useState<string | null>(null);
  const [compose, setCompose] = useState<ComposeStart | null>(null);
  const [settings, setSettings] = useState(false);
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

  // Local overrides so read / star feel instant before the next poll.
  const [local, setLocal] = useState<Record<string, { read?: boolean; starred?: boolean }>>({});
  const withLocal = useCallback(
    (m: InboxMessage): InboxMessage => {
      const o = local[m.id];
      if (!o) return m;
      return {
        ...m,
        readAt: o.read === undefined ? m.readAt : o.read ? (m.readAt ?? new Date().toISOString()) : undefined,
        starred: o.starred ?? m.starred,
      };
    },
    [local],
  );
  const messages = useMemo(() => all.map(withLocal), [all, withLocal]);
  // Drop an override once the server says the same, so later changes (e.g. Wnusio starring
  // a message) are not hidden behind an old click.
  useEffect(() => {
    setLocal((l) => {
      let changed = false;
      const next = { ...l };
      for (const m of all) {
        const o = next[m.id];
        if (!o) continue;
        const readOk = o.read === undefined || o.read === Boolean(m.readAt);
        const starOk = o.starred === undefined || o.starred === Boolean(m.starred);
        if (readOk && starOk) {
          delete next[m.id];
          changed = true;
        }
      }
      return changed ? next : l;
    });
  }, [all]);

  const visible = useMemo(() => {
    const q = query.trim();
    const channels = (["sms", "email"] as const).filter((c) => filters.has(c));
    return messages.filter((m) => {
      if (folder === "starred" && !m.starred) return false;
      if (filters.has("family") && m.senderKind !== "family") return false;
      if (channels.length && !channels.includes(m.channel as "sms" | "email")) return false;
      if (!q) return true;
      // Forgiving: Polish cases, typos and numbers with or without spaces (lib/fuzzy.ts).
      return fuzzyScore(q, `${m.fromName} ${m.fromAddress} ${m.subject ?? ""} ${m.body}`) > 0;
    });
  }, [messages, filters, query, folder]);

  const sentItems = useMemo(() => {
    const q = query.trim();
    return (sent.data?.items ?? []).filter((o) => !q || fuzzyScore(q, `${o.toName ?? ""} ${o.to} ${o.subject ?? ""} ${o.body}`) > 0);
  }, [sent.data, query]);

  const selected = messages.find((m) => m.id === selectedId) ?? visible[0] ?? null;
  const selectedSent = sentItems.find((o) => o.id === selectedSentId) ?? sentItems[0] ?? null;
  const unread = messages.filter((m) => !m.readAt).length;

  // ---------------------------------------------------------------- suggestions for the open message
  const [suggestions, setSuggestions] = useState<Record<string, string[]>>({});
  const selectedKey = folder !== "sent" && tab === "inbox" ? selected?.id : undefined;
  useEffect(() => {
    if (!ready || !selectedKey || suggestions[selectedKey]) return;
    let cancelled = false;
    api<{ suggestions: string[] }>(`/api/babcia/messages/${selectedKey}/suggestions`)
      .then((d) => !cancelled && setSuggestions((s) => ({ ...s, [selectedKey]: d.suggestions })))
      .catch(() => !cancelled && setSuggestions((s) => ({ ...s, [selectedKey]: [] })));
    return () => {
      cancelled = true;
    };
  }, [ready, selectedKey, suggestions]);

  // ---------------------------------------------------------------- actions

  function markRead(m: InboxMessage, read: boolean) {
    setLocal((l) => ({ ...l, [m.id]: { ...l[m.id], read } }));
    void api(`/api/babcia/messages/${m.id}/read`, { read }).catch(() => {});
  }

  function toggleStar(m: InboxMessage) {
    const starred = !m.starred;
    setLocal((l) => ({ ...l, [m.id]: { ...l[m.id], starred } }));
    void api(`/api/babcia/messages/${m.id}/star`, { starred }).catch(() => {});
  }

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
    setFolder((f) => (f === "sent" ? "inbox" : f));
    setTab("inbox");
    setCompose(null);
    setSettings(false);
    setSelectedId(id);
    setPane("read");
    // Opening a message marks it read, as in any mail program.
    const m = messages.find((x) => x.id === id);
    if (m && !m.readAt) markRead(m, true);
  }

  function startCompose(start: ComposeStart) {
    setSettings(false);
    setTab("inbox");
    setCompose(start);
    setPane("read");
  }

  /** A draft from Wnusio opens in the main pane like an ordinary reply, next to the original. */
  function openDraft(d: Draft) {
    setSettings(false);
    setTab("inbox");
    if (d.replyToMessageId) {
      setFolder((f) => (f === "sent" ? "inbox" : f));
      setSelectedId(d.replyToMessageId);
    }
    setCompose({ mode: "draft", draft: d });
    setPane("read");
  }

  function ask(text: string, m: InboxMessage) {
    chat.current?.ask(text, m);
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

  const folders = (
    <div className="hc-folders" role="tablist" aria-label="Foldery">
      <button role="tab" aria-selected={folder === "inbox"} className="hc-folder" onClick={() => setFolder("inbox")}>
        <span>Odebrane</span>
        {unread > 0 && <span className="hc-folder__new">{unread === 1 ? "1 nowa" : `${unread} ${newWord(unread)}`}</span>}
      </button>
      <button role="tab" aria-selected={folder === "starred"} className="hc-folder" onClick={() => setFolder("starred")}>
        <span>Ważne</span>
      </button>
      <button role="tab" aria-selected={folder === "sent"} className="hc-folder" onClick={() => setFolder("sent")}>
        <span>Wysłane</span>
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

  let readingPane;
  if (settings) {
    readingPane = (
      <Settings
        onBack={() => {
          setSettings(false);
          setPane("list");
        }}
        onModeChanged={() => {
          setTab("inbox");
          void inbox.refresh();
        }}
      />
    );
  } else if (tab !== "inbox") {
    readingPane = (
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
    );
  } else if (compose) {
    readingPane = (
      <Composer
        start={compose}
        onClose={() => setCompose(null)}
        onSent={() => {
          void inbox.refresh();
          void sent.refresh();
        }}
        onDraftClosed={(d) => chat.current?.draftChanged(d)}
        onCorrect={(d) => {
          chat.current?.correct(d);
          setPane("chat");
        }}
      />
    );
  } else if (folder === "sent") {
    readingPane = <SentReader item={selectedSent} onBack={() => setPane("list")} onOpenOriginal={open} />;
  } else {
    readingPane = (
      <Reader
        message={selected}
        ownerName={ownerName}
        suggestions={selected ? suggestions[selected.id] : undefined}
        onReply={(m) => startCompose({ mode: "reply", messageId: m.id })}
        onForward={(m) => startCompose({ mode: "forward", messageId: m.id })}
        onAsk={ask}
        onUnread={(m) => {
          markRead(m, false);
          setPane("list");
        }}
        onBack={() => setPane("list")}
      />
    );
  }

  return (
    <div data-theme="babcia" className="hc" data-pane={pane} data-tab={tab}>
      <section className="hc-list" aria-label="Wiadomości">
        <header className="hc-list__head">
          <div className="hc-list__titlerow">
            <h1 className="hc-title">Wiadomości</h1>
            <span className="hc-list__tools">
              <button
                className="hc-gear"
                aria-pressed={settings}
                onClick={() => {
                  setSettings((s) => !s);
                  setPane("read");
                }}
              >
                <Icon name="settings" size={24} />
                <span className="hc-gear__label">Ustawienia</span>
              </button>
            </span>
          </div>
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
              {folders}
              {folder !== "sent" && (
                <div className="hc-filters" role="group" aria-label="Filtry">
                  {FILTERS.map((f) => (
                    <button key={f.id} className="hc-filter" aria-pressed={filters.has(f.id)} onClick={() => toggle(f.id)}>
                      <span className="hc-filter__box" aria-hidden>
                        <Icon name="check" size={18} />
                      </span>
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </header>

        {tab === "inbox" && folder !== "sent" && (
          <ul className="hc-rows" aria-label="Lista wiadomości">
            {!inbox.data && <li className="hc-empty">Wczytuję wiadomości…</li>}
            {inbox.data && visible.length === 0 && (
              <li className="hc-empty">
                {folder === "starred"
                  ? "Nie masz ważnych wiadomości. Oznacz wiadomość gwiazdką, żeby tu była."
                  : all.length === 0
                    ? "Nie masz jeszcze żadnych wiadomości."
                    : "Nic nie pasuje. Wyłącz filtr albo zmień słowo."}
              </li>
            )}
            {visible.map((m) => (
              <li key={m.id} className="hc-rowwrap">
                <button
                  className={`hc-row hc-row--starrable${m.starred ? " hc-row--starred" : ""}${fresh.has(m.id) ? " hc-row--new" : ""}${m.readAt ? "" : " hc-row--unread"}`}
                  aria-current={!compose && !settings && selected?.id === m.id ? "true" : undefined}
                  onClick={() => open(m.id)}
                >
                  <Icon name={m.channel} size={26} label={m.channel === "sms" ? "SMS" : m.channel === "email" ? "E-mail" : "Komunikator"} />
                  <span className="hc-row__main">
                    <span className="hc-row__top">
                      <span className="hc-row__name">
                        {!m.readAt && <span className="hc-dot" aria-label="Nieprzeczytana" />}
                        {m.fromName || m.fromAddress}
                      </span>
                      <span className="hc-row__time">
                        {m.repliedAt && <Icon name="reply" size={18} label="Odpowiedziano" />}
                        {shortWhen(m.receivedAt)}
                      </span>
                    </span>
                    {m.subject && <span className="hc-row__subject">{m.subject}</span>}
                    <span className="hc-row__preview">{m.body}</span>
                  </span>
                </button>
                <button
                  className={`hc-rowstar${m.starred ? " hc-rowstar--on" : ""}`}
                  aria-pressed={Boolean(m.starred)}
                  aria-label={`${m.starred ? "Usuń z ważnych" : "Oznacz jako ważne"}: ${m.fromName || m.fromAddress}`}
                  onClick={() => toggleStar(m)}
                >
                  <Icon name="star" size={26} />
                </button>
              </li>
            ))}
          </ul>
        )}

        {tab === "inbox" && folder === "sent" && (
          <ul className="hc-rows" aria-label="Wysłane">
            {!sent.data && <li className="hc-empty">Wczytuję wysłane…</li>}
            {sent.data && sentItems.length === 0 && <li className="hc-empty">Nie ma jeszcze wysłanych wiadomości.</li>}
            {sentItems.map((o) => (
              <li key={o.id}>
                <button
                  className="hc-row"
                  aria-current={!compose && !settings && selectedSent?.id === o.id ? "true" : undefined}
                  onClick={() => {
                    setCompose(null);
                    setSettings(false);
                    setSelectedSentId(o.id);
                    setPane("read");
                  }}
                >
                  <Icon name={o.channel} size={26} label={o.channel === "sms" ? "SMS" : "E-mail"} />
                  <span className="hc-row__main">
                    <span className="hc-row__top">
                      <span className="hc-row__name">Do: {o.toName ?? o.to}</span>
                      <span className="hc-row__time">{shortWhen(o.at)}</span>
                    </span>
                    {(o.sentBy === "assistant" || o.via === "chat-confirmed") && <span className="hc-row__by">wysłał Wnusio</span>}
                    {o.subject && <span className="hc-row__subject">{o.subject}</span>}
                    <span className="hc-row__preview">{o.body}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {tab === "inbox" && (
          <footer className="hc-list__foot">
            <button className="btn btn--primary btn--wide hc-new" onClick={() => startCompose({ mode: "new" })}>
              <Icon name="pencil" size={24} /> Napisz nową wiadomość
            </button>
          </footer>
        )}
      </section>

      {readingPane}

      <aside className="hc-chat" aria-label="Wnusio">
        <Chat
          ref={chat}
          ready={ready}
          onOpenMessage={open}
          context={folder !== "sent" && tab === "inbox" ? selected : null}
          onDraft={openDraft}
          onDraftUpdate={(d) => {
            // Wnusio sent it after "tak, wyślij": close the form that showed this draft.
            if (d.status !== "pending" && compose?.mode === "draft" && compose.draft.id === d.id) setCompose(null);
            if (d.status === "sent") {
              void inbox.refresh();
              void sent.refresh();
            }
          }}
          onAnswered={() => void inbox.refresh()}
        />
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

/** "2 nowe", "5 nowych" (Polish plural after a number). */
function newWord(n: number): string {
  const last = n % 10;
  const lastTwo = n % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "nowe" : "nowych";
}
