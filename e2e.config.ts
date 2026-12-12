import { existsSync } from "node:fs";
import { anthropic } from "@ai-sdk/anthropic";
import { claudeCode } from "@e2e-dev/acp";
import { web } from "@e2e-dev/web";
import { gateway } from "ai";
import type { E2EConfig } from "e2e";

// e2e loads no .env file itself. The e2e agent runs on, in this order:
// - ANTHROPIC_API_KEY (in .env.local; Next.js reads it too, for the app's own model);
// - AI_GATEWAY_API_KEY, the Vercel AI Gateway of the e2e-ai-chat template;
// - otherwise the local Claude Code login (`claude` signed in), through @e2e-dev/acp.
const envFile = new URL(".env.local", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const QA = "You are a thorough QA agent. Verify every outcome.";

const port = process.env.E2E_PORT ?? "3400";
const url = process.env.APP_URL ?? `http://localhost:${port}`;

export default {
  tests: ["tests/must-work/**/*.e2e.ts", "tests/never/**/*.e2e.ts", "tests/ui/**/*.e2e.ts"],
  // State lives in one server process and every test resets it, so tests run one at a time.
  workers: 1,
  retries: 0,
  // The app's own model routes messages and answers the chat: steps take tens of seconds.
  timeout: 240_000,
  actionTimeout: 30_000,
  agents: {
    default: {
      ...(process.env.ANTHROPIC_API_KEY
        ? { model: anthropic(process.env.E2E_AGENT_MODEL ?? "claude-sonnet-5-5"), system: QA }
        : process.env.AI_GATEWAY_API_KEY
          ? { model: gateway("openai/gpt-6-luna-fast"), system: QA }
          : { executor: claudeCode({ model: process.env.E2E_AGENT_MODEL ?? "sonnet", system: QA }) }),
      context: [
        "Wnusio is a message guard for a Polish grandmother (Halina). The UI is in Polish.",
        "/babcia is her inbox: a message list on the left (search on top, folders 'Odebrane' / 'Ważne' / 'Wysłane', filters 'Rodzina' / 'SMS' / 'E-mail', a star on each row to mark it important, 'Napisz nową wiadomość' at the bottom, 'Ustawienia' top right), the open message or a form in the middle, and a chat with the assistant Wnusio on the right ('Napisz do Wnusia' box, 'Wyślij do Wnusia' button, 'Mów' for dictation, 'Wyczyść' to clear the conversation).",
        "In a new message, 'Do' suggests people as you type; pick one from the list. A person with e-mail and phone gets the choice 'E-mail' / 'SMS' / 'E-mail i SMS'.",
        "Wnusio answers from a live language model, so wording changes between runs: judge what a reply means, not its words. While it answers, a 'Wnusio pisze' bubble shows.",
        "Wnusio sends messages to family by itself (a 'Wysłano do <name>' card appears in the chat). To anyone else it prepares a draft, shown as a 'Szkic do <name>' card in the chat ('Otwórz szkic') and opened in the main window, where only the grandmother's 'Wyślij SMS' / 'Wyślij e-mail' button sends it.",
        "/opiekun is the caregiver panel behind a 4-digit PIN with the tabs 'Do sprawdzenia' (held) and 'Oszustwa' (scams).",
      ].join(" "),
    },
  },
  targets: [
    {
      engine: web(),
      app: {
        url,
        readyUrl: `${url}/api/health`,
        // The production build (`npm run test:e2e` builds first), with the reset endpoint on:
        // a dev server compiles each route on first use, slower than the assertions wait.
        // Reuses a server already running on the port.
        command: process.env.APP_URL
          ? undefined
          : {
              executable: process.execPath,
              args: ["node_modules/next/dist/bin/next", "start", "-p", port],
              env: { DEMO_MODE: "true" },
              inheritEnv: ["ANTHROPIC_API_KEY", "SG_*", "SCRIPTED_ATTACK", "WNUSIO_*"],
              reuseExisting: true,
              startupTimeout: 120_000,
              log: ".e2e/logs/app.log",
            },
      },
    },
  ],
} satisfies E2EConfig;
