/**
 * General /api limiter: verified staff and admin sessions do not share an IP bucket.
 * Login limits and the upload limiter are not exercised here.
 */
import type { AddressInfo } from "net";
import type { Server } from "http";
import { readFileSync } from "fs";
import cookieParser from "cookie-parser";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./db.js", async () => {
  const schema = await import("../drizzle/schema.js");
  return { schema, pool: {}, db: {} };
});

import {
  ANONYMOUS_API_LIMIT,
  AUTHENTICATED_API_LIMIT,
  GENERAL_API_WINDOW_MS,
  createGeneralApiLimiter,
  type AdminSessionCheck,
  type StaffSessionCheck,
} from "./api-rate-limit.js";

let server: Server | undefined;
let base = "";

async function start(options: {
  hops: number;
  anonymousLimit?: number;
  authenticatedLimit?: number;
  skip?: () => boolean;
  validateStaffSession: StaffSessionCheck;
  validateAdminSession: AdminSessionCheck;
}): Promise<void> {
  const app = express();
  app.set("trust proxy", options.hops);
  app.use(cookieParser());
  app.use(
    "/api",
    createGeneralApiLimiter({
      windowMs: 60_000,
      anonymousLimit: options.anonymousLimit ?? 2,
      authenticatedLimit: options.authenticatedLimit ?? 2,
      skip: options.skip,
      validateStaffSession: options.validateStaffSession,
      validateAdminSession: options.validateAdminSession,
    })
  );
  app.get("/api/ping", (_req, res) => {
    res.json({ ok: true });
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

async function hit(init: { ip?: string; cookie?: string; adminToken?: string } = {}): Promise<number> {
  const headers: Record<string, string> = {};
  if (init.ip) headers["x-forwarded-for"] = init.ip;
  if (init.cookie) headers.cookie = init.cookie;
  if (init.adminToken) headers["x-admin-token"] = init.adminToken;
  const res = await fetch(`${base}/api/ping`, { headers });
  return res.status;
}

async function statuses(count: number, init: { ip?: string; cookie?: string; adminToken?: string }): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) out.push(await hit(init));
  return out;
}

const staffOf =
  (known: Record<string, number>): StaffSessionCheck =>
  async (token) => {
    if (!token || !(token in known)) return null;
    return { userId: known[token]! };
  };

const adminOf =
  (tokens: ReadonlySet<string>): AdminSessionCheck =>
  async (token) => tokens.has(token);

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = undefined;
});

describe("general API rate limit", () => {
  it("keeps the production window and the anonymous and authenticated caps", () => {
    expect(GENERAL_API_WINDOW_MS).toBe(15 * 60 * 1000);
    expect(ANONYMOUS_API_LIMIT).toBe(300);
    expect(AUTHENTICATED_API_LIMIT).toBe(3000);
    const index = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    expect(index).toContain("createGeneralApiLimiter");
    expect(index).not.toMatch(/max:\s*100/);
    expect(index).toMatch(/max:\s*10/);
    const cookieAt = index.indexOf("app.use(cookieParser())");
    const limiterAt = index.lastIndexOf("createGeneralApiLimiter");
    expect(cookieAt).toBeGreaterThan(-1);
    expect(limiterAt).toBeGreaterThan(cookieAt);
  });

  it("does not let two staff users on one IP consume each other's limit", async () => {
    const validateStaffSession = vi.fn(staffOf({ "user-a": 11, "user-b": 22 }));
    await start({ hops: 1, validateStaffSession, validateAdminSession: adminOf(new Set()) });
    const ip = "203.0.113.10";
    expect(await statuses(2, { ip, cookie: "staffSession=user-a" })).toEqual([200, 200]);
    expect(await statuses(2, { ip, cookie: "staffSession=user-b" })).toEqual([200, 200]);
    expect(await hit({ ip, cookie: "staffSession=user-a" })).toBe(429);
    expect(await hit({ ip, cookie: "staffSession=user-b" })).toBe(429);
    expect(validateStaffSession).toHaveBeenCalledWith("user-a");
    expect(validateStaffSession).toHaveBeenCalledWith("user-b");
  });

  it("limits requests with no session by client IP", async () => {
    await start({
      hops: 1,
      validateStaffSession: staffOf({}),
      validateAdminSession: adminOf(new Set()),
    });
    expect(await statuses(2, { ip: "203.0.113.20" })).toEqual([200, 200]);
    expect(await hit({ ip: "203.0.113.20" })).toBe(429);
    expect(await hit({ ip: "203.0.113.21" })).toBe(200);
    expect(await statuses(2, { ip: "203.0.113.22", cookie: "userSession=customer-a" })).toEqual([200, 200]);
    expect(await hit({ ip: "203.0.113.22", cookie: "userSession=customer-b" })).toBe(429);
    expect(await hit({ ip: "203.0.113.22", cookie: "distributorSession=dist-a" })).toBe(429);
  });

  it("treats a forged staff or admin cookie as an anonymous IP request", async () => {
    const validateStaffSession = vi.fn(staffOf({ "user-a": 11 }));
    const validateAdminSession = vi.fn(adminOf(new Set(["admin-ok"])));
    await start({ hops: 1, validateStaffSession, validateAdminSession });
    const ip = "203.0.113.30";
    expect(await hit({ ip, cookie: "staffSession=forged-a" })).toBe(200);
    expect(await hit({ ip, cookie: "adminSession=forged-admin" })).toBe(200);
    expect(await hit({ ip, cookie: "staffSession=forged-b" })).toBe(429);
    expect(await hit({ ip })).toBe(429);
    expect(await hit({ ip, cookie: "staffSession=user-a" })).toBe(200);
    expect(await hit({ ip, cookie: "adminSession=admin-ok" })).toBe(200);
    expect(validateStaffSession).toHaveBeenCalledWith("forged-a");
    expect(validateAdminSession).toHaveBeenCalledWith("forged-admin");
    expect(validateAdminSession.mock.calls.some((call) => call[0] === "forged-b")).toBe(false);
  });

  it("gives each verified admin session its own bucket, including the x-admin-token header", async () => {
    await start({
      hops: 1,
      validateStaffSession: staffOf({}),
      validateAdminSession: adminOf(new Set(["admin-a", "admin-b"])),
    });
    const ip = "203.0.113.40";
    expect(await statuses(2, { ip, cookie: "adminSession=admin-a" })).toEqual([200, 200]);
    expect(await statuses(2, { ip, adminToken: "admin-b" })).toEqual([200, 200]);
    expect(await hit({ ip, cookie: "adminSession=admin-a" })).toBe(429);
    expect(await hit({ ip, adminToken: "admin-b" })).toBe(429);
  });

  it("uses the proxy-appended client address and ignores a spoofed left-hand entry", async () => {
    await start({
      hops: 1,
      anonymousLimit: 2,
      validateStaffSession: staffOf({}),
      validateAdminSession: adminOf(new Set()),
    });
    expect(await hit({ ip: "10.0.0.1, 192.0.2.50" })).toBe(200);
    expect(await hit({ ip: "10.0.0.9, 192.0.2.50" })).toBe(200);
    expect(await hit({ ip: "10.9.9.9, 192.0.2.50" })).toBe(429);
    expect(await hit({ ip: "10.0.0.1, 192.0.2.51" })).toBe(200);
  });

  it("ignores X-Forwarded-For when no proxy hop is trusted", async () => {
    await start({
      hops: 0,
      anonymousLimit: 2,
      validateStaffSession: staffOf({}),
      validateAdminSession: adminOf(new Set()),
    });
    expect(await hit({ ip: "198.51.100.1" })).toBe(200);
    expect(await hit({ ip: "198.51.100.2" })).toBe(200);
    expect(await hit({ ip: "198.51.100.3" })).toBe(429);
  });

  it("can skip counting when the local E2E bypass is on", async () => {
    await start({
      hops: 1,
      anonymousLimit: 1,
      skip: () => true,
      validateStaffSession: staffOf({}),
      validateAdminSession: adminOf(new Set()),
    });
    expect(await statuses(4, { ip: "203.0.113.70" })).toEqual([200, 200, 200, 200]);
  });
});
