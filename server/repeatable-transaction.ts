import type { MySqlTransactionConfig } from "drizzle-orm/mysql-core";
import { db } from "./db.js";

/**
 * Drizzle emits `SET TRANSACTION isolation level repeatable read` and then
 * `BEGIN` on the checked-out connection. That sets the next transaction only.
 * It does not change the persistent session isolation.
 */
export const REPEATABLE_READ_TRANSACTION = {
  isolationLevel: "repeatable read",
} as const satisfies MySqlTransactionConfig;

type TransactionTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Original attempt plus one retry when the caller recognizes a deadlock.
 * Each attempt is a new transaction. Lock-wait timeouts are not retried.
 */
export async function runRepeatableTransaction<T>(
  work: (tx: TransactionTx) => Promise<T>,
  retryDeadlock: (error: unknown) => boolean
): Promise<T> {
  try {
    return await db.transaction(work, REPEATABLE_READ_TRANSACTION);
  } catch (error) {
    if (!retryDeadlock(error)) throw error;
  }
  return await db.transaction(work, REPEATABLE_READ_TRANSACTION);
}
