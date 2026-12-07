import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { isUniqueViolation } from "./db.js";

/** An error with an HTTP status that is safe to show to the client. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function notFound(what: string): HttpError {
  return new HttpError(404, `${what} not found`);
}

// Express recognises error handlers by their four parameters, so `_next` must stay.
export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (error instanceof ZodError) {
    res.status(400).json({
      error: "Validation failed",
      issues: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, ...error.details });
    return;
  }
  if (isUniqueViolation(error)) {
    res.status(409).json({ error: "A record with these values already exists" });
    return;
  }
  if (error instanceof SyntaxError && "body" in error) {
    res.status(400).json({ error: "Request body is not valid JSON" });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "Internal server error" });
}
