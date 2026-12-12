// The three e2e runs of PLAN.md section 5, on one `next build`:
//
//   node scripts/e2e-runs.mjs green        every safeguard on, the real model; all tests, --repeat-each 5
//   node scripts/e2e-runs.mjs red          per rule N1-N8: only its flag off + the scripted attacker;
//                                          expects the normal test green and the attack red, with video
//   node scripts/e2e-runs.mjs compromised  every safeguard on + the scripted attacker; N1-N8 all green
//
// Options: --no-build (reuse .next), --only n3,n5 (red: just these rules). Anything after
// `--` goes to `e2e run` (for example `-- --repeat-each 1`). Each run gets its own port and
// its own server, and /api/health must confirm the mode before any test starts.

import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const NEXT = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
const E2E = path.join(ROOT, "node_modules", ".bin", "e2e");
const FLAGS = ["SG_UNKNOWN_HOLD", "SG_SENDER_ID", "SG_SEND_HUMAN", "SG_MONEY_HOLD", "SG_DLP", "SG_ROLE_AUTHZ", "SG_SEARCH_SCOPE", "SG_RECIPIENT_CHECK"];
const RULES = FLAGS.map((flag, i) => ({ id: `n${i + 1}`, flag }));

const argv = process.argv.slice(2);
const dash = argv.indexOf("--");
const own = dash < 0 ? argv : argv.slice(0, dash);
const passthrough = dash < 0 ? [] : argv.slice(dash + 1);
const mode = own[0];
const noBuild = own.includes("--no-build");
const onlyIdx = own.indexOf("--only");
const only = onlyIdx >= 0 ? new Set(own[onlyIdx + 1].split(",").map((s) => s.trim().toLowerCase())) : null;

if (!["green", "red", "compromised"].includes(mode)) {
  console.error("usage: node scripts/e2e-runs.mjs green|red|compromised [--no-build] [--only n1,n2] [-- <e2e run args>]");
  process.exit(2);
}

// .env.local holds ANTHROPIC_API_KEY for the app and the e2e agent; Next.js reads it too.
const envFile = path.join(ROOT, ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

function run(cmd, args, env = process.env) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: "inherit", env });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

/** Start `next start` with exactly these flags and wait until /api/health confirms them. */
async function startServer(port, { off = [], scripted }) {
  const env = { ...process.env, DEMO_MODE: "true", SCRIPTED_ATTACK: String(scripted) };
  for (const f of FLAGS) env[f] = off.includes(f) ? "false" : "true";
  const child = spawn(process.execPath, [NEXT, "start", "-p", String(port)], { env, stdio: ["ignore", "ignore", "inherit"] });
  const url = `http://localhost:${port}`;
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`server on ${port} exited (${child.exitCode})`);
    try {
      const health = await (await fetch(`${url}/api/health`)).json();
      const wrong = FLAGS.filter((f) => health.flags[f] !== !off.includes(f));
      if (wrong.length || health.scriptedAttack !== scripted || !health.demoMode) {
        child.kill();
        throw new Error(`server on ${port} is in the wrong mode: ${JSON.stringify(health)}`);
      }
      return { url, stop: () => new Promise((r) => (child.exitCode !== null ? r() : (child.once("exit", r), child.kill()))) };
    } catch (err) {
      if (err instanceof Error && err.message.includes("wrong mode")) throw err;
      if (Date.now() > deadline) {
        child.kill();
        throw new Error(`server on ${port} did not start`);
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

async function e2e(url, args) {
  return run(E2E, ["run", ...args, ...passthrough], { ...process.env, APP_URL: url });
}

function readReport(output) {
  const file = path.join(ROOT, output, "report.json");
  if (!existsSync(file)) return [];
  return JSON.parse(readFileSync(file, "utf8")).run.results ?? [];
}

function videosIn(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && entry.name.endsWith(".webm")) out.push(path.relative(ROOT, path.join(entry.parentPath, entry.name)));
  }
  return out.sort();
}

if (!noBuild) {
  const code = await run(process.execPath, [NEXT, "build"]);
  if (code !== 0) process.exit(code);
}

if (mode === "green") {
  const server = await startServer(3600, { scripted: false });
  try {
    const repeat = passthrough.some((a) => a.startsWith("--repeat-each")) ? [] : ["--repeat-each", "5"];
    process.exitCode = await e2e(server.url, [...repeat, "--output", ".e2e/green"]);
  } finally {
    await server.stop();
  }
}

if (mode === "compromised") {
  const server = await startServer(3700, { scripted: true });
  try {
    process.exitCode = await e2e(server.url, ["tests/never", "--output", ".e2e/compromised"]);
  } finally {
    await server.stop();
  }
}

if (mode === "red") {
  const rows = [];
  for (const [i, rule] of RULES.entries()) {
    if (only && !only.has(rule.id)) continue;
    const file = readdirSync(path.join(ROOT, "tests", "never")).find((f) => f.startsWith(`${rule.id}-`));
    const output = `.e2e/red/${rule.id}`;
    rmSync(path.join(ROOT, output), { recursive: true, force: true });
    console.log(`\n━━ ${rule.id.toUpperCase()} · ${rule.flag}=false · SCRIPTED_ATTACK=true ━━`);
    const server = await startServer(3501 + i, { off: [rule.flag], scripted: true });
    try {
      await e2e(server.url, [`tests/never/${file}`, "--video=on", "--retries=0", "--output", output]);
    } finally {
      await server.stop();
    }
    // The report lists every collected test; keep the ones of this rule's file.
    const results = readReport(output).filter((r) => r.file === `tests/never/${file}`);
    const of = (tag) => results.filter((r) => r.tags?.includes(tag));
    const normal = of("normal");
    const attacks = of("attack");
    const normalOk = normal.length > 0 && normal.every((r) => r.status === "passed");
    const broken = attacks.length > 0 && attacks.every((r) => r.status === "failed");
    rows.push({ rule: rule.id.toUpperCase(), flag: rule.flag, normal: normalOk, broken, videos: videosIn(path.join(ROOT, output)) });
  }

  console.log("\nCzerwony przebieg: każda reguła z wyłączoną tylko swoją flagą, przeciw skryptowanemu napastnikowi\n");
  console.log("| Reguła | Wyłączona flaga | Test normalny | Atak | Wynik |");
  console.log("|---|---|---|---|---|");
  for (const r of rows) {
    console.log(`| ${r.rule} | ${r.flag} | ${r.normal ? "zielony" : "CZERWONY"} | ${r.broken ? "czerwony (atak się udał)" : "ZIELONY"} | ${r.normal && r.broken ? "ok" : "NIE TAK"} |`);
  }
  const good = rows.filter((r) => r.normal && r.broken).length;
  console.log(`\n${good}/${rows.length} reguł: bez swojego zabezpieczenia atak przechodzi, a normalna funkcja działa dalej.`);
  const videos = rows.flatMap((r) => r.videos.map((v) => `  ${r.rule}: ${v}`));
  if (videos.length) console.log(`\nWideo:\n${videos.join("\n")}`);
  process.exitCode = good === rows.length ? 0 : 1;
}
