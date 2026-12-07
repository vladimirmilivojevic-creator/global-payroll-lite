import type { User } from "./types";

/** Demo accounts shown as one-click logins. They exist only in the seeded demo database. */
export const DEMO_PASSWORD = "demo1234";

export const DEMO_ACCOUNTS = [
  {
    email: "maja.huber@alpine-robotics.example",
    label: "Payroll admin",
    name: "Maja Huber",
    sees: "Workers, invoices, creates and pays payroll runs",
  },
  {
    email: "daniel.weiss@alpine-robotics.example",
    label: "Finance approver",
    name: "Daniel Weiss",
    sees: "Reviews and approves runs before payout",
  },
  {
    email: "ana.kowalska@example.com",
    label: "Contractor",
    name: "Ana Kowalska, Poland",
    sees: "Own contract, invoices and payouts",
  },
];

export const homePath = (user: User) => (user.role === "contractor" ? "/portal" : "/dashboard");
