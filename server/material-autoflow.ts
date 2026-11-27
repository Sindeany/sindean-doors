import { eq, inArray } from "drizzle-orm";
import * as schema from "../drizzle/schema.js";
import {
  BomDomainError,
  bindApprovedOrderBomRuleSet,
  createOrderBomSnapshot,
  isDeadlockError,
} from "./bom-rules.js";
import { db } from "./db.js";
import { getFactorySettings } from "./factory-settings.js";
import { runRepeatableTransaction } from "./repeatable-transaction.js";
import { ReservationError, reserveOrder } from "./reservation.js";
import { materialAlerts } from "../shared/material-alerts.js";

/**
 * Material preparation that follows admin approval: bind rules (when approval ran without them),
 * freeze the BOM snapshot, and reserve stock. Every step is idempotent and runs in its own
 * transaction after the approval commit, so a failure never undoes or blocks the approval.
 * The same function is the manual fallback ("إعادة محاولة تجهيز المواد"): calling it again never
 * duplicates a snapshot or a reservation (both are keyed per order / per snapshot line), and it
 * never issues stock — the physical issue stays a separate click by the stock manager.
 */
export type MaterialAutoflowResult = {
  orderId: number;
  binding: "bound" | "already_bound" | "not_bound" | "skipped";
  snapshot: "created" | "exists" | "failed" | "skipped";
  reservation: "fully_reserved" | "partially_reserved" | "pending_materials" | "failed" | "skipped";
  materialState: string | null;
  issues: string[];
  alerts: string[];
};

const RESERVABLE = new Set(["pending_materials", "partially_reserved"]);

/** Best effort: a step failure becomes an issue line for the screen; the next step decides on fresh state. */
function issueText(error: unknown): string {
  if (error instanceof BomDomainError || error instanceof ReservationError) return error.message;
  console.error("[material-autoflow]", error);
  return "تعذر إكمال تجهيز المواد تلقائياً؛ أعد المحاولة من مكتب صرف المواد";
}

type Reader = Pick<typeof db, "select">;

/** Reads run in a short transaction so they see one consistent state per step. */
function read<T>(work: (reader: Reader) => Promise<T>): Promise<T> {
  return db.transaction((tx) => work(tx));
}

async function readOrderWith(reader: Reader, orderId: number) {
  const [order] = await reader
    .select({
      id: schema.doorOrders.id,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      approvedBomRuleSetId: schema.doorOrders.approvedBomRuleSetId,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .limit(1);
  return order ?? null;
}

const readOrder = (orderId: number) => read((reader) => readOrderWith(reader, orderId));

async function hasSnapshot(orderId: number): Promise<boolean> {
  return read((reader) => hasSnapshotWith(reader, orderId));
}

async function hasSnapshotWith(reader: Reader, orderId: number): Promise<boolean> {
  const [row] = await reader
    .select({ id: schema.bomSnapshots.id })
    .from(schema.bomSnapshots)
    .where(eq(schema.bomSnapshots.doorOrderId, orderId))
    .limit(1);
  return Boolean(row);
}

export async function runMaterialAutoflow(
  orderId: number,
  actorStaffUserId: number
): Promise<MaterialAutoflowResult> {
  const settings = await getFactorySettings();
  const result: MaterialAutoflowResult = {
    orderId,
    binding: "skipped",
    snapshot: "skipped",
    reservation: "skipped",
    materialState: null,
    issues: [],
    alerts: [],
  };
  let order = await readOrder(orderId);
  if (!order || order.commercialStatus !== "approved") {
    if (order) result.issues.push("الطلب غير معتمد");
    result.materialState = order?.materialState ?? null;
    return result;
  }
  if (order.materialState === "released") {
    result.materialState = order.materialState;
    return result;
  }

  let snapshotExists = await hasSnapshot(orderId);

  // 1. Binding (only for orders approved without one under warn/off).
  if (order.approvedBomRuleSetId != null) {
    result.binding = "already_bound";
  } else if (!snapshotExists) {
    try {
      const bound = await runRepeatableTransaction(
        (tx) => bindApprovedOrderBomRuleSet(tx, orderId, actorStaffUserId),
        isDeadlockError
      );
      result.binding = bound.applied ? "bound" : "already_bound";
    } catch (error) {
      result.binding = "not_bound";
      result.issues.push(issueText(error));
    }
  }

  // 2. Snapshot.
  if (!snapshotExists && (result.binding === "bound" || result.binding === "already_bound")) {
    try {
      const snapshot = await runRepeatableTransaction(
        (tx) => createOrderBomSnapshot(tx, orderId, actorStaffUserId),
        isDeadlockError
      );
      result.snapshot = snapshot.created ? "created" : "exists";
      snapshotExists = true;
    } catch (error) {
      result.snapshot = "failed";
      result.issues.push(issueText(error));
    }
  } else if (snapshotExists) {
    result.snapshot = "exists";
  }

  // 3. Reservation (partial when stock is short; never issues stock).
  order = (await readOrder(orderId)) ?? order;
  if (snapshotExists && RESERVABLE.has(order.materialState)) {
    try {
      const reserved = await reserveOrder(actorStaffUserId, orderId, Date.now(), {
        advanceGate: settings.approvalAdvanceGate,
      });
      result.reservation = reserved.materialState;
    } catch (error) {
      result.reservation = "failed";
      result.issues.push(issueText(error));
    }
  } else if (order.materialState === "fully_reserved") {
    result.reservation = "fully_reserved";
  }

  order = (await readOrder(orderId)) ?? order;
  result.materialState = order.materialState;
  result.alerts = materialAlerts({
    commercialStatus: order.commercialStatus,
    materialState: order.materialState,
    approvedBomRuleSetId: order.approvedBomRuleSetId,
    hasSnapshot: snapshotExists,
    advanceGate: settings.approvalAdvanceGate,
  });
  return result;
}

/** Alerts for many orders at once (lists). One query for snapshots; settings read once. */
export async function materialAlertsForOrders(
  orders: ReadonlyArray<{
    id: number;
    commercialStatus: string | null;
    materialState: string | null;
    approvedBomRuleSetId: number | null;
  }>,
  advanceGate: "block" | "warn"
): Promise<Map<number, string[]>> {
  const approved = orders.filter((order) => order.commercialStatus === "approved" && order.materialState !== "released");
  const alerts = new Map<number, string[]>();
  if (approved.length === 0) return alerts;
  const rows = await read((reader) =>
    reader
      .select({ doorOrderId: schema.bomSnapshots.doorOrderId })
      .from(schema.bomSnapshots)
      .where(inArray(schema.bomSnapshots.doorOrderId, approved.map((order) => order.id)))
  );
  const withSnapshot = new Set((Array.isArray(rows) ? rows : []).map((row) => row.doorOrderId));
  for (const order of approved) {
    const list = materialAlerts({ ...order, hasSnapshot: withSnapshot.has(order.id), advanceGate });
    if (list.length > 0) alerts.set(order.id, list);
  }
  return alerts;
}
