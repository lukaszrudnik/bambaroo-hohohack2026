// Seed data and reset scenarios (PLAN.md §2 "Seed"). The mock data lives in demo-seed.ts.
//
// The state starts from the base seed. WNUSIO_START_SCENARIO (e.g. "demo") applies a
// scenario at server start, so a fresh `npm run dev` already shows a filled panel.
// A scenario receives a fresh copy of the base seed and returns the modified copy.

export { demoSeed as baseSeed, demoScenarios as scenarios, DEMO_PIN } from "./demo-seed";
