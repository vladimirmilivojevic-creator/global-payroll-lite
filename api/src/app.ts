import cors from "cors";
import express, { type Express, type RequestHandler } from "express";
import * as helmetPackage from "helmet";
import { requireAuth } from "./auth.js";
import { loadConfig, type Config } from "./config.js";
import { dbFromConfig, type Db } from "./db.js";
import { errorHandler, HttpError } from "./errors.js";
import { migrate } from "./migrations.js";
import { adminRouter, metaRouter } from "./routes/admin.js";
import { authRouter } from "./routes/auth.js";
import { invoicesRouter } from "./routes/invoices.js";
import { portalRouter } from "./routes/portal.js";
import { runsRouter } from "./routes/runs.js";
import { workersRouter } from "./routes/workers.js";
import { seedIfEmpty } from "./seed.js";

// helmet ships separate ESM and CommonJS builds. Depending on how the importing file is compiled
// (Vercel type-checks it differently from tsc), `.default` is either the factory or the CommonJS
// module object whose own `.default` is the factory. Accept both.
type HelmetFactory = () => RequestHandler;
const helmetExport = (helmetPackage as unknown as { default: HelmetFactory | { default: HelmetFactory } })
  .default;
const helmet: HelmetFactory = typeof helmetExport === "function" ? helmetExport : helmetExport.default;

export function createApp(db: Db, config: Config): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins,
      allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
      exposedHeaders: ["Idempotent-Replayed"],
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  // Migrate and seed once per process (one cold start on serverless), before the first request.
  let ready: Promise<void> | undefined;
  app.use(async (_req, _res, next) => {
    ready ??= migrate(db)
      .then(() => seedIfEmpty(db, config.BCRYPT_ROUNDS))
      .then(() => undefined);
    try {
      await ready;
      next();
    } catch (error) {
      ready = undefined; // try again on the next request
      next(error);
    }
  });

  app.get("/", (_req, res) => {
    res.json({ name: "Global Payroll Lite API", health: "/health", docs: "see README" });
  });

  app.get("/health", async (_req, res) => {
    await db.query("SELECT 1");
    res.json({ status: "ok", database: "ok" });
  });

  // Public routes first; everything after requireAuth needs a valid token.
  app.use(authRouter(db, config));
  app.use(metaRouter(config));
  app.use(requireAuth(config.JWT_SECRET));
  app.use(adminRouter(db, config));
  app.use(workersRouter(db));
  app.use(invoicesRouter(db));
  app.use(runsRouter(db));
  app.use(portalRouter(db));

  app.use((_req, _res, next) => next(new HttpError(404, "Not found")));
  app.use(errorHandler);
  return app;
}

// Vercel runs this file as a serverless function and uses the default export.
const config = loadConfig();
export default createApp(dbFromConfig(config), config);
