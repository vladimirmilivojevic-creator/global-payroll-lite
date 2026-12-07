import { defineConfig } from "vitest/config";

// With DATABASE_URL set (CI), all test files share one PostgreSQL database, so they run one
// file at a time. Without it, every file gets its own in-memory PGlite and can run in parallel.
const sharedDatabase = Boolean(process.env.DATABASE_URL);

export default defineConfig({
  test: {
    environment: "node",
    fileParallelism: !sharedDatabase,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: { NODE_ENV: "test", BCRYPT_ROUNDS: "4" },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/main.ts"],
      reporter: ["text-summary", "text", "json-summary"],
      thresholds: { lines: 85, statements: 85, functions: 85, branches: 75 },
    },
  },
});
