import { Router } from "express";
import { currentUser, requireAuth, signToken, verifyPassword, type AuthUser, type Role } from "../auth.js";
import type { Config } from "../config.js";
import type { Db } from "../db.js";
import { HttpError } from "../errors.js";
import { loginBody } from "../schemas.js";

export function authRouter(db: Db, config: Config): Router {
  const router = Router();

  router.post("/auth/login", async (req, res) => {
    const { email, password } = loginBody.parse(req.body);
    const [row] = await db.query<{
      id: number;
      fullName: string;
      role: Role;
      workerId: number | null;
      passwordHash: string;
    }>(
      `SELECT id, full_name AS "fullName", role, worker_id AS "workerId", password_hash AS "passwordHash"
       FROM users WHERE lower(email) = lower($1)`,
      [email],
    );
    // Same message for an unknown email and a wrong password, so emails cannot be probed.
    if (!row || !(await verifyPassword(password, row.passwordHash))) {
      throw new HttpError(401, "Wrong email or password");
    }
    const user: AuthUser = { id: row.id, name: row.fullName, role: row.role, workerId: row.workerId };
    res.json({ token: signToken(user, config.JWT_SECRET), user });
  });

  router.get("/auth/me", requireAuth(config.JWT_SECRET), (_req, res) => {
    res.json({ user: currentUser(res) });
  });

  return router;
}
