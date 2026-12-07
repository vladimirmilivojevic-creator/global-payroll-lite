import { z } from "zod";
import { COUNTRY_CODES, CURRENCIES } from "./domain/countries.js";

/** Request validation. Every route parses its input with one of these before touching the DB. */

export const periodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use the format YYYY-MM");
export const currencySchema = z.enum(CURRENCIES);
export const isoDateSchema = z.iso.date();
export const amountSchema = z
  .string()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, "Use a positive amount with up to two decimals, e.g. 4200.00")
  .refine((value) => Number(value) > 0, "Amount must be greater than zero");

export const idParams = z.object({ id: z.coerce.number().int().positive() });

export const loginBody = z.object({
  email: z.email(),
  password: z.string().min(1),
});

export const createWorkerBody = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.email(),
  countryCode: z.enum(COUNTRY_CODES),
  workerType: z.enum(["employee", "contractor"]),
  jobTitle: z.string().trim().min(2).max(100),
  contract: z.object({
    contractType: z.enum(["employment", "fixed_rate", "pay_as_you_go"]),
    currency: currencySchema,
    rate: amountSchema,
    startDate: isoDateSchema,
    noticePeriodDays: z.number().int().min(0).max(365),
  }),
});

export const documentBody = z.object({ kind: z.string().min(1).max(50) });
export const noticeBody = z.object({ noticePeriodDays: z.number().int().min(0).max(365) });
export const terminateBody = z.object({ endDate: isoDateSchema });

export const submitInvoiceBody = z.object({
  contractId: z.number().int().positive(),
  period: periodSchema,
  description: z.string().trim().min(3).max(200),
  /** Required for pay-as-you-go contracts, in quarter-hour steps. */
  hours: z.number().positive().max(400).multipleOf(0.25).optional(),
});

export const invoiceQuery = z.object({
  status: z.enum(["submitted", "approved", "rejected", "paid"]).optional(),
});

export const createRunBody = z.object({ period: periodSchema, currency: currencySchema });
export const rejectRunBody = z.object({ reason: z.string().trim().min(3).max(500) });
export const idempotencyKeySchema = z
  .string({ error: "Send an Idempotency-Key header" })
  .min(8, "Idempotency-Key must be at least 8 characters")
  .max(100);

export const fxRateParams = z.object({ currency: currencySchema });
export const fxRateBody = z.object({
  perEur: z
    .string()
    .regex(/^\d{1,6}(\.\d{1,6})?$/, "Use a decimal rate like 4.270000")
    .refine((value) => Number(value) > 0, "Rate must be greater than zero"),
});

export const auditQuery = z.object({
  entity: z.enum(["payroll_run", "invoice", "worker", "contract", "fx_rate", "demo"]).optional(),
  entityId: z.coerce.number().int().positive().optional(),
  /** Keyset pagination: pass the last id you saw to get older events. */
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
