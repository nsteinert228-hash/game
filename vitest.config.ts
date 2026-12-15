import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/pipeline/**/*.test.ts", "tests/integration/**/*.test.ts"],
    environment: "node",
    // Pipeline and integration tests share one Postgres database.
    fileParallelism: false,
    setupFiles: ["tests/setup-env.ts"],
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
