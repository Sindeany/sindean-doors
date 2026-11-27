import { and, asc, desc, eq, inArray } from "drizzle-orm";
import * as schema from "../drizzle/schema.js";
import { AdvancePaymentError, requiredAdvanceMinor } from "./advance-payment.js";
import { BOM_SNAPSHOT_CREATED_EVENT } from "./bom-rules.js";
import {
  ReservationError,
  conflictFromReservationDatabaseError,
  withReservationAllocator,
  type ReservationTx,
} from "./reservation.js";
import { db } from "./db.js";
import { bomCoverageGaps, jsonRecord } from "../shared/order-specification.js";

/**
 * Material Release issues a fully reserved order's committed materials to production.
 * It is not Commercial Release. current_qty and reserved_qty fall by the same
 * issued quantity. Reservation rows stay, with status consumed and the issued
 * quantity preserved. The captured reservation advance policy is the only policy read.
 */

export const MATERIAL_RELEASE_COMPLETED_EVENT = "order.material_release.completed";

const IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;

export class MaterialReleaseError extends Error {
  readonly code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST";

  constructor(code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST", message: string) {
    super(message);
    this.name = "MaterialReleaseError";
    this.code = code;
  }
}

export type MaterialReleaseActor = { userId: number; name: string };

export type MaterialReleaseLine = {
  reservationLineId: number;
  bomSnapshotLineId: number;
  inventoryItemId: number;
  issuedQty: number;
  unit: string;
  inventoryTransactionId: number;
};

export type MaterialReleaseResult = {
  applied: boolean;
  orderId: number;
  canonicalNumber: string;
  materialReleaseId: number;
  materialIssueId: number;
  bomSnapshotId: number;
  advancePolicyId: number;
  materialState: "released";
  commercialStatus: "approved";
  lines: MaterialReleaseLine[];
};

type ReleaseRow = {
  id: number;
  doorOrderId: number;
  bomSnapshotId: number;
  advancePolicyId: number;
  idempotencyKey: string;
};

function conflict(message: string): never {
  throw new MaterialReleaseError("CONFLICT", message);
}

function insertIdOf(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = Number((header as { insertId?: number } | undefined)?.insertId);
  return Number.isInteger(insertId) && insertId > 0 ? insertId : 0;
}

export function assertIdempotencyKey(value: string): string {
  const key = value.trim();
  if (!IDEMPOTENCY_KEY.test(key)) {
    throw new MaterialReleaseError("BAD_REQUEST", "مفتاح منع التكرار غير صالح");
  }
  return key;
}

function requireActor(actor: MaterialReleaseActor): void {
  if (!Number.isInteger(actor.userId) || actor.userId <= 0 || actor.name.trim().length === 0) {
    conflict("هوية الموظف غير صالحة");
  }
}

function snapshotAuditMatches(afterJson: unknown, snapshotId: number): boolean {
  const after = afterJson as { snapshotId?: unknown } | null;
  return after?.snapshotId === snapshotId;
}

function isoDate(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

async function paidMinor(tx: ReservationTx, orderId: number): Promise<bigint> {
  const rows = await tx
    .select({ amountMinor: schema.orderPayments.amountMinor })
    .from(schema.orderPayments)
    .where(eq(schema.orderPayments.doorOrderId, orderId));
  let total = 0n;
  for (const row of rows) {
    if (typeof row.amountMinor !== "bigint" || row.amountMinor <= 0n) conflict("دفعة غير صالحة");
    total += row.amountMinor;
  }
  return total;
}

async function releaseByOrder(tx: ReservationTx, orderId: number): Promise<ReleaseRow | null> {
  const [row] = await tx
    .select({
      id: schema.materialReleases.id,
      doorOrderId: schema.materialReleases.doorOrderId,
      bomSnapshotId: schema.materialReleases.bomSnapshotId,
      advancePolicyId: schema.materialReleases.advancePolicyId,
      idempotencyKey: schema.materialReleases.idempotencyKey,
    })
    .from(schema.materialReleases)
    .where(eq(schema.materialReleases.doorOrderId, orderId))
    .limit(1);
  return row ?? null;
}

async function releaseByKey(tx: ReservationTx, key: string): Promise<ReleaseRow | null> {
  const [row] = await tx
    .select({
      id: schema.materialReleases.id,
      doorOrderId: schema.materialReleases.doorOrderId,
      bomSnapshotId: schema.materialReleases.bomSnapshotId,
      advancePolicyId: schema.materialReleases.advancePolicyId,
      idempotencyKey: schema.materialReleases.idempotencyKey,
    })
    .from(schema.materialReleases)
    .where(eq(schema.materialReleases.idempotencyKey, key))
    .limit(1);
  return row ?? null;
}

async function completedLines(tx: ReservationTx, issueId: number): Promise<MaterialReleaseLine[]> {
  return tx
    .select({
      reservationLineId: schema.materialIssueLines.reservationLineId,
      bomSnapshotLineId: schema.materialIssueLines.bomSnapshotLineId,
      inventoryItemId: schema.materialIssueLines.inventoryItemId,
      issuedQty: schema.materialIssueLines.issuedQty,
      unit: schema.materialIssueLines.unit,
      inventoryTransactionId: schema.materialIssueLines.inventoryTransactionId,
    })
    .from(schema.materialIssueLines)
    .where(eq(schema.materialIssueLines.materialIssueId, issueId))
    .orderBy(asc(schema.materialIssueLines.id));
}

async function provenRelease(
  tx: ReservationTx,
  order: {
    id: number;
    canonicalNumber: string | null;
    commercialStatus: string | null;
    materialState: string;
    reservationAdvancePolicyId: number | null;
  },
  release: ReleaseRow
): Promise<MaterialReleaseResult> {
  if (
    order.commercialStatus !== "approved" ||
    order.materialState !== "released" ||
    !order.canonicalNumber ||
    order.reservationAdvancePolicyId == null ||
    order.reservationAdvancePolicyId !== release.advancePolicyId
  ) {
    conflict("سجل صرف المواد غير مكتمل");
  }
  const [snapshot] = await tx
    .select({ id: schema.bomSnapshots.id })
    .from(schema.bomSnapshots)
    .where(eq(schema.bomSnapshots.doorOrderId, order.id))
    .limit(1);
  if (!snapshot || snapshot.id !== release.bomSnapshotId) conflict("سجل صرف المواد غير مكتمل");
  const [issue] = await tx
    .select({ id: schema.materialIssues.id })
    .from(schema.materialIssues)
    .where(eq(schema.materialIssues.materialReleaseId, release.id))
    .limit(1);
  if (!issue) conflict("سجل صرف المواد غير مكتمل");
  const [audit] = await tx
    .select({ afterJson: schema.auditEvents.afterJson })
    .from(schema.auditEvents)
    .where(
      and(
        eq(schema.auditEvents.entityType, "door_order"),
        eq(schema.auditEvents.entityId, order.id),
        eq(schema.auditEvents.eventType, MATERIAL_RELEASE_COMPLETED_EVENT)
      )
    )
    .limit(1);
  const after = audit?.afterJson as { materialReleaseId?: unknown } | null;
  if (!audit || after?.materialReleaseId !== release.id) conflict("سجل صرف المواد غير مكتمل");
  const lines = await completedLines(tx, issue.id);
  const requirements = await tx
    .select({ id: schema.bomSnapshotLines.id, requiredQty: schema.bomSnapshotLines.requiredQty })
    .from(schema.bomSnapshotLines)
    .where(eq(schema.bomSnapshotLines.snapshotId, snapshot.id));
  const consumed = await tx
    .select({
      id: schema.reservationLines.id,
      bomSnapshotLineId: schema.reservationLines.bomSnapshotLineId,
      reservedQty: schema.reservationLines.reservedQty,
      status: schema.reservationLines.status,
    })
    .from(schema.reservationLines)
    .where(eq(schema.reservationLines.doorOrderId, order.id));
  if (lines.length !== requirements.length || consumed.length !== requirements.length) {
    conflict("سجل صرف المواد غير مكتمل");
  }
  const lineByReservation = new Map(lines.map((line) => [line.reservationLineId, line]));
  for (const requirement of requirements) {
    const row = consumed.find((item) => item.bomSnapshotLineId === requirement.id);
    const issued = row ? lineByReservation.get(row.id) : undefined;
    if (
      !row ||
      row.status !== "consumed" ||
      row.reservedQty !== requirement.requiredQty ||
      !issued ||
      issued.issuedQty !== requirement.requiredQty
    ) {
      conflict("سجل صرف المواد غير مكتمل");
    }
  }
  return {
    applied: false,
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    materialReleaseId: release.id,
    materialIssueId: issue.id,
    bomSnapshotId: release.bomSnapshotId,
    advancePolicyId: release.advancePolicyId,
    materialState: "released",
    commercialStatus: "approved",
    lines,
  };
}

async function releaseInTx(
  tx: ReservationTx,
  actor: MaterialReleaseActor,
  orderId: number,
  idempotencyKey: string,
  now: number,
  advanceGate: "block" | "warn" = "block"
): Promise<MaterialReleaseResult> {
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
      reservationAdvancePolicyId: schema.doorOrders.reservationAdvancePolicyId,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .for("update")
    .limit(1);
  if (!order) throw new MaterialReleaseError("NOT_FOUND", "الطلب غير موجود");
  if (order.commercialStatus == null || !order.canonicalNumber) {
    conflict("هذا الطلب ليس على دورة الاعتماد التجارية");
  }

  const byKey = await releaseByKey(tx, idempotencyKey);
  const byOrder = await releaseByOrder(tx, order.id);
  if (byKey && byKey.doorOrderId !== order.id) conflict("مفتاح منع التكرار مستخدم لطلب آخر");
  if (byOrder && byOrder.idempotencyKey !== idempotencyKey) conflict("الطلب صُرف بمفتاح آخر");
  if (byOrder && byKey && byOrder.id === byKey.id) return provenRelease(tx, order, byOrder);
  if (order.materialState === "released" || byOrder || byKey) conflict("سجل صرف المواد غير مكتمل");
  if (order.commercialStatus !== "approved") conflict("لا يمكن صرف المواد إلا لطلب معتمد");
  if (order.materialState !== "fully_reserved") conflict("لا يمكن صرف المواد إلا بعد اكتمال الحجز");
  // warn: the release is not tied to the advance. The record still names a policy (column is
  // mandatory): the one frozen at reservation, else the current published one.
  let releasePolicyId: number | null = order.reservationAdvancePolicyId;
  if (advanceGate === "warn" && releasePolicyId == null) {
    const [current] = await tx
      .select({ id: schema.advancePolicies.id })
      .from(schema.advancePolicies)
      .where(eq(schema.advancePolicies.isCurrent, 1))
      .limit(1);
    releasePolicyId = current?.id ?? null;
    if (releasePolicyId == null) {
      conflict("لا توجد سياسة دفعة مقدمة منشورة؛ انشر سياسة من إعدادات المصنع ثم أعد المحاولة");
    }
  }
  if (releasePolicyId == null) conflict("لا توجد سياسة دفعة مقدمة مثبتة للحجز");
  if (advanceGate === "block" && (order.acceptedTotalMinor == null || order.acceptedTotalMinor <= 0n)) {
    conflict("إجمالي القبول غير صالح");
  }

  const [snapshot] = await tx
    .select({ id: schema.bomSnapshots.id })
    .from(schema.bomSnapshots)
    .where(eq(schema.bomSnapshots.doorOrderId, order.id))
    .for("update")
    .limit(1);
  if (!snapshot) conflict("لا توجد لقطة مواد للطلب");
  const [audit] = await tx
    .select({ afterJson: schema.auditEvents.afterJson })
    .from(schema.auditEvents)
    .where(
      and(
        eq(schema.auditEvents.entityType, "door_order"),
        eq(schema.auditEvents.entityId, order.id),
        eq(schema.auditEvents.eventType, BOM_SNAPSHOT_CREATED_EVENT)
      )
    )
    .limit(1);
  if (!audit || !snapshotAuditMatches(audit.afterJson, snapshot.id)) {
    conflict("لقطة المواد بلا سجل تدقيق مطابق");
  }

  const requirements = await tx
    .select({
      id: schema.bomSnapshotLines.id,
      lineNumber: schema.bomSnapshotLines.lineNumber,
      inventoryItemId: schema.bomSnapshotLines.inventoryItemId,
      requiredQty: schema.bomSnapshotLines.requiredQty,
      unit: schema.bomSnapshotLines.unit,
    })
    .from(schema.bomSnapshotLines)
    .where(eq(schema.bomSnapshotLines.snapshotId, snapshot.id))
    .orderBy(asc(schema.bomSnapshotLines.lineNumber), asc(schema.bomSnapshotLines.id));
  if (requirements.length === 0) conflict("لقطة المواد بلا متطلبات");

  const reservations = await tx
    .select({
      id: schema.reservationLines.id,
      bomSnapshotLineId: schema.reservationLines.bomSnapshotLineId,
      inventoryItemId: schema.reservationLines.inventoryItemId,
      reservedQty: schema.reservationLines.reservedQty,
      status: schema.reservationLines.status,
    })
    .from(schema.reservationLines)
    .where(eq(schema.reservationLines.doorOrderId, order.id))
    .orderBy(asc(schema.reservationLines.id))
    .for("update");
  if (reservations.length !== requirements.length) conflict("الحجز لا يطابق لقطة المواد");
  const reservationByLine = new Map(reservations.map((row) => [row.bomSnapshotLineId, row]));
  if (reservationByLine.size !== reservations.length) conflict("سجل الحجز مكرر لنفس بند اللقطة");

  const itemIds = [...new Set(requirements.map((line) => line.inventoryItemId))].sort((a, b) => a - b);
  const items = new Map<number, { id: number; unit: string; currentQty: number; reservedQty: number }>();
  for (const itemId of itemIds) {
    const [item] = await tx
      .select({
        id: schema.inventoryItems.id,
        unit: schema.inventoryItems.unit,
        currentQty: schema.inventoryItems.currentQty,
        reservedQty: schema.inventoryItems.reservedQty,
      })
      .from(schema.inventoryItems)
      .where(eq(schema.inventoryItems.id, itemId))
      .for("update")
      .limit(1);
    if (!item) conflict("مادة اللقطة غير موجودة في المخزون");
    items.set(itemId, item);
  }

  for (const requirement of requirements) {
    if (!Number.isInteger(requirement.requiredQty) || requirement.requiredQty <= 0) {
      conflict("كمية لقطة المواد غير صالحة");
    }
    const reservation = reservationByLine.get(requirement.id);
    const item = items.get(requirement.inventoryItemId);
    if (!reservation || !item) conflict("بند اللقطة بلا حجز فعال");
    if (reservation.status !== "active") conflict("لا يمكن صرف حجز غير فعال");
    if (reservation.reservedQty !== requirement.requiredQty) conflict("كمية الحجز لا تطابق احتياج اللقطة");
    if (reservation.inventoryItemId !== requirement.inventoryItemId || item.unit !== requirement.unit) {
      conflict("بند الحجز لا يطابق لقطة المواد");
    }
  }

  const active = await tx
    .select({
      inventoryItemId: schema.reservationLines.inventoryItemId,
      reservedQty: schema.reservationLines.reservedQty,
      doorOrderId: schema.reservationLines.doorOrderId,
    })
    .from(schema.reservationLines)
    .where(
      and(inArray(schema.reservationLines.inventoryItemId, itemIds), eq(schema.reservationLines.status, "active"))
    );
  for (const itemId of itemIds) {
    const sum = active
      .filter((line) => line.inventoryItemId === itemId)
      .reduce((total, line) => total + line.reservedQty, 0);
    if (items.get(itemId)!.reservedQty !== sum) conflict("ذاكرة الحجز لا تطابق سطور الحجز");
  }

  const [policy] = await tx
    .select({ requiredAdvanceBps: schema.advancePolicies.requiredAdvanceBps })
    .from(schema.advancePolicies)
    .where(eq(schema.advancePolicies.id, releasePolicyId))
    .limit(1);
  if (
    !policy ||
    !Number.isInteger(policy.requiredAdvanceBps) ||
    policy.requiredAdvanceBps < 0 ||
    policy.requiredAdvanceBps > 10000
  ) {
    conflict("سياسة الدفعة المقدمة المثبتة غير صالحة");
  }
  if (advanceGate === "block") {
    let required = 0n;
    try {
      required = requiredAdvanceMinor(order.acceptedTotalMinor as bigint, policy.requiredAdvanceBps);
    } catch (error) {
      if (error instanceof AdvancePaymentError) conflict("الدفعة المقدمة غير مكتملة");
      throw error;
    }
    if ((await paidMinor(tx, order.id)) < required) conflict("الدفعة المقدمة غير مكتملة");
  }

  const releaseInsert = await tx.insert(schema.materialReleases).values({
    doorOrderId: order.id,
    bomSnapshotId: snapshot.id,
    advancePolicyId: releasePolicyId,
    idempotencyKey,
    releasedByStaffUserId: actor.userId,
    releasedAt: now,
    createdAt: now,
  });
  const materialReleaseId = insertIdOf(releaseInsert);
  if (materialReleaseId <= 0) throw new Error("material release id was not created");
  const issueInsert = await tx.insert(schema.materialIssues).values({
    materialReleaseId,
    issuedByStaffUserId: actor.userId,
    issuedAt: now,
    createdAt: now,
  });
  const materialIssueId = insertIdOf(issueInsert);
  if (materialIssueId <= 0) throw new Error("material issue id was not created");

  const issuedByItem = new Map<number, number>();
  const lines: MaterialReleaseLine[] = [];
  const running = new Map(itemIds.map((id) => [id, items.get(id)!.currentQty]));
  for (const requirement of requirements) {
    const reservation = reservationByLine.get(requirement.id)!;
    const balanceBefore = running.get(requirement.inventoryItemId)!;
    const balanceAfter = balanceBefore - requirement.requiredQty;
    if (balanceAfter < 0) conflict("الكمية المتاحة في المخزون غير كافية");
    const txInsert = await tx.insert(schema.inventoryTransactions).values({
      itemId: requirement.inventoryItemId,
      type: "consume",
      quantity: requirement.requiredQty,
      balanceBefore,
      balanceAfter,
      reference: order.canonicalNumber,
      note: `material-release:${materialReleaseId}`,
      performedBy: actor.name.slice(0, 255),
      staffUserId: actor.userId,
      date: isoDate(now),
      createdAt: now,
    });
    const inventoryTransactionId = insertIdOf(txInsert);
    if (inventoryTransactionId <= 0) throw new Error("inventory transaction id was not created");
    const lineInsert = await tx.insert(schema.materialIssueLines).values({
      materialIssueId,
      reservationLineId: reservation.id,
      bomSnapshotLineId: requirement.id,
      inventoryItemId: requirement.inventoryItemId,
      issuedQty: requirement.requiredQty,
      unit: requirement.unit,
      inventoryTransactionId,
      createdAt: now,
    });
    if (insertIdOf(lineInsert) <= 0) throw new Error("material issue line id was not created");
    await tx
      .update(schema.reservationLines)
      .set({ status: "consumed", updatedAt: now })
      .where(eq(schema.reservationLines.id, reservation.id));
    running.set(requirement.inventoryItemId, balanceAfter);
    issuedByItem.set(
      requirement.inventoryItemId,
      (issuedByItem.get(requirement.inventoryItemId) ?? 0) + requirement.requiredQty
    );
    lines.push({
      reservationLineId: reservation.id,
      bomSnapshotLineId: requirement.id,
      inventoryItemId: requirement.inventoryItemId,
      issuedQty: requirement.requiredQty,
      unit: requirement.unit,
      inventoryTransactionId,
    });
  }

  for (const itemId of itemIds) {
    const item = items.get(itemId)!;
    const issueQty = issuedByItem.get(itemId) ?? 0;
    const currentQty = item.currentQty - issueQty;
    const reservedQty = item.reservedQty - issueQty;
    if (currentQty < 0 || reservedQty < 0 || reservedQty > currentQty) {
      conflict("تعارض في صرف المخزون");
    }
    await tx
      .update(schema.inventoryItems)
      .set({ currentQty, reservedQty, lastConsumed: isoDate(now), updatedAt: now })
      .where(eq(schema.inventoryItems.id, itemId));
  }

  // warn mode may release an order whose reservation froze no policy; record the one used so the
  // idempotent replay (provenRelease) sees the same policy on the order and on the release.
  await tx
    .update(schema.doorOrders)
    .set({
      materialState: "released",
      ...(order.reservationAdvancePolicyId == null ? { reservationAdvancePolicyId: releasePolicyId } : {}),
      updatedAt: now,
    })
    .where(eq(schema.doorOrders.id, order.id));
  await tx.insert(schema.auditEvents).values({
    eventType: MATERIAL_RELEASE_COMPLETED_EVENT,
    entityType: "door_order",
    entityId: order.id,
    canonicalNumber: order.canonicalNumber,
    actorStaffUserId: actor.userId,
    occurredAt: now,
    beforeJson: { materialState: order.materialState },
    afterJson: {
      materialReleaseId,
      materialIssueId,
      bomSnapshotId: snapshot.id,
      advancePolicyId: releasePolicyId,
      idempotencyKey,
      materialState: "released",
      lines,
    },
  });

  return {
    applied: true,
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    materialReleaseId,
    materialIssueId,
    bomSnapshotId: snapshot.id,
    advancePolicyId: releasePolicyId as number,
    materialState: "released",
    commercialStatus: "approved",
    lines,
  };
}

export type MaterialReleaseOptions = { advanceGate?: "block" | "warn" };

export async function releaseMaterials(
  actor: MaterialReleaseActor,
  orderId: number,
  idempotencyKeyInput: string,
  now = Date.now(),
  options: MaterialReleaseOptions = {}
): Promise<MaterialReleaseResult> {
  requireActor(actor);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new MaterialReleaseError("BAD_REQUEST", "رقم الطلب غير صالح");
  }
  const idempotencyKey = assertIdempotencyKey(idempotencyKeyInput);
  const advanceGate = options.advanceGate ?? "block";
  try {
    return await withReservationAllocator((connDb) =>
      connDb.transaction((tx) => releaseInTx(tx, actor, orderId, idempotencyKey, now, advanceGate))
    );
  } catch (error) {
    if (error instanceof MaterialReleaseError) throw error;
    if (error instanceof ReservationError) {
      throw new MaterialReleaseError(error.code === "NOT_FOUND" ? "NOT_FOUND" : "CONFLICT", "تعارض في صرف المواد");
    }
    const dbConflict = conflictFromReservationDatabaseError(error);
    if (dbConflict) throw new MaterialReleaseError("CONFLICT", "تعارض في صرف المواد");
    throw error;
  }
}

export async function materialReleaseStatus(orderId: number): Promise<{
  released: boolean;
  orderId: number;
  canonicalNumber: string;
  materialState: string;
  commercialStatus: string;
  release: MaterialReleaseResult | null;
}> {
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new MaterialReleaseError("BAD_REQUEST", "رقم الطلب غير صالح");
  }
  const [order] = await db
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      reservationAdvancePolicyId: schema.doorOrders.reservationAdvancePolicyId,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .limit(1);
  if (!order) throw new MaterialReleaseError("NOT_FOUND", "الطلب غير موجود");
  if (order.commercialStatus == null || !order.canonicalNumber) {
    conflict("هذا الطلب ليس على دورة الاعتماد التجارية");
  }
  const release = await releaseByOrder(db, order.id);
  if (order.materialState === "released" || release) {
    if (!release) conflict("سجل صرف المواد غير مكتمل");
    const proven = await provenRelease(db, order, release);
    return {
      released: true,
      orderId: order.id,
      canonicalNumber: order.canonicalNumber,
      materialState: order.materialState,
      commercialStatus: order.commercialStatus,
      release: proven,
    };
  }
  return {
    released: false,
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    materialState: order.materialState,
    commercialStatus: order.commercialStatus,
    release: null,
  };
}

export type MaterialReleaseQueueItem = {
  id: number;
  canonicalNumber: string;
  customerName: string;
  customerPhone: string;
  productName: string;
  totalDoors: number;
  commercialStatus: string;
  materialState: string;
  canRelease: boolean;
  /** A team started work on this order while its materials were still unreleased. */
  productionStartedBeforeRelease: boolean;
  approvedBomRuleSetId: number | null;
  createdAt: number;
};

export type MaterialReleaseDeskLine = {
  snapshotLineId: number;
  lineNumber: number;
  inventoryItemId: number;
  itemCode: string;
  itemName: string;
  unit: string;
  requiredQty: number;
  reservedQty: number;
  currentQty: number;
  availableQty: number;
  shortageQty: number;
  isReserved: boolean;
  itemCategory: string | null;
};

export type MaterialReleaseDeskDetails = {
  order: {
    id: number;
    canonicalNumber: string;
    customerName: string;
    customerPhone: string;
    productName: string;
    totalDoors: number;
    commercialStatus: string;
    materialState: string;
    acceptedTotalMinor: string | null;
    createdAt: number;
    /** Approved specification, read-only, for the stock manager to see what is being prepared. */
    selections: Record<string, unknown> | null;
    dimensions: Record<string, unknown> | null;
    notes: string | null;
  };
  /** Advisory: components the order selects that the approved snapshot does not cover. */
  coverageGaps: string[];
  advance: {
    policyId: number | null;
    requiredAdvanceBps: number | null;
    requiredAdvanceMinor: string | null;
    paidMinor: string;
    satisfied: boolean;
    shortfallMinor: string | null;
  };
  snapshot: {
    id: number;
    ruleSetVersion: number;
    lineageCode: string;
    lines: MaterialReleaseDeskLine[];
  } | null;
  release: {
    released: boolean;
    materialReleaseId: number | null;
    materialIssueId: number | null;
    releasedAt: number | null;
    releasedByName: string | null;
    idempotencyKey: string | null;
  };
  canRelease: boolean;
  canReserve: boolean;
  blockingReason: string | null;
};

export async function readMaterialReleaseQueue(
  reader: Pick<typeof db, "select">,
  filter?: {
    status?: "all" | "ready_for_release" | "pending_reservation" | "partially_reserved" | "released";
    search?: string;
  }
): Promise<MaterialReleaseQueueItem[]> {
  const allowedStates = ["pending_materials", "partially_reserved", "fully_reserved", "released"] as const;

  const rows = await reader
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      customerName: schema.doorOrders.customerName,
      customerPhone: schema.doorOrders.customerPhone,
      productName: schema.doorOrders.productName,
      totalDoors: schema.doorOrders.totalDoors,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      approvedBomRuleSetId: schema.doorOrders.approvedBomRuleSetId,
      createdAt: schema.doorOrders.createdAt,
    })
    .from(schema.doorOrders)
    .where(
      and(
        eq(schema.doorOrders.commercialStatus, "approved"),
        inArray(schema.doorOrders.materialState, allowedStates)
      )
    )
    .orderBy(desc(schema.doorOrders.createdAt));

  let items: MaterialReleaseQueueItem[] = rows
    .filter((row): row is typeof row & { canonicalNumber: string; commercialStatus: string } =>
      Boolean(row.canonicalNumber && row.commercialStatus)
    )
    .map((row) => ({
      id: row.id,
      canonicalNumber: row.canonicalNumber,
      customerName: row.customerName ?? "",
      customerPhone: row.customerPhone ?? "",
      productName: row.productName ?? "",
      totalDoors: row.totalDoors ?? 1,
      commercialStatus: row.commercialStatus,
      materialState: row.materialState,
      canRelease: row.commercialStatus === "approved" && row.materialState === "fully_reserved",
      productionStartedBeforeRelease: false,
      approvedBomRuleSetId: row.approvedBomRuleSetId ?? null,
      createdAt: Number(row.createdAt),
    }));

  const unreleasedIds = items.filter((item) => item.materialState !== "released").map((item) => item.id);
  if (unreleasedIds.length > 0) {
    const workOrders = await reader
      .select({
        orderId: schema.workOrders.orderId,
        status: schema.workOrders.status,
        deptTasks: schema.workOrders.deptTasks,
      })
      .from(schema.workOrders)
      .where(inArray(schema.workOrders.orderId, unreleasedIds));
    const started = new Set<number>();
    for (const wo of Array.isArray(workOrders) ? workOrders : []) {
      if (wo.status === "cancelled") continue;
      const tasks = Array.isArray(wo.deptTasks) ? (wo.deptTasks as Array<{ status?: unknown }>) : [];
      if (tasks.some((task) => task?.status === "in_progress" || task?.status === "completed")) {
        started.add(wo.orderId);
      }
    }
    items = items.map((item) => ({ ...item, productionStartedBeforeRelease: started.has(item.id) }));
  }

  if (filter?.status && filter.status !== "all") {
    if (filter.status === "ready_for_release") {
      items = items.filter((item) => item.canRelease);
    } else if (filter.status === "pending_reservation") {
      items = items.filter((item) => item.materialState === "pending_materials");
    } else if (filter.status === "partially_reserved") {
      items = items.filter((item) => item.materialState === "partially_reserved");
    } else if (filter.status === "released") {
      items = items.filter((item) => item.materialState === "released");
    }
  }

  if (filter?.search && filter.search.trim().length > 0) {
    const q = filter.search.trim().toLowerCase();
    items = items.filter(
      (item) =>
        item.canonicalNumber.toLowerCase().includes(q) ||
        item.customerName.toLowerCase().includes(q) ||
        item.customerPhone.includes(q)
    );
  }

  return items;
}

export async function readMaterialReleaseDeskDetails(
  reader: Pick<typeof db, "select">,
  lookup: { orderId?: number; canonicalNumber?: string },
  advanceGate: "block" | "warn" = "block"
): Promise<MaterialReleaseDeskDetails> {
  let orderRow:
    | {
        id: number;
        canonicalNumber: string | null;
        customerName: string | null;
        customerPhone: string | null;
        productName: string | null;
        totalDoors: number | null;
        commercialStatus: string | null;
        materialState: string;
        acceptedTotalMinor: bigint | null;
        reservationAdvancePolicyId: number | null;
        createdAt: bigint | number;
        selections?: unknown;
        dimensions?: unknown;
        notes?: string | null;
      }
    | undefined;

  if (lookup.orderId != null) {
    const [row] = await reader
      .select({
        id: schema.doorOrders.id,
        canonicalNumber: schema.doorOrders.canonicalNumber,
        customerName: schema.doorOrders.customerName,
        customerPhone: schema.doorOrders.customerPhone,
        productName: schema.doorOrders.productName,
        totalDoors: schema.doorOrders.totalDoors,
        commercialStatus: schema.doorOrders.commercialStatus,
        materialState: schema.doorOrders.materialState,
        acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
        reservationAdvancePolicyId: schema.doorOrders.reservationAdvancePolicyId,
        createdAt: schema.doorOrders.createdAt,
        selections: schema.doorOrders.selections,
        dimensions: schema.doorOrders.dimensions,
        notes: schema.doorOrders.notes,
      })
      .from(schema.doorOrders)
      .where(eq(schema.doorOrders.id, lookup.orderId))
      .limit(1);
    orderRow = row;
  } else if (lookup.canonicalNumber != null && lookup.canonicalNumber.trim().length > 0) {
    const [row] = await reader
      .select({
        id: schema.doorOrders.id,
        canonicalNumber: schema.doorOrders.canonicalNumber,
        customerName: schema.doorOrders.customerName,
        customerPhone: schema.doorOrders.customerPhone,
        productName: schema.doorOrders.productName,
        totalDoors: schema.doorOrders.totalDoors,
        commercialStatus: schema.doorOrders.commercialStatus,
        materialState: schema.doorOrders.materialState,
        acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
        reservationAdvancePolicyId: schema.doorOrders.reservationAdvancePolicyId,
        createdAt: schema.doorOrders.createdAt,
        selections: schema.doorOrders.selections,
        dimensions: schema.doorOrders.dimensions,
        notes: schema.doorOrders.notes,
      })
      .from(schema.doorOrders)
      .where(eq(schema.doorOrders.canonicalNumber, lookup.canonicalNumber.trim()))
      .limit(1);
    orderRow = row;
  } else {
    throw new MaterialReleaseError("BAD_REQUEST", "يرجى تحديد رقم الطلب أو الرقم المرجعي");
  }

  if (!orderRow || !orderRow.canonicalNumber) {
    throw new MaterialReleaseError("NOT_FOUND", "الطلب غير موجود");
  }

  const order = {
    id: orderRow.id,
    canonicalNumber: orderRow.canonicalNumber,
    customerName: orderRow.customerName ?? "",
    customerPhone: orderRow.customerPhone ?? "",
    productName: orderRow.productName ?? "",
    totalDoors: orderRow.totalDoors ?? 1,
    commercialStatus: orderRow.commercialStatus ?? "draft",
    materialState: orderRow.materialState,
    acceptedTotalMinor: orderRow.acceptedTotalMinor == null ? null : orderRow.acceptedTotalMinor.toString(),
    createdAt: Number(orderRow.createdAt),
    selections: jsonRecord(orderRow.selections),
    dimensions: jsonRecord(orderRow.dimensions),
    notes: orderRow.notes ?? null,
  };

  const [releaseRow] = await reader
    .select({
      id: schema.materialReleases.id,
      doorOrderId: schema.materialReleases.doorOrderId,
      bomSnapshotId: schema.materialReleases.bomSnapshotId,
      advancePolicyId: schema.materialReleases.advancePolicyId,
      idempotencyKey: schema.materialReleases.idempotencyKey,
      releasedByStaffUserId: schema.materialReleases.releasedByStaffUserId,
      releasedAt: schema.materialReleases.releasedAt,
    })
    .from(schema.materialReleases)
    .where(eq(schema.materialReleases.doorOrderId, order.id))
    .limit(1);

  let releasedByName: string | null = null;
  let materialIssueId: number | null = null;
  if (releaseRow) {
    const [user] = await reader
      .select({ name: schema.staffUsers.name })
      .from(schema.staffUsers)
      .where(eq(schema.staffUsers.id, releaseRow.releasedByStaffUserId))
      .limit(1);
    releasedByName = user?.name ?? `موظف #${releaseRow.releasedByStaffUserId}`;

    const [issue] = await reader
      .select({ id: schema.materialIssues.id })
      .from(schema.materialIssues)
      .where(eq(schema.materialIssues.materialReleaseId, releaseRow.id))
      .limit(1);
    materialIssueId = issue?.id ?? null;
  }

  let advanceSatisfied = false;
  let requiredAdvanceBps: number | null = null;
  let requiredAdvanceMinorVal: bigint | null = null;
  let paidMinorVal = 0n;
  let shortfallMinorVal: bigint | null = null;

  const paymentRows = await reader
    .select({ amountMinor: schema.orderPayments.amountMinor })
    .from(schema.orderPayments)
    .where(eq(schema.orderPayments.doorOrderId, order.id));
  paidMinorVal = paymentRows.reduce((tot, r) => tot + BigInt(r.amountMinor), 0n);

  if (orderRow.reservationAdvancePolicyId != null) {
    const [policy] = await reader
      .select({ requiredAdvanceBps: schema.advancePolicies.requiredAdvanceBps })
      .from(schema.advancePolicies)
      .where(eq(schema.advancePolicies.id, orderRow.reservationAdvancePolicyId))
      .limit(1);
    if (policy && policy.requiredAdvanceBps >= 0 && policy.requiredAdvanceBps <= 10000) {
      requiredAdvanceBps = policy.requiredAdvanceBps;
      if (orderRow.acceptedTotalMinor != null && orderRow.acceptedTotalMinor > 0n) {
        try {
          requiredAdvanceMinorVal = requiredAdvanceMinor(orderRow.acceptedTotalMinor, policy.requiredAdvanceBps);
          advanceSatisfied = paidMinorVal >= requiredAdvanceMinorVal;
          if (!advanceSatisfied && requiredAdvanceMinorVal != null) {
            shortfallMinorVal = requiredAdvanceMinorVal - paidMinorVal;
          }
        } catch {
          advanceSatisfied = false;
        }
      }
    }
  }

  const [snapshotRow] = await reader
    .select({
      id: schema.bomSnapshots.id,
      ruleSetVersion: schema.bomSnapshots.ruleSetVersion,
      lineageCode: schema.bomSnapshots.lineageCode,
    })
    .from(schema.bomSnapshots)
    .where(eq(schema.bomSnapshots.doorOrderId, order.id))
    .limit(1);

  let snapshotResult: MaterialReleaseDeskDetails["snapshot"] = null;

  if (snapshotRow) {
    const snapLines = await reader
      .select({
        id: schema.bomSnapshotLines.id,
        lineNumber: schema.bomSnapshotLines.lineNumber,
        inventoryItemId: schema.bomSnapshotLines.inventoryItemId,
        requiredQty: schema.bomSnapshotLines.requiredQty,
        unit: schema.bomSnapshotLines.unit,
      })
      .from(schema.bomSnapshotLines)
      .where(eq(schema.bomSnapshotLines.snapshotId, snapshotRow.id))
      .orderBy(asc(schema.bomSnapshotLines.lineNumber));

    const resLines = await reader
      .select({
        bomSnapshotLineId: schema.reservationLines.bomSnapshotLineId,
        inventoryItemId: schema.reservationLines.inventoryItemId,
        reservedQty: schema.reservationLines.reservedQty,
        status: schema.reservationLines.status,
      })
      .from(schema.reservationLines)
      .where(eq(schema.reservationLines.doorOrderId, order.id));

    const itemIds = [...new Set(snapLines.map((l) => l.inventoryItemId))];
    const itemsMap = new Map<
      number,
      { id: number; code: string; name: string; currentQty: number; reservedQty: number; category?: string }
    >();
    if (itemIds.length > 0) {
      const dbItems = await reader
        .select({
          id: schema.inventoryItems.id,
          code: schema.inventoryItems.code,
          name: schema.inventoryItems.name,
          currentQty: schema.inventoryItems.currentQty,
          reservedQty: schema.inventoryItems.reservedQty,
          category: schema.inventoryItems.category,
        })
        .from(schema.inventoryItems)
        .where(inArray(schema.inventoryItems.id, itemIds));
      for (const item of dbItems) {
        itemsMap.set(item.id, item);
      }
    }

    const resMap = new Map<number, (typeof resLines)[0]>();
    for (const r of resLines) {
      resMap.set(r.bomSnapshotLineId, r);
    }

    const deskLines: MaterialReleaseDeskLine[] = snapLines.map((line) => {
      const item = itemsMap.get(line.inventoryItemId);
      const res = resMap.get(line.id);
      const reservedQty = res?.reservedQty ?? 0;
      const currentQty = item?.currentQty ?? 0;
      const itemReservedTotal = item?.reservedQty ?? 0;
      const availableQty = Math.max(0, currentQty - itemReservedTotal);
      const shortageQty = Math.max(0, line.requiredQty - reservedQty);
      const isReserved =
        reservedQty >= line.requiredQty && (res?.status === "active" || res?.status === "consumed");

      return {
        snapshotLineId: line.id,
        lineNumber: line.lineNumber,
        inventoryItemId: line.inventoryItemId,
        itemCode: item?.code ?? `INV-${line.inventoryItemId}`,
        itemName: item?.name ?? `مادة #${line.inventoryItemId}`,
        unit: line.unit,
        requiredQty: line.requiredQty,
        reservedQty,
        currentQty,
        availableQty,
        shortageQty,
        isReserved,
        itemCategory: typeof item?.category === "string" ? item.category : null,
      };
    });

    snapshotResult = {
      id: snapshotRow.id,
      ruleSetVersion: snapshotRow.ruleSetVersion,
      lineageCode: snapshotRow.lineageCode,
      lines: deskLines,
    };
  }

  const isReleased = Boolean(releaseRow || order.materialState === "released");
  const canRelease =
    !isReleased &&
    order.commercialStatus === "approved" &&
    order.materialState === "fully_reserved" &&
    (advanceSatisfied || advanceGate === "warn");

  const canReserve =
    !isReleased &&
    order.commercialStatus === "approved" &&
    (order.materialState === "pending_materials" || order.materialState === "partially_reserved");

  let blockingReason: string | null = null;
  if (isReleased) {
    blockingReason = "تم صرف المواد بالفعل للمصنع";
  } else if (order.commercialStatus !== "approved") {
    blockingReason = "الطلب غير معتمد تجارياً";
  } else if (!snapshotResult || snapshotResult.lines.length === 0) {
    blockingReason = "لا توجد لقطة مواد BOM للطلب";
  } else if (order.materialState === "not_started") {
    blockingReason = "لم تبدأ إجراءات المواد بعد";
  } else if (order.materialState === "pending_materials") {
    blockingReason = "بانتظار حجز المواد وتخصيصها في المخزون";
  } else if (order.materialState === "partially_reserved") {
    blockingReason = "يوجد نقص في بعض مواد المخزون، الحجز جزئي فقط";
  } else if (!advanceSatisfied && advanceGate === "block") {
    blockingReason = "الدفعة المقدمة المطلوبة غير مسددة بالكامل بعد";
  }

  const coverageGaps = snapshotResult
    ? bomCoverageGaps(
        order.selections,
        snapshotResult.lines.map((line) => line.itemCategory ?? "")
      )
    : [];

  return {
    order,
    coverageGaps,
    advance: {
      policyId: orderRow.reservationAdvancePolicyId,
      requiredAdvanceBps,
      requiredAdvanceMinor: requiredAdvanceMinorVal == null ? null : requiredAdvanceMinorVal.toString(),
      paidMinor: paidMinorVal.toString(),
      satisfied: advanceSatisfied,
      shortfallMinor: shortfallMinorVal == null ? null : shortfallMinorVal.toString(),
    },
    snapshot: snapshotResult,
    release: {
      released: isReleased,
      materialReleaseId: releaseRow?.id ?? null,
      materialIssueId,
      releasedAt: releaseRow ? Number(releaseRow.releasedAt) : null,
      releasedByName,
      idempotencyKey: releaseRow?.idempotencyKey ?? null,
    },
    canRelease,
    canReserve,
    blockingReason,
  };
}
