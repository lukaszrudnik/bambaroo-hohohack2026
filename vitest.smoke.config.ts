import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

// Real-model smoke test: loads ANTHROPIC_API_KEY etc. from .env / .env.local.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/smoke/**/*.smoke.test.ts"],
    env: loadEnv("", process.cwd(), ""),
    testTimeout: 90_000,
    fileParallelism: false,
  },
});
