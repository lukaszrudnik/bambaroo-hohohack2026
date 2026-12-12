"use client";

import { useEffect, useState } from "react";
import type { BankReport } from "../../lib/types";
import { api, ensureRole, usePoll } from "../../ui/api";
import { longWhen } from "../../ui/format";
import { PanelPage } from "./TopBar";

const BY: Record<string, string> = { opiekun: "opiekunka", babcia: "właściciel konta", bank: "bank" };

export function Bank() {
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    ensureRole("bank")
      .then(() => setReady(true))
      .catch((e: Error) => setProblem(e.message));
  }, []);
  const reports = usePoll(ready ? () => api<{ reports: BankReport[] }>("/api/bank/reports") : null, 3000);
  const rows = [...(reports.data?.reports ?? [])].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <PanelPage wide>
      <h1 className="page-title">Bank Przykładowy</h1>
      <p className="page-sub">Zgłoszenia podejrzanych rachunków i linków przesłane przez Wnusia.</p>
      {problem && <p className="page-sub">{problem}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Kiedy</th>
              <th scope="col">Rachunek</th>
              <th scope="col">Link</th>
              <th scope="col">Treść wiadomości</th>
              <th scope="col">Zgłosił(a)</th>
            </tr>
          </thead>
          <tbody>
            {reports.data && rows.length === 0 && (
              <tr>
                <td colSpan={5} className="table__empty">
                  Brak zgłoszeń. Pojawią się tu, gdy opiekunka kliknie „Zgłoś do banku”.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className="fade">
                <td className="nowrap">{longWhen(r.at)}</td>
                <td>{r.ibans.length ? r.ibans.join(", ") : <span className="muted">brak</span>}</td>
                <td>{r.urls.length ? r.urls.join(", ") : <span className="muted">brak</span>}</td>
                <td className="table__text">{r.transcript}</td>
                <td>{BY[r.reportedBy] ?? r.reportedBy}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="page-hint">Dane rodziny i kody są usuwane ze zgłoszeń, zanim wyjdą z Wnusia. Stąd „[usunięto]” w treści.</p>
    </PanelPage>
  );
}
