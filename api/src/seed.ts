import { audit } from "./audit.js";
import { hashPassword } from "./auth.js";
import { addMonths, formatDate, periodOf } from "./domain/calendar.js";
import { requiredDocuments, type CountryCode, type WorkerType } from "./domain/countries.js";
import { hoursTimesRate, toMinor } from "./domain/money.js";
import type { Db, Queryable } from "./db.js";
import { approveRun, createRun, payOutRun, submitRun } from "./services/payroll.js";

/**
 * Deterministic demo data for "Alpine Robotics GmbH", an Innsbruck company with a team in six
 * countries. Dates are relative to today, so the demo always has three paid months of history
 * and a current month that is ready to run.
 */

export const DEMO_PASSWORD = "demo1234";

export const DEMO_USERS = {
  admin: { email: "maja.huber@alpine-robotics.example", name: "Maja Huber", role: "payroll_admin" },
  approver: { email: "daniel.weiss@alpine-robotics.example", name: "Daniel Weiss", role: "finance_approver" },
  contractor: { email: "ana.kowalska@example.com", name: "Ana Kowalska", role: "contractor" },
} as const;

interface DemoWorker {
  key: string;
  name: string;
  email: string;
  country: CountryCode;
  type: WorkerType;
  title: string;
  contract: "employment" | "fixed_rate" | "pay_as_you_go";
  currency: string;
  rate: string;
  notice: number;
  /** Months before the current month when the contract started (0 = new hire this month). */
  startedMonthsAgo: number;
  /** Day of the current month when the contract ends (notice already given). */
  endsOnDay?: number;
  missingDocuments?: string[];
  /** Monthly hours for pay-as-you-go contractors: [3 months ago, 2 ago, 1 ago, this month]. */
  hours?: number[];
}

const WORKERS: DemoWorker[] = [
  {
    key: "lena",
    name: "Lena Gruber",
    email: "lena.gruber@alpine-robotics.example",
    country: "AT",
    type: "employee",
    title: "Senior Software Engineer",
    contract: "employment",
    currency: "EUR",
    rate: "5600.00",
    notice: 42,
    startedMonthsAgo: 6,
  },
  {
    key: "jonas",
    name: "Jonas Becker",
    email: "jonas.becker@alpine-robotics.example",
    country: "DE",
    type: "employee",
    title: "Product Designer",
    contract: "employment",
    currency: "EUR",
    rate: "4900.00",
    notice: 28,
    startedMonthsAgo: 6,
    endsOnDay: 15,
  },
  {
    key: "ana",
    name: "Ana Kowalska",
    email: "ana.kowalska@example.com",
    country: "PL",
    type: "contractor",
    title: "Frontend Developer",
    contract: "pay_as_you_go",
    currency: "EUR",
    rate: "48.00",
    notice: 14,
    startedMonthsAgo: 6,
    hours: [152, 160, 144, 156],
  },
  {
    key: "jelena",
    name: "Jelena Ilic",
    email: "jelena.ilic@example.com",
    country: "RS",
    type: "contractor",
    title: "QA Engineer",
    contract: "fixed_rate",
    currency: "EUR",
    rate: "3400.00",
    notice: 14,
    startedMonthsAgo: 6,
  },
  {
    key: "oliver",
    name: "Oliver Bennett",
    email: "oliver.bennett@alpine-robotics.example",
    country: "GB",
    type: "employee",
    title: "Customer Support Lead",
    contract: "employment",
    currency: "GBP",
    rate: "3950.00",
    notice: 7,
    startedMonthsAgo: 6,
  },
  {
    key: "sophie",
    name: "Sophie Clarke",
    email: "sophie.clarke@example.com",
    country: "GB",
    type: "contractor",
    title: "Data Analyst",
    contract: "pay_as_you_go",
    currency: "GBP",
    rate: "52.00",
    notice: 7,
    startedMonthsAgo: 6,
    hours: [96, 104, 88, 120],
  },
  {
    key: "lucas",
    name: "Lucas Almeida",
    email: "lucas.almeida@example.com",
    country: "BR",
    type: "contractor",
    title: "Mobile Developer",
    contract: "fixed_rate",
    currency: "USD",
    rate: "4200.00",
    notice: 30,
    startedMonthsAgo: 6,
  },
  {
    key: "gabriel",
    name: "Gabriel Souza",
    email: "gabriel.souza@alpine-robotics.example",
    country: "BR",
    type: "employee",
    title: "DevOps Engineer",
    contract: "employment",
    currency: "BRL",
    rate: "21000.00",
    notice: 30,
    startedMonthsAgo: 6,
  },
  {
    key: "katarzyna",
    name: "Katarzyna Nowak",
    email: "katarzyna.nowak@alpine-robotics.example",
    country: "PL",
    type: "employee",
    title: "QA Lead",
    contract: "employment",
    currency: "PLN",
    rate: "15800.00",
    notice: 30,
    startedMonthsAgo: 0,
    missingDocuments: ["pesel"],
  },
  {
    key: "marko",
    name: "Marko Petrovic",
    email: "marko.petrovic@alpine-robotics.example",
    country: "RS",
    type: "employee",
    title: "Backend Engineer",
    contract: "employment",
    currency: "RSD",
    rate: "430000.00",
    notice: 8,
    startedMonthsAgo: 0,
  },
];

/** 1 EUR = x units. Demo snapshot values, not market data. Index: [3 months ago, 2, 1, now]. */
const FX_HISTORY: Record<string, string[]> = {
  EUR: ["1.000000", "1.000000", "1.000000", "1.000000"],
  USD: ["1.092000", "1.087000", "1.081000", "1.085000"],
  GBP: ["0.851000", "0.847000", "0.844000", "0.846000"],
  PLN: ["4.310000", "4.290000", "4.275000", "4.270000"],
  RSD: ["117.200000", "117.150000", "117.100000", "117.120000"],
  BRL: ["6.050000", "6.110000", "6.080000", "6.120000"],
};

const HISTORY_CURRENCIES = ["EUR", "GBP", "USD", "BRL"];

export async function seedDemoData(tx: Queryable, options: { bcryptRounds: number; today?: Date }) {
  const now = options.today ?? new Date();
  const currentPeriod = periodOf(formatDate(now));
  const periodAgo = (months: number) => addMonths(currentPeriod, -months);

  const passwordHash = await hashPassword(DEMO_PASSWORD, options.bcryptRounds);
  const insertUser = async (u: { email: string; name: string; role: string }, workerId: number | null) => {
    const [row] = await tx.query<{ id: number }>(
      "INSERT INTO users (email, full_name, role, password_hash, worker_id) VALUES ($1, $2, $3, $4, $5) RETURNING id",
      [u.email, u.name, u.role, passwordHash, workerId],
    );
    return row.id;
  };
  const adminId = await insertUser(DEMO_USERS.admin, null);
  const approverId = await insertUser(DEMO_USERS.approver, null);

  const contracts = new Map<string, { id: number; worker: DemoWorker }>();
  for (const w of WORKERS) {
    const [worker] = await tx.query<{ id: number }>(
      `INSERT INTO workers (full_name, email, country_code, worker_type, job_title)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [w.name, w.email, w.country, w.type, w.title],
    );
    const endDate = w.endsOnDay ? `${currentPeriod}-${String(w.endsOnDay).padStart(2, "0")}` : null;
    const [contract] = await tx.query<{ id: number }>(
      `INSERT INTO contracts (worker_id, contract_type, currency, rate_minor, start_date, end_date, notice_period_days)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        worker.id,
        w.contract,
        w.currency,
        toMinor(w.rate),
        `${periodAgo(w.startedMonthsAgo)}-01`,
        endDate,
        w.notice,
      ],
    );
    contracts.set(w.key, { id: contract.id, worker: w });
    for (const kind of requiredDocuments(w.country, w.type)) {
      if (w.missingDocuments?.includes(kind)) continue;
      await tx.query("INSERT INTO worker_documents (worker_id, kind) VALUES ($1, $2)", [worker.id, kind]);
    }
    if (w.key === "ana") await insertUser(DEMO_USERS.contractor, worker.id);
  }

  const setRates = async (index: number, asOf: string) => {
    for (const [currency, rates] of Object.entries(FX_HISTORY)) {
      await tx.query(
        `INSERT INTO fx_rates (currency, per_eur, as_of) VALUES ($1, $2, $3)
         ON CONFLICT (currency) DO UPDATE SET per_eur = EXCLUDED.per_eur, as_of = EXCLUDED.as_of`,
        [currency, rates[index], asOf],
      );
    }
  };

  const addInvoice = async (key: string, period: string, monthIndex: number, status: string) => {
    const { id: contractId, worker } = contracts.get(key)!;
    const hours = worker.hours?.[monthIndex] ?? null;
    const amount = hours === null ? toMinor(worker.rate) : hoursTimesRate(hours, toMinor(worker.rate));
    const description = hours === null ? `Monthly fee ${period}` : `${hours} hours, ${period}`;
    const reviewed = status === "approved";
    await tx.query(
      `INSERT INTO invoices (contract_id, period, description, hours, amount_minor, currency, status, reviewed_by, reviewed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        contractId,
        period,
        description,
        hours,
        amount,
        worker.currency,
        status,
        reviewed ? adminId : null,
        reviewed ? now : null,
      ],
    );
  };

  // Three months of history, each paid through the same lifecycle the API uses.
  const contractorKeys = WORKERS.filter((w) => w.type === "contractor").map((w) => w.key);
  for (const monthsAgo of [3, 2, 1]) {
    const period = periodAgo(monthsAgo);
    const index = 3 - monthsAgo;
    await setRates(index, `${period}-01`);
    for (const key of contractorKeys) await addInvoice(key, period, index, "approved");
    for (const currency of HISTORY_CURRENCIES) {
      const runId = await createRun(tx, adminId, period, currency);
      await submitRun(tx, adminId, runId);
      await approveRun(tx, approverId, runId);
      await payOutRun(tx, adminId, runId, `seed-${period}-${currency}`);
    }
  }

  // Current month: rates for today, three approved invoices and one waiting for review.
  await setRates(3, formatDate(now));
  for (const key of ["jelena", "sophie", "lucas"]) await addInvoice(key, currentPeriod, 3, "approved");
  await addInvoice("ana", currentPeriod, 3, "submitted");

  await audit(tx, adminId, "demo.seeded", "demo", 1, { period: currentPeriod });
}

const TABLES =
  "audit_events, payouts, payroll_lines, payroll_runs, invoices, fx_rates, worker_documents, contracts, users, workers";

export async function seedIfEmpty(db: Db, bcryptRounds: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(4202)");
    const [{ count }] = await tx.query<{ count: number }>("SELECT count(*)::int AS count FROM users");
    if (count > 0) return false;
    await seedDemoData(tx, { bcryptRounds });
    return true;
  });
}

/** TRUNCATE skips row triggers, so the append-only audit log can still be reset for the demo. */
export async function resetDemoData(db: Db, bcryptRounds: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(4202)");
    await tx.exec(`TRUNCATE ${TABLES} RESTART IDENTITY CASCADE`);
    await seedDemoData(tx, { bcryptRounds });
  });
}
