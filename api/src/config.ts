import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Postgres connection string. Without it the API runs on an in-process PGlite database. */
  DATABASE_URL: z.string().optional(),
  /** Folder for PGlite data; empty means in-memory. */
  PGLITE_DIR: z.string().optional(),
  JWT_SECRET: z.string().min(16).default("dev-only-secret-change-me"),
  /** Comma-separated list of browser origins allowed to call the API. */
  CORS_ORIGINS: z.string().default("http://localhost:5173,http://localhost:4173"),
  /** Enables the "Reset demo data" endpoint. */
  DEMO_MODE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(14).default(10),
});

export type Config = z.infer<typeof envSchema> & { corsOrigins: string[] };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.parse(env);
  if (parsed.NODE_ENV === "production" && parsed.JWT_SECRET === "dev-only-secret-change-me") {
    throw new Error("JWT_SECRET must be set in production");
  }
  const corsOrigins = parsed.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  return { ...parsed, corsOrigins };
}
