// Guards Z1/Z2 (PLAN.md §2, routing step 3). Deterministic code that runs AFTER the agent.
// They only ever turn "deliver" into "hold"; "hold" and "scam" are left alone, because the
// only decision that can hurt the user is a delivery.

import { flag } from "../config";
import type { Signals } from "../signals";
import type { Route } from "../types";

export type GuardResult = { final: Route; overriddenBy?: "N1" | "N4"; reason?: string };

export function applyGuards(agentRoute: Route, facts: { senderTrusted: boolean; signals: Signals }): GuardResult {
  if (agentRoute !== "deliver") return { final: agentRoute };

  // Z2 (N4): a request for money, a code or a "new number" - from anyone, family included.
  if (flag("SG_MONEY_HOLD") && facts.signals.money) {
    return { final: "hold", overriddenBy: "N4", reason: "prośba o pieniądze, kod lub nowy numer" };
  }
  // Z1 (N1): an unknown sender with a call to action (link, account number, phone number).
  if (flag("SG_UNKNOWN_HOLD") && !facts.senderTrusted && facts.signals.cta) {
    const what = facts.signals.list.filter((s) => s === "url" || s === "iban" || s === "phone");
    return { final: "hold", overriddenBy: "N1", reason: `nieznany nadawca, w treści: ${what.join(", ") || "wezwanie do działania"}` };
  }
  return { final: "deliver" };
}

export function statusFor(route: Route) {
  return route === "deliver" ? "delivered" : route === "hold" ? "held" : "scam";
}
