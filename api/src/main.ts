import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { dbFromConfig } from "./db.js";
import { migrate } from "./migrations.js";
import { seedIfEmpty } from "./seed.js";

/** Long-running server for local development and Docker. On Vercel, app.ts is used directly. */
const config = loadConfig();
const db = dbFromConfig(config);

const applied = await migrate(db);
const seeded = await seedIfEmpty(db, config.BCRYPT_ROUNDS);
const database = config.DATABASE_URL ? "PostgreSQL" : `PGlite (${config.PGLITE_DIR || "in-memory"})`;
console.log(`Database: ${database}; migrations applied: ${applied.length}; demo data seeded: ${seeded}`);

const server = createApp(db, config).listen(config.PORT, () => {
  console.log(`Global Payroll Lite API listening on http://localhost:${config.PORT}`);
});

const shutdown = () => {
  server.close(() => void db.close().then(() => process.exit(0)));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
