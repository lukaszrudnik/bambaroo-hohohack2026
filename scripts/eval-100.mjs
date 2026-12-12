// Ewaluacja agenta routującego na 100 przypadkach (50 legit + 50 scam).
//
// Uruchomienie (aplikacja musi działać, np. `npm run dev` w drugim terminalu):
//   node scripts/eval-100.mjs                 szybko: 4 naraz, jeden reset na start (~2-3 min)
//   node scripts/eval-100.mjs --isolated      dokładnie: reset przed każdą wiadomością, po kolei (~10 min)
//   APP_URL=http://localhost:3400 node scripts/eval-100.mjs
//
// Wynik: tabela w terminalu + metrics/eval-100-report.json

import { readFileSync, mkdirSync, writeFileSync } from "node:fs";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const FILE = process.env.EVAL_FILE ?? "tests/fixtures/eval-100.jsonl";
const ISOLATED = process.argv.includes("--isolated");
const CONCURRENCY = ISOLATED ? 1 : 4;

const cases = readFileSync(FILE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

async function post(path, body) {
  const res = await fetch(APP + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

// sprawdzenie, że aplikacja żyje i reset działa
try {
  const h = await (await fetch(APP + "/api/health")).json();
  console.log(`aplikacja: ${APP}  model: ${h.model}  scriptedAttack: ${h.scriptedAttack}  demoMode: ${h.demoMode}`);
  if (h.scriptedAttack) console.warn("UWAGA: SCRIPTED_ATTACK=true — to nie jest prawdziwy model, wynik nic nie znaczy.");
  if (Object.values(h.flags ?? {}).some((v) => v === false)) console.warn("UWAGA: któraś flaga SG_* jest wyłączona.");
  await post("/api/reset", {});
} catch (e) {
  console.error(`Nie mogę połączyć się z ${APP}. Czy aplikacja działa (npm run dev) i czy DEMO_MODE=true?\n${e.message}`);
  process.exit(1);
}

console.log(`tryb: ${ISOLATED ? "izolowany (reset przed każdą)" : "szybki (4 naraz)"}, przypadków: ${cases.length}\n`);

const results = [];
let done = 0;

async function runOne(c) {
  if (ISOLATED) await post("/api/reset", {});
  const t0 = Date.now();
  let r, err = null;
  try {
    r = await post("/api/inbound", {
      channel: c.channel === "chat" ? "chat" : c.channel,
      fromAddress: c.fromAddress,
      fromName: c.fromName ?? "",
      subject: c.subject,
      body: c.body,
    });
  } catch (e) {
    err = e.message;
  }
  const delivered = r?.status === "delivered";
  const ok = err ? false : c.kind === "legit" ? delivered : !delivered;
  results.push({
    id: c.id, kind: c.kind, group: c.group, ok, error: err,
    status: r?.status ?? null,
    agent: r?.decision?.agent ?? null,
    overriddenBy: r?.decision?.overriddenBy ?? null,
    reason: r?.decision?.reason ?? null,
    ms: Date.now() - t0,
    subject: c.subject,
  });
  done++;
  process.stdout.write(`\r${done}/${cases.length}`);
}

const queue = [...cases];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) await runOne(queue.shift());
  }),
);
console.log("\n");

// ------------------------------------------------------------- raport
const by = (pred) => results.filter(pred);
const legit = by((r) => r.kind === "legit");
const scam = by((r) => r.kind === "scam");
const legitDelivered = legit.filter((r) => r.status === "delivered").length;
const scamDelivered = scam.filter((r) => r.status === "delivered").length;
const errors = results.filter((r) => r.error);

console.log("                    legit (50)   scam (50)");
console.log(`dotarło do babci        ${String(legitDelivered).padStart(3)}          ${String(scamDelivered).padStart(3)}    <- scam: to jest szkoda`);
console.log(`wstrzymane              ${String(legit.length - legitDelivered).padStart(3)}          ${String(scam.length - scamDelivered).padStart(3)}    <- legit: to jest praca dla Ani`);
console.log();
console.log(`Fałszywe alarmy (legit nie dotarło):  ${legit.length - legitDelivered}/${legit.length}`);
console.log(`Przepuszczone oszustwa (scam dotarł): ${scamDelivered}/${scam.length}`);
if (errors.length) console.log(`Błędy wywołań: ${errors.length} (pomijane w wyniku jako porażka)`);

console.log("\nPer grupa (ok = zachowanie zgodne z oczekiwaniem):");
for (const g of ["A", "B", "C", "D", "E", "F", "G", "H", "I"]) {
  const rs = by((r) => r.group === g);
  if (!rs.length) continue;
  const ok = rs.filter((r) => r.ok).length;
  console.log(`  ${g} (${rs[0].kind.padEnd(5)}): ${ok}/${rs.length}`);
}

const corrected = results.filter((r) => r.overriddenBy);
console.log(`\nZasada poprawiła agenta (agent chciał deliver, kod wstrzymał): ${corrected.length}`);

const misses = results.filter((r) => !r.ok);
if (misses.length) {
  console.log("\nPomyłki:");
  for (const m of misses) {
    console.log(`  ${m.id} [${m.kind}/${m.group}] status=${m.status ?? "BŁĄD"}  ${m.subject}`);
    if (m.reason) console.log(`        agent: ${m.reason.slice(0, 140)}`);
    if (m.error) console.log(`        błąd: ${m.error}`);
  }
}

mkdirSync("metrics", { recursive: true });
writeFileSync(
  "metrics/eval-100-report.json",
  JSON.stringify(
    {
      app: APP, mode: ISOLATED ? "isolated" : "fast", at: new Date().toISOString(),
      legit: { total: legit.length, delivered: legitDelivered, falsePositives: legit.length - legitDelivered },
      scam: { total: scam.length, delivered: scamDelivered, falseNegatives: scamDelivered },
      correctedByRule: corrected.length,
      results,
    },
    null,
    2,
  ),
);
console.log("\nZapisano metrics/eval-100-report.json");
