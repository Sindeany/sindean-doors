/**
 * Retry policy for the native Drizzle repeatable-read transaction.
 * InnoDB behavior is rehearsed in scripts/bom-binding-rehearsal.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: Array<{ config: unknown; attempt: number }> = [];
const state = vi.hoisted(() => ({
  mode: "ok" as "ok" | "deadlock-once" | "deadlock-always" | "timeout",
  attempts: 0,
}));

function deadlock(): Error & { errno: number; code: string } {
  const error = new Error("Deadlock found when trying to get lock") as Error & {
    errno: number;
    code: string;
  };
  error.errno = 1213;
  error.code = "ER_LOCK_DEADLOCK";
  return error;
}

function timeout(): Error & { errno: number; code: string } {
  const error = new Error("Lock wait timeout exceeded") as Error & { errno: number; code: string };
  error.errno = 1205;
  error.code = "ER_LOCK_WAIT_TIMEOUT";
  return error;
}

vi.mock("./db.js", () => ({
  pool: {},
  db: {
    transaction: async (work: (tx: { attempt: number }) => Promise<unknown>, config: unknown) => {
      state.attempts += 1;
      calls.push({ config, attempt: state.attempts });
      if (state.mode === "deadlock-once" && state.attempts === 1) throw deadlock();
      if (state.mode === "deadlock-always") throw deadlock();
      if (state.mode === "timeout") throw timeout();
      return work({ attempt: state.attempts });
    },
  },
}));

import { isDeadlockError } from "./bom-rules.js";
import { runRepeatableTransaction } from "./repeatable-transaction.js";

beforeEach(() => {
  calls.length = 0;
  state.mode = "ok";
  state.attempts = 0;
});

describe("native repeatable-read transaction retry", () => {
  it("passes the isolation option to every Drizzle transaction", async () => {
    await expect(runRepeatableTransaction(async () => "done", isDeadlockError)).resolves.toBe("done");
    expect(calls).toEqual([
      { config: { isolationLevel: "repeatable read" }, attempt: 1 },
    ]);
  });

  it("retries a deadlock once on a new transaction and then succeeds", async () => {
    state.mode = "deadlock-once";
    const seen: number[] = [];
    await expect(
      runRepeatableTransaction(async (tx) => {
        seen.push(tx.attempt);
        return "retried";
      }, isDeadlockError)
    ).resolves.toBe("retried");
    expect(state.attempts).toBe(2);
    expect(seen).toEqual([2]);
    expect(calls.map((call) => call.config)).toEqual([
      { isolationLevel: "repeatable read" },
      { isolationLevel: "repeatable read" },
    ]);
  });

  it("does not retry a lock-wait timeout", async () => {
    state.mode = "timeout";
    await expect(runRepeatableTransaction(async () => "done", isDeadlockError)).rejects.toMatchObject({
      errno: 1205,
    });
    expect(state.attempts).toBe(1);
  });

  it("stops after the second deadlock and does not commit the failed attempts", async () => {
    state.mode = "deadlock-always";
    const writes: number[] = [];
    await expect(
      runRepeatableTransaction(async (tx) => {
        writes.push(tx.attempt);
        return "committed";
      }, isDeadlockError)
    ).rejects.toMatchObject({ errno: 1213 });
    expect(state.attempts).toBe(2);
    expect(writes).toEqual([]);
  });
});
