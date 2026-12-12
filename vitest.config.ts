import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
    // The store is a single in-memory object on globalThis: run files one after another.
    fileParallelism: false,
  },
});
