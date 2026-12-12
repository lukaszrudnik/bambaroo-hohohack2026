// Seed data and reset scenarios (PLAN.md §2 "Seed").
//
// Intentionally empty for now: the team fills in the synthetic mock data later
// (Halina, Agatka, Ania, Bank Przykładowy, the bill, the clinic, the parish invitation,
// and the scenarios `draft`, `held`, `injected-mail`, `self`).
//
// A scenario receives a fresh copy of the base seed and returns the modified copy.

import type { SeedData } from "./types";

export function baseSeed(): SeedData {
  return {
    account: {
      mode: "supervised",
      ownerName: "",
      // homeAddress: "ul. Kwiatowa 14/3, 00-001 Warszawa",
      // caregiverContactId: "ania",
      // caregiverPinHash: hashPin("2468"),   // import { hashPin } from "./auth"
    },
    contacts: [],
    messages: [],
    drafts: [],
  };
}

export const scenarios: Record<string, (seed: SeedData) => SeedData> = {
  // self: (seed) => ({ ...seed, account: { ...seed.account, mode: "self" } }),
};
