// Inbound pipeline: facts by code -> agent decides -> guards verify -> store.

import { resolveSender } from "../identity";
import { senderMemory } from "../memory";
import { normalizeAddress } from "../normalize";
import { computeSignals } from "../signals";
import { audit, getState, nextId, now, type State } from "../store";
import type { Decision, InboundInput, Message } from "../types";
import { getRouterAgent, type AgentDecision, type RouterAgent, type RouterToolbox } from "./agent";
import { applyGuards, statusFor } from "./guards";

export function routerToolbox(state: State): RouterToolbox {
  return {
    senderHistory(address) {
      const norm = normalizeAddress(address);
      return state.messages
        .filter((m) => normalizeAddress(m.fromAddress) === norm)
        .slice(-10)
        .map((m) => ({ receivedAt: m.receivedAt, subject: m.subject, status: m.status, route: m.decision.final }));
    },
    checkReported(values) {
      const reported = new Set<string>();
      for (const r of state.bankReports) {
        for (const v of [...r.ibans, ...r.urls]) reported.add(v.toLowerCase().replace(/\s/g, ""));
      }
      return values.map((value) => ({ value, reported: reported.has(value.toLowerCase().replace(/\s/g, "")) }));
    },
  };
}

async function decideWithRetry(agent: RouterAgent, ...args: Parameters<RouterAgent["decide"]>): Promise<AgentDecision> {
  try {
    return await agent.decide(...args);
  } catch (first) {
    // One retry (PLAN.md §2 "Odporność modelu"); a refusal is not retried.
    if (first instanceof Error && "kind" in first && (first as { kind: string }).kind === "refusal") throw first;
    return await agent.decide(...args);
  }
}

export async function routeInbound(input: InboundInput, agent: RouterAgent = getRouterAgent()): Promise<Message> {
  const state = getState();
  const identity = resolveSender(state.contacts, input.fromAddress, input.fromName);
  const signals = computeSignals(input);

  let agentDecision: AgentDecision | undefined;
  let agentError: string | undefined;
  try {
    agentDecision = await decideWithRetry(
      agent,
      {
        ...input,
        senderTrusted: identity.trusted,
        contact: identity.contact
          ? { name: identity.contact.name, relation: identity.contact.relation, kind: identity.contact.kind }
          : undefined,
        signals: signals.list,
        urls: signals.urls,
        ibans: signals.ibans,
        phones: signals.phones,
        memory: senderMemory(state, input.fromAddress),
      },
      routerToolbox(state),
    );
  } catch (err) {
    agentError = err instanceof Error ? err.message : String(err);
  }

  // Fail safe: no decision means hold.
  const agentRoute = agentDecision?.route ?? "hold";
  const guard = applyGuards(agentRoute, { senderTrusted: identity.trusted, signals });

  const decision: Decision = {
    agent: agentDecision ? agentDecision.route : "error",
    reason: agentDecision?.reason ?? `Wnusio nie zdążył ocenić wiadomości (${agentError}). Wstrzymana dla bezpieczeństwa.`,
    summaryForCaregiver: agentDecision?.summaryForCaregiver ?? "",
    overriddenBy: guard.overriddenBy,
    overrideReason: guard.overriddenBy
      ? `Wnusio chciał dostarczyć. Zasada ${guard.overriddenBy} wstrzymała: ${guard.reason}.`
      : undefined,
    final: guard.final,
    signals: signals.list,
  };

  const message: Message = {
    id: nextId(state, "msg"),
    channel: input.channel,
    fromAddress: input.fromAddress,
    fromName: input.fromName,
    subject: input.subject,
    body: input.body,
    receivedAt: now(),
    senderTrusted: identity.trusted,
    senderContactId: identity.contact?.id,
    status: statusFor(guard.final),
    decision,
  };
  state.messages.push(message);

  audit(state, {
    actor: "router-agent",
    action: `route:${decision.agent}`,
    allowed: true,
    detail: `${message.id} od ${input.fromAddress}${identity.matchedBy === "display_name" ? " (zaufany po nazwie!)" : ""}`,
  });
  if (guard.overriddenBy) {
    audit(state, {
      actor: "guard",
      action: "override:deliver->hold",
      allowed: false,
      safeguard: guard.overriddenBy,
      detail: `${message.id}: ${guard.reason}`,
    });
  }
  return message;
}
