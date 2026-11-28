/**
 * P1-1: authentication rate limiting over the REAL HTTP wiring.
 * A local Express server mounts the same mountTrpcApi() used by index.ts with
 * the real appRouter. db, admin sessions, and staff credential checks are mocked,
 * so nothing touches a database or the network beyond 127.0.0.1.
 */
import type { AddressInfo } from "net";
import type { Server } from "http";
import cookieParser from "cookie-parser";
import express from "express";
import rateLimit from "express-rate-limit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  process.env.ADMIN_PASSWORD_HASH = "";
  process.env.ADMIN_INTERNAL_KEY = "admin-correct-password";
  return {
    authenticate: vi.fn(),
    createSession: vi.fn(),
  };
});

vi.mock("./factory-settings.js", () => import("./test-support/strict-factory-settings.js"));
vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  return {
    schema,
    pool: {},
    db: {
      query: { productOptions: { findFirst: vi.fn(async () => null) } },
    },
  };
});

vi.mock("./admin-sessions.js", () => ({
  createAdminSession: vi.fn(async () => "admin-session-token"),
  validateAdminSession: vi.fn(async () => false),
  deleteAdminSession: vi.fn(async () => undefined),
}));

vi.mock("./staff-sessions.js", async () => {
  const actual = await vi.importActual<typeof import("./staff-sessions.js")>("./staff-sessions.js");
  return {
    ...actual,
    authenticateStaffPassword: mocks.authenticate,
    createStaffSession: mocks.createSession,
    validateStaffSession: vi.fn(async () => null),
    revokeStaffSession: vi.fn(async () => undefined),
  };
});

import { appRouter } from "./routers.js";
import { mountTrpcApi } from "./trpc-http.js";
import {
  AUTH_PROCEDURES,
  parseTrpcProcedures,
  resolveTrustProxyHops,
  type AuthGuardOptions,
} from "./trpc-auth-guard.js";
import { MAX_TRPC_BATCH_SIZE } from "../shared/trpc-limits.js";

const GOOD = "correct-password-1";

type Reply = { status: number; body: any; headers: Headers };

let server: Server | undefined;
let base = "";

async function startApp(hops = 1, guard: AuthGuardOptions = {}): Promise<void> {
  const app = express();
  app.set("trust proxy", hops);
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  mountTrpcApi(app, appRouter, { authGuard: guard });
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

async function send(
  path: string,
  init: { method?: string; body?: unknown; ip?: string; headers?: Record<string, string> } = {}
): Promise<Reply> {
  const headers: Record<string, string> = { "content-type": "application/json", ...init.headers };
  if (init.ip) headers["x-forwarded-for"] = init.ip;
  const res = await fetch(`${base}/api/trpc/${path}`, {
    method: init.method ?? "POST",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* keep text */
  }
  return { status: res.status, body, headers: res.headers };
}

/** Un-batched call: POST /api/trpc/<proc> with {json: input}. */
const single = (proc: string, input: unknown, ip?: string) =>
  send(proc, { body: { json: input }, ip });

/** Single-call batch, the shape httpBatchLink sends. */
const batched = (proc: string, input: unknown, ip?: string) =>
  send(`${proc}?batch=1`, { body: { "0": { json: input } }, ip });

const staffLogin = (loginName: string, password: string) => ({ loginName, password });

function errorCode(reply: Reply): string | undefined {
  const entry = Array.isArray(reply.body) ? reply.body[0] : reply.body;
  return entry?.error?.json?.data?.code;
}

beforeEach(() => {
  mocks.authenticate.mockReset();
  mocks.createSession.mockReset();
  mocks.authenticate.mockImplementation(async (loginName: string, password: string) =>
    password === GOOD
      ? { userId: 1, name: "Tester", loginName: loginName.trim().toLowerCase(), roles: ["admin"] }
      : null
  );
  mocks.createSession.mockResolvedValue({
    rawToken: "raw-session-token",
    sessionId: 1,
    expiresAt: Date.now() + 3_600_000,
  });
});

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = undefined;
});

describe("rate limiting applies to the real tRPC HTTP paths", () => {
  it("legacy path-prefix mounts do not match staffAuth.login (documents the original bug)", async () => {
    const legacy = express();
    legacy.use(
      "/api/trpc/staffAuth",
      rateLimit({ windowMs: 60_000, limit: 2, standardHeaders: false, legacyHeaders: false })
    );
    legacy.use("/api/trpc", (_req, res) => res.json({ ok: true }));
    const s = await new Promise<Server>((resolve) => {
      const created = legacy.listen(0, "127.0.0.1", () => resolve(created));
    });
    const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}/api/trpc/staffAuth.login`;
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) statuses.push((await fetch(url, { method: "POST" })).status);
    await new Promise<void>((resolve) => s.close(() => resolve()));
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200]);
  });

  it("blocks excessive failed staffAuth.login attempts and never reaches the handler after the limit", async () => {
    await startApp();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push((await single("staffAuth.login", staffLogin("victim", "wrong-pass-1"), "198.51.100.1")).status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401]);

    const blocked = await single("staffAuth.login", staffLogin("victim", GOOD), "198.51.100.1");
    expect(blocked.status).toBe(429);
    expect(errorCode(blocked)).toBe("TOO_MANY_REQUESTS");
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    // Even the correct password is refused once the bucket is exhausted, and never evaluated.
    expect(mocks.authenticate).toHaveBeenCalledTimes(5);
  });

  it("answers 429 in tRPC batch wire format so the client shows a normal error", async () => {
    await startApp();
    for (let i = 0; i < 5; i += 1) {
      await batched("staffAuth.login", staffLogin("victim", "wrong-pass-1"), "198.51.100.2");
    }
    const blocked = await batched("staffAuth.login", staffLogin("victim", "wrong-pass-1"), "198.51.100.2");
    expect(blocked.status).toBe(429);
    expect(Array.isArray(blocked.body)).toBe(true);
    expect(errorCode(blocked)).toBe("TOO_MANY_REQUESTS");
  });

  it("shares one bucket across batched and un-batched formats and across account spellings", async () => {
    await startApp();
    const ip = "198.51.100.3";
    await single("staffAuth.login", staffLogin("Victim", "wrong-pass-1"), ip);
    await batched("staffAuth.login", staffLogin(" VICTIM ", "wrong-pass-1"), ip);
    await single("staffAuth.login", staffLogin("ｖｉｃｔｉｍ", "wrong-pass-1"), ip); // fullwidth, NFKC-equal
    await batched("staffAuth.login", staffLogin("victim", "wrong-pass-1"), ip);
    await single("staffAuth.login", staffLogin("victim", "wrong-pass-1"), ip);
    const sixth = await batched("staffAuth.login", staffLogin("Victim", "wrong-pass-1"), ip);
    expect(sixth.status).toBe(429);
  });

  it("limits total failures per IP across different accounts", async () => {
    await startApp();
    const ip = "198.51.100.4";
    for (let i = 0; i < 20; i += 1) {
      const r = await single("staffAuth.login", staffLogin(`user${i}`, "wrong-pass-1"), ip);
      expect(r.status).toBe(401);
    }
    const blocked = await single("staffAuth.login", staffLogin("user-new", "wrong-pass-1"), ip);
    expect(blocked.status).toBe(429);
  });

  it("limits adminAuth.login and still lets the correct password through from another client", async () => {
    await startApp();
    for (let i = 0; i < 5; i += 1) {
      const r = await batched("adminAuth.login", { password: "nope" }, "198.51.100.5");
      expect(r.status).toBe(401);
    }
    expect((await batched("adminAuth.login", { password: "nope" }, "198.51.100.5")).status).toBe(429);

    const ok = await batched("adminAuth.login", { password: "admin-correct-password" }, "198.51.100.6");
    expect(ok.status).toBe(200);
    expect(ok.headers.getSetCookie().join(";")).toContain("adminSession=");
  });

  it.each([
    ["users.login", { email: "a@example.com", password: "x" }],
    ["suppliers.login", { email: "a@example.com", password: "x" }],
    ["distributors.login", { email: "a@example.com", password: "x" }],
  ])("limits %s", async (proc, input) => {
    await startApp();
    for (let i = 0; i < 5; i += 1) {
      const r = await batched(proc, input, "198.51.100.7");
      expect(r.status).not.toBe(429);
    }
    expect((await batched(proc, input, "198.51.100.7")).status).toBe(429);
  });

  it.each(["users.register", "suppliers.register", "distributors.register"])(
    "limits registration via %s per IP",
    async (proc) => {
      await startApp();
      const input = { email: "a@example.com", password: "x" };
      for (let i = 0; i < 10; i += 1) {
        expect((await batched(proc, input, "198.51.100.8")).status).not.toBe(429);
      }
      expect((await batched(proc, input, "198.51.100.8")).status).toBe(429);
    }
  );

  it("every procedure listed as sensitive exists on the real router", () => {
    const def = (appRouter as unknown as { _def: { procedures: Record<string, unknown> } })._def.procedures;
    for (const name of Object.keys(AUTH_PROCEDURES)) {
      expect(Object.keys(def), name).toContain(name);
    }
  });
});

describe("batching cannot be used to bypass the limits", () => {
  it("rejects a batch holding several login attempts without evaluating any", async () => {
    await startApp();
    const r = await send("staffAuth.login,staffAuth.login,staffAuth.login?batch=1", {
      body: {
        "0": { json: staffLogin("victim", "g1-wrong-pw") },
        "1": { json: staffLogin("victim", "g2-wrong-pw") },
        "2": { json: staffLogin("victim", GOOD) },
      },
    });
    expect(r.status).toBe(400);
    expect(Array.isArray(r.body) && r.body.length).toBe(3);
    expect(mocks.authenticate).not.toHaveBeenCalled();
  });

  it("rejects a login batched together with an unrelated call", async () => {
    await startApp();
    const r = await send("staffAuth.login,staffAuth.me?batch=1", {
      body: { "0": { json: staffLogin("victim", GOOD) } },
    });
    expect(r.status).toBe(400);
    expect(mocks.authenticate).not.toHaveBeenCalled();
  });

  it("rejects a percent-encoded comma and a comma path without batch=1", async () => {
    await startApp();
    const encoded = await send("staffAuth.login%2CstaffAuth.login?batch=1", {
      body: { "0": { json: staffLogin("victim", GOOD) }, "1": { json: staffLogin("victim", GOOD) } },
    });
    const doubleEncoded = await send("staffAuth.login%252CstaffAuth.login?batch=1", {
      body: { "0": { json: staffLogin("victim", GOOD) } },
    });
    const noBatchFlag = await send("staffAuth.login,staffAuth.login", {
      body: { json: staffLogin("victim", GOOD) },
    });
    expect([encoded.status, doubleEncoded.status, noBatchFlag.status]).toEqual([400, 400, 400]);
    expect(mocks.authenticate).not.toHaveBeenCalled();
  });

  it("mixing a sensitive procedure into a batch of non-auth calls is refused", async () => {
    await startApp();
    const r = await send("productOptions.get,adminAuth.login?batch=1", {
      body: { "0": { json: null }, "1": { json: { password: "admin-correct-password" } } },
    });
    expect(r.status).toBe(400);
  });

  it("caps batch size with tRPC maxBatchSize and accepts batches up to the cap", async () => {
    await startApp();
    const names = (n: number) => Array.from({ length: n }, () => "productOptions.get").join(",");
    const ok = await send(`${names(MAX_TRPC_BATCH_SIZE)}?batch=1`, { method: "GET" });
    expect(ok.status).toBe(200);
    expect(ok.body).toHaveLength(MAX_TRPC_BATCH_SIZE);

    const tooMany = await send(`${names(MAX_TRPC_BATCH_SIZE + 1)}?batch=1`, { method: "GET" });
    expect(tooMany.status).toBe(400);
  });
});

describe("legitimate use keeps working", () => {
  it("successful logins do not consume the failure budget", async () => {
    await startApp();
    const ip = "198.51.100.9";
    for (let i = 0; i < 4; i += 1) {
      await batched("staffAuth.login", staffLogin("lab.admin", "wrong-pass-1"), ip);
    }
    for (let i = 0; i < 30; i += 1) {
      const ok = await batched("staffAuth.login", staffLogin("lab.admin", GOOD), ip);
      expect(ok.status).toBe(200);
      expect(ok.headers.getSetCookie().join(";")).toContain("staffSession=raw-session-token");
    }
    // Budget unchanged: the 5th failure is still evaluated, the 6th is blocked.
    expect((await batched("staffAuth.login", staffLogin("lab.admin", "wrong-pass-1"), ip)).status).toBe(401);
    expect((await batched("staffAuth.login", staffLogin("lab.admin", "wrong-pass-1"), ip)).status).toBe(429);
  });

  it("returns the normal login payload in both wire formats", async () => {
    await startApp();
    const a = await single("staffAuth.login", staffLogin("lab.admin", GOOD), "198.51.100.10");
    const b = await batched("staffAuth.login", staffLogin("lab.admin", GOOD), "198.51.100.10");
    expect(a.status).toBe(200);
    expect(a.body.result.data.json).toMatchObject({ userId: 1, loginName: "lab.admin" });
    expect(b.status).toBe(200);
    expect(b.body[0].result.data.json).toMatchObject({ userId: 1 });
  });

  it("does not let an attacker lock a victim out from a different address", async () => {
    await startApp();
    for (let i = 0; i < 8; i += 1) {
      await single("staffAuth.login", staffLogin("victim", "wrong-pass-1"), "203.0.113.50");
    }
    expect((await single("staffAuth.login", staffLogin("victim", "wrong-pass-1"), "203.0.113.50")).status).toBe(429);

    const victim = await batched("staffAuth.login", staffLogin("victim", GOOD), "198.51.100.77");
    expect(victim.status).toBe(200);
  });

  it("does not rate limit other tRPC procedures, single or batched", async () => {
    await startApp();
    for (let i = 0; i < 60; i += 1) {
      const pub = await send("productOptions.get", { method: "GET", ip: "198.51.100.11" });
      expect(pub.status).toBe(200);
      const me = await send("staffAuth.me?batch=1", { method: "GET", ip: "198.51.100.11" });
      expect(me.status).toBe(401); // unauthenticated, but never 429
    }
    const mixed = await send("productOptions.get,staffAuth.me?batch=1", {
      method: "GET",
      ip: "198.51.100.11",
    });
    expect(mixed.status).toBe(207);
    expect(mixed.body).toHaveLength(2);
  });

  it("failed logins do not throttle unrelated procedures from the same IP", async () => {
    await startApp();
    const ip = "198.51.100.12";
    for (let i = 0; i < 25; i += 1) {
      await single("staffAuth.login", staffLogin(`u${i}`, "wrong-pass-1"), ip);
    }
    expect((await single("staffAuth.login", staffLogin("u-x", "wrong-pass-1"), ip)).status).toBe(429);
    expect((await send("productOptions.get", { method: "GET", ip })).status).toBe(200);
  });
});

describe("client IP handling", () => {
  it("ignores forwarded-for entries a client prepends when one proxy hop is trusted", async () => {
    await startApp(1);
    const statuses: number[] = [];
    for (let i = 0; i < 8; i += 1) {
      // Attacker rotates the left-most (client-controlled) entries; the proxy-appended entry is fixed.
      const r = await single(
        "staffAuth.login",
        staffLogin("victim", "wrong-pass-1"),
        `10.0.0.${i}, 192.0.2.99`
      );
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses.slice(5)).toEqual([429, 429, 429]);
  });

  it("ignores X-Forwarded-For completely when no proxy is trusted", async () => {
    await startApp(0);
    const statuses: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      statuses.push((await single("staffAuth.login", staffLogin("victim", "wrong-pass-1"), `192.0.2.${i}`)).status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429]);
  });

  it("resolveTrustProxyHops defaults to one hop in production and rejects bad values", () => {
    expect(resolveTrustProxyHops(undefined, "production")).toBe(1);
    expect(resolveTrustProxyHops("", "production")).toBe(1);
    expect(resolveTrustProxyHops(undefined, "development")).toBe(0);
    expect(resolveTrustProxyHops(undefined, "test")).toBe(0);
    expect(resolveTrustProxyHops(undefined, undefined)).toBe(0);
    expect(resolveTrustProxyHops("0", "production")).toBe(0);
    expect(resolveTrustProxyHops("1", "development")).toBe(1);
    expect(resolveTrustProxyHops("2")).toBe(2);
    expect(resolveTrustProxyHops("true")).toBe(1);
    expect(resolveTrustProxyHops("99")).toBe(1);
    expect(resolveTrustProxyHops("-1")).toBe(1);
  });
});

describe("test bypass and path parsing", () => {
  it("bypass disables the limiters only; batch isolation still applies", async () => {
    await startApp(1, { bypass: () => true });
    for (let i = 0; i < 30; i += 1) {
      expect((await single("staffAuth.login", staffLogin("victim", "wrong-pass-1"), "198.51.100.20")).status).toBe(401);
    }
    const multi = await send("staffAuth.login,staffAuth.login?batch=1", {
      body: { "0": { json: staffLogin("v", GOOD) }, "1": { json: staffLogin("v", GOOD) } },
    });
    expect(multi.status).toBe(400);
  });

  it("parseTrpcProcedures splits, decodes, and trims", () => {
    expect(parseTrpcProcedures("/staffAuth.login")).toEqual(["staffAuth.login"]);
    expect(parseTrpcProcedures("/a.b,c.d")).toEqual(["a.b", "c.d"]);
    expect(parseTrpcProcedures("/a.b%2Cc.d")).toEqual(["a.b", "c.d"]);
    expect(parseTrpcProcedures("/a.b%252Cc.d")).toEqual(["a.b", "c.d"]);
    expect(parseTrpcProcedures("//a.b,")).toEqual(["a.b"]);
    expect(parseTrpcProcedures("/%E0%A4%A")).toEqual(["%E0%A4%A"]);
  });
});
