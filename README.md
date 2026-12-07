<div align="center">

# Global Payroll Lite

**Pay employees and contractors in six countries and six currencies, with country rule checks, an approval step before every payout and a full audit log.**

[![CI](https://github.com/vladimirmilivojevic-creator/global-payroll-lite/actions/workflows/ci.yml/badge.svg)](https://github.com/vladimirmilivojevic-creator/global-payroll-lite/actions/workflows/ci.yml)
![API coverage](https://img.shields.io/badge/API%20coverage-94%25-brightgreen)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-22-5FA04E?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17%20%7C%2018-4169E1?logo=postgresql&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-4-3E67B1?logo=zod&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-e2e-2EAD33?logo=playwright&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-compose-2496ED?logo=docker&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)

### [▶ Open the live demo](https://global-payroll-lite.vercel.app)

[API health](https://global-payroll-lite-api.vercel.app/health) · [How it works](#how-it-works) · [API overview](#api-overview) · [Run it locally](#run-locally)

<br>

<img src="docs/demo.gif" width="960" alt="Approve an invoice, create a EUR payroll run, submit it, approve it as a second person, pay it out, then a PLN run blocked by a missing document and the audit log">

<sub>Recorded from the live demo: invoice approval → payroll run → four-eyes approval → idempotent payout → a run blocked by a country rule → audit log.</sub>

</div>

---

## Try it in 30 seconds

Open the [live demo](https://global-payroll-lite.vercel.app) and click one of the **Log in as …** buttons. Every demo password is `demo1234`.

| Log in as | Person | What you can do |
| --- | --- | --- |
| **Payroll admin** | Maja Huber | Approve contractor invoices, create a payroll run, fix rule issues, submit, pay out |
| **Finance approver** | Daniel Weiss | Approve a submitted run or send it back with a reason (four-eyes rule) |
| **Contractor** | Ana Kowalska, Poland | See her contract and payouts, submit this month's hours as an invoice |

**The two-minute tour:** as admin approve Ana's invoice → create this month's **EUR** run → submit it → log in as the approver and approve → back as admin, **Pay out**. Then try a **PLN** run: it is blocked until you mark Katarzyna's missing PESEL document as received.

> [!NOTE]
> The demo runs on free hosting. The first request after a quiet period can take a few seconds while the database wakes up; the login page shows **API online** when it is ready. **Reset demo data** (admin) restores the starting state at any time.

## Highlights

<table>
<tr>
<td width="33%" valign="top">

**💱 Multi-currency runs**<br>
One run pays everyone in one currency for one month. The EUR exchange rate is copied into the run when it is created, so later rate changes never alter it.

</td>
<td width="33%" valign="top">

**🌍 Country rule checks**<br>
Required documents, statutory notice periods and the local payroll currency are checked per country. Blocking issues stop a run before it can be submitted.

</td>
<td width="33%" valign="top">

**✅ Approval before payout**<br>
Draft → Pending approval → Approved → Paid. The person who submits cannot approve, enforced in the API and by a `CHECK` constraint in PostgreSQL.

</td>
</tr>
<tr>
<td valign="top">

**🔁 Idempotent payouts**<br>
`POST /runs/:id/payout` needs an `Idempotency-Key`. A retry with the same key returns the same result; parallel requests are serialised with `SELECT … FOR UPDATE`.

</td>
<td valign="top">

**📜 Append-only audit log**<br>
Every change writes an audit event in the same transaction. A database trigger rejects `UPDATE` and `DELETE` on the audit table.

</td>
<td valign="top">

**🧪 Tested end to end**<br>
65 API tests (Vitest + Supertest, on PostgreSQL in CI), 20 React component and hook tests, 4 Playwright flows, Docker smoke test.

</td>
</tr>
</table>

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/screenshots/dashboard.png" alt="Dashboard with paid payroll cost per month, last paid month by currency with the locked rates, team by country and reference exchange rates"><br><sub><b>Dashboard</b>: paid cost per month (window function), last paid month per currency with the locked rate</sub></td>
<td width="50%"><img src="docs/screenshots/run-blocked.png" alt="PLN payroll run blocked by a missing PESEL document"><br><sub><b>Country rule check</b>: the PLN run cannot be submitted until Katarzyna's PESEL number is received</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/run-paid.png" alt="Paid EUR payroll run with a payout reference per line and the run history"><br><sub><b>Paid run</b>: prorated salary, invoices, a payout reference per line and who did what</sub></td>
<td width="50%"><img src="docs/screenshots/audit-log.png" alt="Append-only audit log with run created, submitted, approved and paid events"><br><sub><b>Audit log</b>: written in the same transaction as every change, append-only</sub></td>
</tr>
</table>

## How it works

### Architecture

```mermaid
flowchart LR
  browser([Browser]) -->|HTTPS| web["React 19 SPA<br/>Vite, TanStack Query<br/>Vercel CDN"]
  web -->|"REST + JWT"| api["Express 5 API<br/>Zod, JWT, roles<br/>Vercel, Frankfurt"]
  api -->|"SQL in transactions"| db[("PostgreSQL<br/>Neon, Frankfurt")]
  api -.->|"local dev and tests"| pglite[("PGlite<br/>Postgres in WASM")]
```

The API has no ORM: queries are plain SQL behind a two-method interface (`query`, `transaction`). The same SQL runs on PostgreSQL in production and CI, and on [PGlite](https://pglite.dev) (Postgres compiled to WebAssembly) for local development and fast tests, so nobody needs Docker or a database install to run the project.

### Payroll run lifecycle

```mermaid
sequenceDiagram
  actor Admin as Payroll admin
  actor Approver as Finance approver
  participant API as Express API
  participant DB as PostgreSQL

  Admin->>API: POST /runs {period, currency}
  API->>DB: copy today's FX rate into the run, insert one line per worker
  Admin->>API: POST /runs/:id/submit
  API->>DB: SELECT … FOR UPDATE, run country rule checks
  API-->>Admin: 422 with the blocking issues, or 200
  Approver->>API: POST /runs/:id/approve
  API->>DB: four-eyes check (API + CHECK constraint), audit event
  Admin->>API: POST /runs/:id/payout  (Idempotency-Key: 7f3c…)
  API->>DB: lock run, insert payouts (UNIQUE per line), mark invoices paid, audit event
  API-->>Admin: 200 · a retry with the same key gets the same answer (Idempotent-Replayed: true)
```

### Domain rules

The rules are pure functions in [`api/src/domain`](api/src/domain) and are explained in one sentence each:

- **Money** is stored in integer minor units (cents). Conversion to EUR uses BigInt and rounds half up once, so totals never drift.
- **Employees** get their monthly gross salary, prorated by calendar days if they start or leave mid-month. **Contractors** are paid their *approved* invoice for the month; without one they are left out with a warning.
- **Blocking issues**: a missing required document, a notice period below the country minimum, or an employee paid in a currency other than their country's.
- **Ending a contract**: the earliest end date is today plus the longer of the contract notice and the statutory minimum (employees), or the contract notice (contractors).

| Country | Payroll currency | Minimum notice (employee) | Extra employee document |
| --- | --- | --- | --- |
| 🇦🇹 Austria | EUR | 42 days | Social security number (e-card) |
| 🇩🇪 Germany | EUR | 28 days | Tax ID (Steuer-ID) |
| 🇵🇱 Poland | PLN | 14 days | PESEL number |
| 🇷🇸 Serbia | RSD | 15 days | JMBG personal number |
| 🇬🇧 United Kingdom | GBP | 7 days | Right-to-work check |
| 🇧🇷 Brazil | BRL | 30 days | CPF tax number |

Every employee also needs a signed contract, an ID document and bank details; every contractor a signed contract, bank details and a tax residency certificate. *These values are simplified examples for a portfolio project, not legal or payroll advice. The exchange rates are a demo snapshot, not market data.*

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19 (function components, hooks), TypeScript, Vite 8, React Router, TanStack Query |
| Backend | Node.js 22, Express 5, TypeScript, Zod 4, JWT (HS256), bcrypt, Helmet, CORS |
| Database | PostgreSQL (17 in CI and Docker, 18 on Neon in production), plain SQL with `node-postgres`, PGlite for local dev and tests |
| Testing | Vitest, Supertest, React Testing Library, Playwright |
| Quality | ESLint (typescript-eslint, react-hooks), Prettier, `tsc --noEmit`, coverage thresholds |
| Delivery | Docker (multi-stage builds, nginx), Docker Compose, GitHub Actions, Vercel |

## API overview

All endpoints except `/health`, `/meta` and `/auth/login` need `Authorization: Bearer <token>`.

| Method | Path | Role | What it does |
| --- | --- | --- | --- |
| `POST` | `/auth/login` | public | Email + password → JWT and user |
| `GET` | `/health` · `/meta` | public | Health with DB check · countries, currencies, document names |
| `GET` | `/workers` · `/workers/:id` | admin, approver (contractor: own) | Workers with current contract and compliance issues |
| `POST` | `/workers` | admin | Create a worker and contract (validated against country rules) |
| `POST` | `/workers/:id/documents` | admin | Mark a required document as received |
| `PATCH` | `/contracts/:id` | admin | Change the notice period (not below the legal minimum) |
| `POST` | `/contracts/:id/terminate` | admin | End a contract, respecting the notice period |
| `GET` · `POST` | `/invoices` | staff · contractor | List invoices · submit this month's invoice (amount computed from the contract) |
| `POST` | `/invoices/:id/approve` · `/reject` | admin | Review an invoice (compare-and-set, so only one decision wins) |
| `GET` · `POST` | `/runs` | staff · admin | List runs with totals · create a draft run |
| `GET` | `/runs/:id` | staff | Run, lines, rule issues |
| `POST` | `/runs/:id/recalculate` · `/submit` | admin | Re-read invoices (same locked rate) · submit for approval |
| `POST` | `/runs/:id/approve` · `/reject` | approver | Approve, or send back to draft with a reason |
| `POST` | `/runs/:id/payout` | admin | Pay out; requires `Idempotency-Key` |
| `GET` · `PUT` | `/fx-rates` · `/fx-rates/:currency` | staff · admin | Reference rates (new runs only) |
| `GET` | `/dashboard` · `/audit` | staff | KPIs, monthly cost with a running total · audit log with keyset pagination |
| `GET` | `/portal` | contractor | Own contracts and payouts |

Errors are JSON: `400` with per-field Zod issues, `401`/`403` for auth, `404`, `409` for state conflicts (already paid, duplicate run), `422` for broken business rules with the list of issues.

## Quality and CI

```mermaid
flowchart LR
  push([git push]) --> api["API job<br/>ESLint, Prettier, tsc<br/>Vitest on PostgreSQL 17<br/>coverage 85% or more"]
  push --> web["Web job<br/>ESLint, Prettier, tsc<br/>component tests, build"]
  api --> e2e["E2E job<br/>Playwright<br/>API + PostgreSQL + SPA"]
  web --> e2e
  api --> docker["Docker job<br/>compose build, up --wait<br/>smoke test"]
  web --> docker
```

The parallel payout test fires ten payout requests for the same run at once against real PostgreSQL and expects exactly one `200`, nine `409`s and one payout per line. It is skipped on PGlite, which is a single connection.

<a id="run-locally"></a>
<details>
<summary><b>Run it locally</b> (no Docker or database install needed)</summary>

Requires Node.js 22.

```bash
# 1. API on http://localhost:4000, using an in-memory PGlite database with demo data
cd api
npm install
npm run dev

# 2. Web app on http://localhost:5173 (second terminal)
cd web
npm install
npm run dev
```

Tests:

```bash
cd api && npm test               # Vitest + Supertest on PGlite
cd api && npm run test:coverage  # with the coverage thresholds
cd web && npm test               # React Testing Library
cd web && npx playwright test    # starts API and web itself
```

Against PostgreSQL instead of PGlite: set `DATABASE_URL=postgres://user:pass@localhost:5432/payroll`.

Everything in containers:

```bash
docker compose up --build    # web on http://localhost:8080, API on http://localhost:4000
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | – | PostgreSQL connection string; without it PGlite is used |
| `PGLITE_DIR` | in-memory | Folder to keep PGlite data between restarts |
| `JWT_SECRET` | dev value | Required in production |
| `CORS_ORIGINS` | `http://localhost:5173,…` | Allowed browser origins |
| `DEMO_MODE` | `true` | Enables `POST /demo/reset` |
| `VITE_API_URL` | `http://localhost:4000` | API base URL for the web build |

</details>

## Design decisions

- **Plain SQL, no ORM.** Payroll logic lives in a few queries that are easy to read and tune (`DISTINCT ON` for the current contract, a window function for the running total, a partial unique index for "one live invoice per month"). An ORM would hide exactly the parts worth reviewing.
- **Routes own the transaction, services take it.** Each service function receives the transaction (`tx`) from the route. The seed script reuses the same functions inside one transaction, so demo history goes through the real lifecycle.
- **Defence in depth for money.** The API checks status and roles, the run row is locked, `payouts.line_id` is `UNIQUE`, and the four-eyes rule is also a `CHECK` constraint. A bug in one layer cannot pay twice.
- **Rate stored with the run.** A run is a financial record: it keeps the rate it was calculated with. Recalculating a draft re-reads invoices but keeps the locked rate.
- **PGlite for tests.** Real Postgres semantics (triggers, `FOR UPDATE`, partial indexes) without Docker on the developer machine. CI runs the same suite on a PostgreSQL container, plus the concurrency test that needs real connections.
- **A race in the tests, found by CI.** The first CI run failed in Playwright while the same tests passed locally. The login helper clicked a demo account and the next line opened the run page with `page.goto()`. On the slower runner the reload happened before the token was stored, so the approver landed on the login page and "Approve run" never appeared. The fix was to wait for state (the "Log out" button) instead of assuming timing ([commit](https://github.com/vladimirmilivojevic-creator/global-payroll-lite/commit/ac52f86)).

## Roadmap

- [x] Multi-currency payroll runs with stored exchange rate
- [x] Country rule checks, approval step, idempotent payout, append-only audit log
- [x] Contractor portal with invoice submission
- [x] Playwright e2e, Docker Compose, CI on PostgreSQL
- [ ] OpenAPI document generated from the Zod schemas
- [ ] Transactional outbox for payout events to a payment provider (webhooks with retries)
- [ ] Off-cycle payments and invoice adjustments (bonus, reimbursement, deduction)
- [ ] Gross-to-net calculation per country through a payroll provider integration
- [ ] Storybook for the shared components

---

<div align="center">

Built by **Vladimir Milivojevic** · [GitHub](https://github.com/vladimirmilivojevic-creator) · portfolio project, not affiliated with any payroll provider · MIT License

</div>
