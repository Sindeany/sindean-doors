/**
 * Rehearsal connection allowlist.
 * These cases never open a database connection.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { inspectRehearsalTarget } from "../scripts/payment-idempotency-rehearsal.js";

const valid = "mysql://rehearsal:local-secret@127.0.0.1:3318/";

describe("rehearsal connection allowlist", () => {
  it("accepts only the loopback test endpoint and returns explicit fields", () => {
    const result = inspectRehearsalTarget(valid);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.target).toEqual({
        host: "127.0.0.1",
        port: 3318,
        user: "rehearsal",
        password: "local-secret",
      });
      expect(Object.keys(result.target).sort()).toEqual(["host", "password", "port", "user"]);
    }
  });

  it("rejects socketPath and any other query before a connection exists", () => {
    expect(inspectRehearsalTarget(`${valid}?socketPath=/tmp/mysql.sock`).ok).toBe(false);
    expect(inspectRehearsalTarget(`${valid}?charset=utf8mb4`).ok).toBe(false);
    expect(inspectRehearsalTarget("mysql://rehearsal:local-secret@127.0.0.1:3318/?socketPath=/tmp/mysql.sock").ok).toBe(
      false
    );
  });

  it("rejects a remote host, the factory port, the production database, and a fragment", () => {
    expect(inspectRehearsalTarget("mysql://rehearsal:local-secret@db.example.com:3317/").ok).toBe(false);
    expect(inspectRehearsalTarget("mysql://rehearsal:local-secret@127.0.0.1:3306/").ok).toBe(false);
    expect(inspectRehearsalTarget("mysql://rehearsal:local-secret@127.0.0.1:3318/sindian_doors").ok).toBe(false);
    expect(inspectRehearsalTarget("mysql://rehearsal:local-secret@127.0.0.1:3318/sindian_doors_staging").ok).toBe(false);
    expect(inspectRehearsalTarget("mysql://rehearsal:local-secret@127.0.0.1:3317/").ok).toBe(false);
    expect(inspectRehearsalTarget("mysql://rehearsal:local-secret@127.0.0.1:3318/#frag").ok).toBe(false);
  });

  it("builds connections from validated options and does not print raw driver errors", () => {
    const source = readFileSync("scripts/payment-idempotency-rehearsal.ts", "utf8");
    const inspectAt = source.indexOf("inspectRehearsalTarget(raw)");
    const connectAt = source.indexOf("mysql.createConnection(");
    expect(inspectAt).toBeGreaterThan(-1);
    expect(connectAt).toBeGreaterThan(inspectAt);
    expect(source).toContain("tcpOptions(target, target.user, target.password)");
    expect(source).not.toContain("createConnection(raw");
    expect(source).not.toContain("target.href");
    expect(source).not.toContain("socketPath:");
    expect(source).not.toContain('console.error("REHEARSAL FAILED:", error)');
    expect(source).not.toContain("console.error(error)");
  });
});
