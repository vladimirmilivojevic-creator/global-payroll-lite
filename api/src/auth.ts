import bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { HttpError } from "./errors.js";

export const ROLES = ["payroll_admin", "finance_approver", "contractor"] as const;
export type Role = (typeof ROLES)[number];

export interface AuthUser {
  id: number;
  name: string;
  role: Role;
  /** Set only for contractors: the worker record they may see. */
  workerId: number | null;
}

const TOKEN_TTL = "8h";

export function hashPassword(password: string, rounds: number): Promise<string> {
  return bcrypt.hash(password, rounds);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(user: AuthUser, secret: string): string {
  return jwt.sign({ name: user.name, role: user.role, workerId: user.workerId }, secret, {
    subject: String(user.id),
    expiresIn: TOKEN_TTL,
    algorithm: "HS256",
  });
}

/** Middleware: requires a valid "Authorization: Bearer <token>" header. */
export function requireAuth(secret: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) throw new HttpError(401, "Missing bearer token");
    try {
      const payload = jwt.verify(token, secret, { algorithms: ["HS256"] }) as jwt.JwtPayload;
      const user: AuthUser = {
        id: Number(payload.sub),
        name: payload.name,
        role: payload.role,
        workerId: payload.workerId ?? null,
      };
      res.locals.user = user;
    } catch {
      throw new HttpError(401, "Invalid or expired token");
    }
    next();
  };
}

/** Middleware: allows only the listed roles (RBAC). */
export function requireRole(...roles: Role[]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    if (!roles.includes(currentUser(res).role)) {
      throw new HttpError(403, `This action needs the role: ${roles.join(" or ")}`);
    }
    next();
  };
}

export function currentUser(res: Response): AuthUser {
  return res.locals.user as AuthUser;
}
