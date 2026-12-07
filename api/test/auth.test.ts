import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestApp } from "./helpers.js";

let t: Awaited<ReturnType<typeof setupTestApp>>;
beforeAll(async () => {
  t = await setupTestApp();
});
afterAll(() => t.close());

describe("public endpoints", () => {
  it("reports health with a database check", async () => {
    const res = await request(t.app).get("/health").expect(200);
    expect(res.body).toEqual({ status: "ok", database: "ok" });
  });

  it("serves reference data without login", async () => {
    const res = await request(t.app).get("/meta").expect(200);
    expect(res.body.company.baseCurrency).toBe("EUR");
    expect(res.body.countries.map((c: { code: string }) => c.code)).toContain("AT");
    expect(res.body.documentLabels.pesel).toBe("PESEL number");
  });

  it("sends security headers and no x-powered-by", async () => {
    const res = await request(t.app).get("/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("answers CORS preflight for the configured web origin", async () => {
    const res = await request(t.app)
      .options("/runs/1/payout")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "authorization,idempotency-key");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(res.headers["access-control-allow-headers"]).toContain("Idempotency-Key");
  });
});

describe("login", () => {
  it("returns a token and the user", async () => {
    const res = await request(t.app)
      .post("/auth/login")
      .send({ email: "MAJA.HUBER@alpine-robotics.example", password: "demo1234" })
      .expect(200);
    expect(res.body.user).toMatchObject({ name: "Maja Huber", role: "payroll_admin", workerId: null });
    const me = await request(t.app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${res.body.token}`)
      .expect(200);
    expect(me.body.user.name).toBe("Maja Huber");
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrong = await request(t.app)
      .post("/auth/login")
      .send({ email: "maja.huber@alpine-robotics.example", password: "nope" });
    const unknown = await request(t.app)
      .post("/auth/login")
      .send({ email: "who@example.com", password: "nope" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it("validates the body with Zod", async () => {
    const res = await request(t.app).post("/auth/login").send({ email: "not-an-email" }).expect(400);
    expect(res.body.error).toBe("Validation failed");
    expect(res.body.issues.map((i: { path: string }) => i.path)).toEqual(["email", "password"]);
  });

  it("rejects malformed JSON", async () => {
    const res = await request(t.app)
      .post("/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email":')
      .expect(400);
    expect(res.body.error).toBe("Request body is not valid JSON");
  });
});

describe("access control", () => {
  it("requires a token", async () => {
    await request(t.app).get("/workers").expect(401);
    await request(t.app).get("/workers").set("Authorization", "Bearer forged.token.value").expect(401);
  });

  it("enforces roles", async () => {
    const res = await t.as("contractor").get("/workers");
    expect(res.status).toBe(403);
    expect(res.body.error).toContain("payroll_admin");
    expect((await t.as("approver").post("/runs", { period: "2026-12", currency: "EUR" })).status).toBe(403);
    expect((await t.as("admin").get("/portal")).status).toBe(403);
  });

  it("returns 404 for unknown routes", async () => {
    expect((await t.as("admin").get("/nope")).status).toBe(404);
  });
});
