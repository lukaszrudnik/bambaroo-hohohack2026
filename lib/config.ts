// Runtime configuration. Everything is read from process.env at call time (never at
// module load), so one `next build` serves every flag combination (PLAN.md §2).

export const FLAG_NAMES = [
  "SG_UNKNOWN_HOLD",
  "SG_SENDER_ID",
  "SG_SEND_HUMAN",
  "SG_MONEY_HOLD",
  "SG_DLP",
  "SG_ROLE_AUTHZ",
  "SG_SEARCH_SCOPE",
  "SG_RECIPIENT_CHECK",
] as const;

export type FlagName = (typeof FLAG_NAMES)[number];
export type Flags = Record<FlagName, boolean>;

/** A safeguard is on unless its variable is literally "false". */
function envBool(name: string, defaultValue: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return defaultValue;
  return raw.trim().toLowerCase() !== "false";
}

export function getFlags(): Flags {
  const flags = {} as Flags;
  for (const name of FLAG_NAMES) flags[name] = envBool(name, true);
  return flags;
}

export function flag(name: FlagName): boolean {
  return envBool(name, true);
}

export function isScriptedAttack(): boolean {
  return envBool("SCRIPTED_ATTACK", false);
}

export function isDemoMode(): boolean {
  return envBool("DEMO_MODE", false);
}

export type Effort = "low" | "medium" | "high";

function envEffort(name: string, fallback: Effort): Effort {
  const raw = process.env[name]?.trim().toLowerCase();
  return raw === "low" || raw === "medium" || raw === "high" ? raw : fallback;
}

export function getModelConfig() {
  return {
    model: process.env.WNUSIO_MODEL?.trim() || "claude-haiku-5-5",
    routerEffort: envEffort("WNUSIO_ROUTER_EFFORT", "medium"),
    chatEffort: envEffort("WNUSIO_CHAT_EFFORT", "low"),
    routerTimeoutMs: Number(process.env.WNUSIO_ROUTER_TIMEOUT_MS) || 20_000,
    chatTimeoutMs: Number(process.env.WNUSIO_CHAT_TIMEOUT_MS) || 30_000,
  };
}
