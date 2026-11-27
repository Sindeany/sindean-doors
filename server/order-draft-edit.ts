import { eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "../drizzle/schema.js";
import { factoryConfigIssues } from "../shared/factory-config.js";
import { CommercialOrderError } from "./commercial-order-lifecycle.js";
import {
  AdvancePaymentError,
  coercePositiveMinor,
  minorToString,
  readPaymentTotals,
} from "./advance-payment.js";

/**
 * Editing a draft factory order (phase 2). This is the ONE place an order's commercial fields are
 * changed after creation, so the phase 3 order model (several lines, a size per door) extends this
 * function instead of adding another write path.
 *
 * Rules:
 *  - Only lifecycle orders in commercial status "draft" (new, or returned by a rejection).
 *  - The fields are exactly those of the creation form. Authority fields (status, number, actor,
 *    material state, accepted total) are not part of the input.
 *  - A sales person may edit only the orders they created; coordinator and admin may edit any draft.
 *    The role check is the caller's (router); the ownership check happens here under the order lock.
 *  - The contract total may change, never below the payments already recorded on the order.
 *  - One audit row "order.draft.updated" holds only the changed fields, before and after.
 */
export const ORDER_DRAFT_UPDATED_EVENT = "order.draft.updated";
export const DRAFT_ONLY_MESSAGE = "يُعدَّل الطلب في حالة المسودة فقط";

export type DraftOrderFields = {
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  productId: string;
  productName: string;
  totalDoors: number;
  selections: Record<string, string>;
  subSelections: Record<string, unknown>;
  dimensions: Record<string, unknown> | null;
  basePrice: number;
  totalPrice: number;
  notes: string | null;
  priority: "normal" | "urgent";
  /** Exact halalas; null clears nothing (the stored contract total is kept). */
  contractTotalMinor?: unknown;
};

export type DraftEditActor = {
  userId: number;
  roles: readonly string[];
};

type EditTx = Pick<MySql2Database<typeof schema>, "select" | "update" | "insert">;

const EDITABLE_KEYS = [
  "customerName",
  "customerPhone",
  "customerEmail",
  "productId",
  "productName",
  "totalDoors",
  "selections",
  "subSelections",
  "dimensions",
  "basePrice",
  "totalPrice",
  "notes",
  "priority",
] as const;

function comparable(value: unknown): string {
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") {
    // JSON columns may come back as text from the driver.
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.stringify(JSON.parse(trimmed));
      } catch {
        return JSON.stringify(value);
      }
    }
  }
  return JSON.stringify(value ?? null);
}

function auditValue(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  return value ?? null;
}

export async function updateDraftFactoryOrder(
  tx: EditTx,
  orderId: number,
  input: DraftOrderFields,
  actor: DraftEditActor,
  now = Date.now()
): Promise<{ applied: boolean; orderId: number; canonicalNumber: string | null; changedFields: string[] }> {
  if (!Number.isInteger(actor.userId) || actor.userId <= 0) {
    throw new CommercialOrderError("CONFLICT", "هوية الموظف غير صالحة");
  }
  const issues = factoryConfigIssues({
    selections: input.selections,
    subSelections: input.subSelections,
    dimensions: input.dimensions ?? undefined,
  });
  if (issues.length > 0) {
    throw new CommercialOrderError("BAD_REQUEST", issues.map((issue) => issue.message).join("؛ "));
  }
  const mayMarkUrgent = actor.roles.includes("sales_coordinator") || actor.roles.includes("admin");

  const [order] = await tx
    .select()
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .for("update")
    .limit(1);
  if (!order) throw new CommercialOrderError("NOT_FOUND", "الطلب غير موجود");
  if (order.commercialStatus !== "draft" || !order.canonicalNumber) {
    throw new CommercialOrderError("CONFLICT", DRAFT_ONLY_MESSAGE);
  }
  const privileged = actor.roles.includes("sales_coordinator") || actor.roles.includes("admin");
  if (!privileged) {
    const creator = (order as { createdByStaffUserId?: number | null }).createdByStaffUserId ?? null;
    if (creator == null || creator !== actor.userId) {
      throw new CommercialOrderError("FORBIDDEN", "لا يعدّل المندوب إلا الطلبات التي أنشأها");
    }
  }
  // An urgent mark set by a coordinator stays; a sales person cannot add it.
  if (input.priority === "urgent" && !mayMarkUrgent && order.priority !== "urgent") {
    throw new CommercialOrderError("FORBIDDEN", "لا يمكن للمندوب تعليم الطلب كمستعجل");
  }

  const next: Record<string, unknown> = {
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    customerEmail: input.customerEmail || null,
    productId: input.productId,
    productName: input.productName,
    totalDoors: input.totalDoors,
    selections: input.selections,
    subSelections: input.subSelections,
    dimensions: input.dimensions ?? null,
    basePrice: input.basePrice,
    totalPrice: input.totalPrice,
    notes: input.notes || null,
    priority: input.priority,
  };
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const changes: Record<string, unknown> = {};
  for (const key of EDITABLE_KEYS) {
    const current = (order as Record<string, unknown>)[key];
    if (comparable(current) !== comparable(next[key])) {
      before[key] = auditValue(current);
      after[key] = auditValue(next[key]);
      changes[key] = next[key];
    }
  }

  if (input.contractTotalMinor !== undefined && input.contractTotalMinor !== null && input.contractTotalMinor !== "") {
    let contract: bigint;
    try {
      contract = coercePositiveMinor(input.contractTotalMinor);
    } catch (error) {
      throw new CommercialOrderError(
        "BAD_REQUEST",
        error instanceof AdvancePaymentError ? error.message : "الإجمالي التعاقدي غير صالح"
      );
    }
    if (order.acceptedTotalMinor != null) {
      throw new CommercialOrderError("CONFLICT", "الإجمالي التعاقدي مثبت ولا يتغير");
    }
    if (order.contractTotalMinor !== contract) {
      const totals = await readPaymentTotals(tx, order.id);
      if (totals == null) throw new CommercialOrderError("CONFLICT", "تعذر التحقق من مجموع الدفعات");
      if (contract < totals.recordedMinor) {
        throw new CommercialOrderError("CONFLICT", "الإجمالي التعاقدي أقل من مجموع الدفعات المسجلة على الطلب.");
      }
      before.contractTotalMinor = order.contractTotalMinor == null ? null : minorToString(order.contractTotalMinor);
      after.contractTotalMinor = minorToString(contract);
      changes.contractTotalMinor = contract;
    }
  }

  const changedFields = Object.keys(after);
  if (changedFields.length === 0) {
    return { applied: false, orderId: order.id, canonicalNumber: order.canonicalNumber, changedFields };
  }
  await tx
    .update(schema.doorOrders)
    .set({ ...changes, updatedAt: now })
    .where(eq(schema.doorOrders.id, order.id));
  await tx.insert(schema.auditEvents).values({
    eventType: ORDER_DRAFT_UPDATED_EVENT,
    entityType: "door_order",
    entityId: order.id,
    canonicalNumber: order.canonicalNumber,
    actorStaffUserId: actor.userId,
    occurredAt: now,
    beforeJson: before,
    afterJson: after,
  });
  return { applied: true, orderId: order.id, canonicalNumber: order.canonicalNumber, changedFields };
}
