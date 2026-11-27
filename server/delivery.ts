import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "../drizzle/schema.js";
import type { MaterialGateMode } from "./production-gate.js";
import { formatHalalasAsSar } from "../shared/money-format.js";
import { commercialStatusLabelAr, materialStateLabelAr, qcResultLabelAr } from "../shared/status-labels.js";
import {
  minorToString,
  parseExactMinor,
  sumConfirmedPayments,
} from "./advance-payment.js";

export class DeliveryDomainError extends Error {
  readonly code:
    | "NOT_FOUND"
    | "CONFLICT"
    | "BAD_REQUEST"
    | "FORBIDDEN"
    | "PRECONDITION_FAILED";

  constructor(
    code:
      | "NOT_FOUND"
      | "CONFLICT"
      | "BAD_REQUEST"
      | "FORBIDDEN"
      | "PRECONDITION_FAILED",
    message: string
  ) {
    super(message);
    this.name = "DeliveryDomainError";
    this.code = code;
  }
}

function databaseErrorParts(
  error: unknown
): Array<{ errno: number | null; code: string; message: string }> {
  const found: Array<{ errno: number | null; code: string; message: string }> = [];
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current as {
      errno?: unknown;
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    found.push({
      errno: typeof record.errno === "number" ? record.errno : null,
      code: typeof record.code === "string" ? record.code : "",
      message: typeof record.message === "string" ? record.message : "",
    });
    if ("cause" in record) queue.push(record.cause);
  }
  return found;
}

export function conflictFromDeliveryDatabaseError(
  error: unknown
): DeliveryDomainError | null {
  for (const part of databaseErrorParts(error)) {
    if (
      part.errno === 1062 ||
      part.code === "ER_DUP_ENTRY" ||
      part.message.includes("Duplicate entry")
    ) {
      if (
        part.message.includes("delivery_doors_order_door_id_uq") ||
        part.message.includes("order_door_id")
      ) {
        return new DeliveryDomainError(
          "CONFLICT",
          "أحد الأبواب المحددة تم تسليمه مسبقاً في عملية تسليم أخرى"
        );
      }
      if (
        part.message.includes("deliveries_idempotency_uq") ||
        part.message.includes("idempotency_key")
      ) {
        return new DeliveryDomainError(
          "CONFLICT",
          "تم تسجيل عملية تسليم بنفس مفتاح منع التكرار"
        );
      }
      return new DeliveryDomainError(
        "CONFLICT",
        "تعارض في قيد فريد أثناء تسجيل التسليم"
      );
    }
    if (
      part.errno === 1205 ||
      part.errno === 1213 ||
      part.code === "ER_LOCK_WAIT_TIMEOUT" ||
      part.code === "ER_LOCK_DEADLOCK"
    ) {
      return new DeliveryDomainError(
        "CONFLICT",
        "تعارض في قفل السجلات في قاعدة البيانات؛ يرجى إعادة المحاولة"
      );
    }
  }
  return null;
}

/** Contract door count: a positive integer, otherwise null (unverifiable). */
function contractDoorTotal(totalDoors: unknown): number | null {
  return typeof totalDoors === "number" && Number.isInteger(totalDoors) && totalDoors > 0
    ? totalDoors
    : null;
}

function materialNotReleasedMessage(materialState: string | null | undefined): string {
  return `لم يتم صرف المواد للطلب بعد (حالة المواد: ${materialStateLabelAr(materialState)})`;
}

function doorMismatchMessage(registered: number, contract: number): string {
  return `عدد الأبواب المسجلة (${registered}) لا يطابق العدد التعاقدي (${contract})`;
}

export type DeliveryState =
  | "not_ready"
  | "ready_for_delivery"
  | "partially_delivered"
  | "completed";

export type OrderDeliveryStatus = {
  orderId: number;
  canonicalNumber: string | null;
  customerName: string;
  customerPhone: string;
  commercialStatus: string | null;
  deliveryState: DeliveryState;
  canDeliver: boolean;
  ineligibilityReasons: string[];
  totalDoorsCount: number;
  deliveredDoorsCount: number;
  remainingDoorsCount: number;
  commercialRelease: {
    id: number;
    releasedAt: number;
    releasedByStaffUserId: number;
  } | null;
  financials: {
    acceptedTotalMinor: string | null;
    totalPaidMinor: string;
    remainingMinor: string;
    fullyPaid: boolean;
    /** Admin released before full confirmed payment; the remaining balance is still owed. */
    releasedBeforeFullPayment: boolean;
  };
  qc: {
    isAllPassed: boolean;
    inspections: Array<{
      workOrderId: number;
      woNumber: string;
      latestResult: "pass" | "fail" | "pending";
    }>;
  };
  deliveries: Array<{
    id: number;
    deliveryNumber: string;
    deliveryType: "partial" | "final";
    status: "completed" | "cancelled";
    deliveredDoorsCount: number;
    recipientName: string;
    recipientPhone: string;
    recipientType: string;
    proofOfDeliveryType: string;
    proofOfDeliveryRef: string | null;
    deliveredByStaffUserId: number;
    deliveredAt: number;
    notes: string | null;
    doors: Array<{
      orderDoorId: number;
      doorNumber: number;
      doorCode: string;
    }>;
  }>;
  remainingDoors: Array<{
    id: number;
    doorNumber: number;
    doorCode: string;
    model: string;
    width: number;
    height: number;
    direction: string;
    doorColor: string | null;
    frameColor: string | null;
    location: string | null;
  }>;
};

export async function readOrderDeliveryStatus(
  reader: any,
  orderId: number,
  materialGate: MaterialGateMode = "block"
): Promise<OrderDeliveryStatus> {
  const [order] = await reader
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      customerName: schema.doorOrders.customerName,
      customerPhone: schema.doorOrders.customerPhone,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      status: schema.doorOrders.status,
      totalDoors: schema.doorOrders.totalDoors,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .limit(1);

  if (!order) {
    throw new DeliveryDomainError("NOT_FOUND", "الطلب التجاري غير موجود");
  }

  const ineligibilityReasons: string[] = [];

  // 1. Commercial Status
  if (order.status === "cancelled" || order.commercialStatus === "cancelled") {
    ineligibilityReasons.push("الطلب ملغى ولا يمكن إجراء تسليم له");
  }
  if (order.commercialStatus === "rejected") {
    ineligibilityReasons.push("الطلب مرفوض تجارياً");
  }
  if (order.commercialStatus !== "approved") {
    ineligibilityReasons.push(
      `الطلب ليس في حالة اعتماد تجاري نهائي (الحالة: ${commercialStatusLabelAr(order.commercialStatus)})`
    );
  }

  // 1b. Material issue (release) must be complete when productionMaterialGate = block.
  if (order.materialState !== "released" && materialGate === "block") {
    ineligibilityReasons.push(materialNotReleasedMessage(order.materialState));
  }

  // 2. Commercial Release
  const [release] = await reader
    .select({
      id: schema.commercialReleases.id,
      releasedAt: schema.commercialReleases.releasedAt,
      releasedByStaffUserId: schema.commercialReleases.releasedByStaffUserId,
      releasedBeforeFullPayment: schema.commercialReleases.releasedBeforeFullPayment,
    })
    .from(schema.commercialReleases)
    .where(eq(schema.commercialReleases.doorOrderId, orderId))
    .limit(1);

  if (!release) {
    ineligibilityReasons.push("لم يصدر إذن صرف تجاري معتمد لهذا الطلب");
  }
  // An admin release before full payment (phase 2) already accepted the open balance.
  const releasedBeforeFullPayment = Boolean(release?.releasedBeforeFullPayment);

  // 3. Payment Status
  const accepted = parseExactMinor(order.acceptedTotalMinor);
  const totalPaid = (await sumConfirmedPayments(reader, orderId)) ?? 0n;
  const acceptedStr = accepted != null ? minorToString(accepted) : null;
  const paidStr = minorToString(totalPaid);
  const fullyPaid = accepted != null && totalPaid >= accepted;
  const remaining =
    accepted != null && totalPaid < accepted ? accepted - totalPaid : 0n;
  const remainingStr = minorToString(remaining);

  if (accepted == null || accepted <= 0n) {
    ineligibilityReasons.push("لم يتم تحديد إجمالي تعاقدي مقبول للطلب");
  } else if (!fullyPaid && !releasedBeforeFullPayment) {
    ineligibilityReasons.push(
      `لم يكتمل سداد كامل المبلغ المستحق للطلب (المتبقي: ${formatHalalasAsSar(remaining)})`
    );
  }

  // 4. QC Status on Active Work Orders
  const wos = await reader
    .select({
      id: schema.workOrders.id,
      woNumber: schema.workOrders.woNumber,
      status: schema.workOrders.status,
    })
    .from(schema.workOrders)
    .where(eq(schema.workOrders.orderId, orderId));

  const activeWos = wos.filter((w: any) => w.status !== "cancelled");
  const qcInspections: Array<{
    workOrderId: number;
    woNumber: string;
    latestResult: "pass" | "fail" | "pending";
  }> = [];

  for (const wo of activeWos) {
    const [latestQc] = await reader
      .select({
        id: schema.qcInspections.id,
        result: schema.qcInspections.result,
      })
      .from(schema.qcInspections)
      .where(
        and(
          eq(schema.qcInspections.qcType, "final"),
          eq(schema.qcInspections.orderSource, "door_order"),
          eq(schema.qcInspections.sourceId, wo.id)
        )
      )
      .orderBy(desc(schema.qcInspections.id))
      .limit(1);

    const res = (latestQc?.result as "pass" | "fail") ?? "pending";
    qcInspections.push({
      workOrderId: wo.id,
      woNumber: wo.woNumber,
      latestResult: res,
    });
    if (res !== "pass") {
      ineligibilityReasons.push(
        `أمر التشغيل ${wo.woNumber} لم يجتز الفحص النهائي للجودة (النتيجة: ${qcResultLabelAr(res)})`
      );
    }
  }

  const isAllQcPassed =
    activeWos.length > 0 &&
    qcInspections.every((i) => i.latestResult === "pass");

  if (activeWos.length === 0) {
    ineligibilityReasons.push("لا توجد أوامر تشغيل مرتبطة بهذا الطلب");
  }

  // 5. Doors and Deliveries
  const allOrderDoors = await reader
    .select()
    .from(schema.orderDoors)
    .where(eq(schema.orderDoors.orderId, orderId));

  const contractTotal = contractDoorTotal(order.totalDoors);
  if (allOrderDoors.length === 0) {
    ineligibilityReasons.push("لم يتم تسجيل هويات الأبواب الفردية لهذا الطلب بعد");
  } else if (contractTotal == null) {
    ineligibilityReasons.push("عدد الأبواب التعاقدي للطلب غير محدد أو غير صالح");
  } else if (allOrderDoors.length !== contractTotal) {
    ineligibilityReasons.push(doorMismatchMessage(allOrderDoors.length, contractTotal));
  }

  // Load existing deliveries
  const deliveryRows =
    (await reader
      .select()
      .from(schema.deliveries)
      .where(eq(schema.deliveries.doorOrderId, orderId))
      .orderBy(desc(schema.deliveries.deliveredAt))) || [];

  // Load delivery doors
  const deliveryDoorRows =
    (await reader
      .select()
      .from(schema.deliveryDoors)
      .where(eq(schema.deliveryDoors.doorOrderId, orderId))) || [];

  const deliveriesList = Array.isArray(deliveryRows) ? deliveryRows : [];
  const deliveryDoorList = Array.isArray(deliveryDoorRows) ? deliveryDoorRows : [];

  const deliveredDoorIdSet = new Set(
    deliveryDoorList.map((d: any) => d.orderDoorId)
  );

  const remainingDoors = allOrderDoors
    .filter((d: any) => !deliveredDoorIdSet.has(d.id))
    .sort((a: any, b: any) => a.doorNumber - b.doorNumber);

  const deliveriesWithDoors = deliveriesList.map((del: any) => ({
    id: del.id,
    deliveryNumber: del.deliveryNumber,
    deliveryType: del.deliveryType as "partial" | "final",
    status: del.status as "completed" | "cancelled",
    deliveredDoorsCount: del.deliveredDoorsCount,
    recipientName: del.recipientName,
    recipientPhone: del.recipientPhone,
    recipientType: del.recipientType,
    proofOfDeliveryType: del.proofOfDeliveryType,
    proofOfDeliveryRef: del.proofOfDeliveryRef,
    deliveredByStaffUserId: del.deliveredByStaffUserId,
    deliveredAt: del.deliveredAt,
    notes: del.notes,
    doors: deliveryDoorList
      .filter((dd: any) => dd.deliveryId === del.id)
      .map((dd: any) => ({
        orderDoorId: dd.orderDoorId,
        doorNumber: dd.doorNumber,
        doorCode: dd.doorCode,
      })),
  }));

  // The contract (door_orders.totalDoors) is the source of truth for totals and
  // remaining counts; registered order_doors rows never redefine it. When the
  // contract count is unusable we fall back to the registered count for display
  // only, and the order can never be reported as completed.
  const deliveredDoorsCount = deliveredDoorIdSet.size;
  if (contractTotal != null && deliveredDoorsCount > contractTotal) {
    ineligibilityReasons.push(
      `عدد الأبواب المسلمة (${deliveredDoorsCount}) يتجاوز العدد التعاقدي (${contractTotal}) — بيانات غير متسقة`
    );
  }
  const totalDoorsCount = contractTotal ?? allOrderDoors.length;
  const remainingDoorsCount =
    contractTotal != null
      ? Math.max(0, contractTotal - deliveredDoorsCount)
      : remainingDoors.length;

  let deliveryState: DeliveryState = "not_ready";
  if (ineligibilityReasons.length > 0 && deliveredDoorsCount === 0) {
    deliveryState = "not_ready";
  } else if (deliveredDoorsCount === 0 && totalDoorsCount > 0) {
    deliveryState = "ready_for_delivery";
  } else if (deliveredDoorsCount > 0 && remainingDoorsCount > 0) {
    deliveryState = "partially_delivered";
  } else if (contractTotal != null && deliveredDoorsCount === contractTotal) {
    deliveryState = "completed";
  }

  const canDeliver = ineligibilityReasons.length === 0 && remainingDoorsCount > 0;

  return {
    orderId,
    canonicalNumber: order.canonicalNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    commercialStatus: order.commercialStatus,
    deliveryState,
    canDeliver,
    ineligibilityReasons,
    totalDoorsCount,
    deliveredDoorsCount,
    remainingDoorsCount,
    commercialRelease: release
      ? {
          id: release.id,
          releasedAt: release.releasedAt,
          releasedByStaffUserId: release.releasedByStaffUserId,
        }
      : null,
    financials: {
      acceptedTotalMinor: acceptedStr,
      totalPaidMinor: paidStr,
      remainingMinor: remainingStr,
      fullyPaid,
      releasedBeforeFullPayment,
    },
    qc: {
      isAllPassed: isAllQcPassed,
      inspections: qcInspections,
    },
    deliveries: deliveriesWithDoors,
    remainingDoors: remainingDoors.map((d: any) => ({
      id: d.id,
      doorNumber: d.doorNumber,
      doorCode: d.doorCode,
      model: d.model,
      width: d.width,
      height: d.height,
      direction: d.direction,
      doorColor: d.doorColor,
      frameColor: d.frameColor,
      location: d.location,
    })),
  };
}

export type DeliveryQueueFilter =
  | "all"
  | "ready"
  | "partial"
  | "completed"
  | "not_ready";

export interface DeliveryQueueItem {
  orderId: number;
  canonicalNumber: string | null;
  customerName: string;
  customerPhone: string;
  productName: string | null;
  totalDoors: number | null;
  commercialReleaseId: number;
  releasedAt: number;
  deliveryState: DeliveryState;
  canDeliver: boolean;
  totalDoorsCount: number;
  deliveredDoorsCount: number;
  remainingDoorsCount: number;
  ineligibilityReasons: string[];
  deliveriesCount: number;
  latestDeliveryAt: number | null;
}

export async function readDeliveryQueue(
  reader: any,
  input?: {
    search?: string;
    filter?: DeliveryQueueFilter;
  },
  materialGate: MaterialGateMode = "block"
): Promise<DeliveryQueueItem[]> {
  const searchQuery = input?.search?.trim() || "";
  const filter = input?.filter ?? "all";

  const releases = await reader
    .select({
      id: schema.commercialReleases.id,
      doorOrderId: schema.commercialReleases.doorOrderId,
      releasedAt: schema.commercialReleases.releasedAt,
      releasedByStaffUserId: schema.commercialReleases.releasedByStaffUserId,
    })
    .from(schema.commercialReleases)
    .orderBy(desc(schema.commercialReleases.releasedAt));

  const releaseList = Array.isArray(releases) ? releases : [];
  const results: DeliveryQueueItem[] = [];

  for (const rel of releaseList) {
    const [order] = await reader
      .select({
        id: schema.doorOrders.id,
        canonicalNumber: schema.doorOrders.canonicalNumber,
        customerName: schema.doorOrders.customerName,
        customerPhone: schema.doorOrders.customerPhone,
        productName: schema.doorOrders.productName,
        totalDoors: schema.doorOrders.totalDoors,
        status: schema.doorOrders.status,
        commercialStatus: schema.doorOrders.commercialStatus,
      })
      .from(schema.doorOrders)
      .where(eq(schema.doorOrders.id, rel.doorOrderId))
      .limit(1);

    if (!order) continue;

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchCanonical = order.canonicalNumber?.toLowerCase().includes(q);
      const matchCustomer = order.customerName?.toLowerCase().includes(q);
      const matchPhone = order.customerPhone?.toLowerCase().includes(q);
      if (!matchCanonical && !matchCustomer && !matchPhone) continue;
    }

    const status = await readOrderDeliveryStatus(reader, order.id, materialGate);

    if (filter === "ready" && status.deliveryState !== "ready_for_delivery") continue;
    if (filter === "partial" && status.deliveryState !== "partially_delivered") continue;
    if (filter === "completed" && status.deliveryState !== "completed") continue;
    if (filter === "not_ready" && status.deliveryState !== "not_ready") continue;

    results.push({
      orderId: order.id,
      canonicalNumber: order.canonicalNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      productName: order.productName,
      totalDoors: order.totalDoors,
      commercialReleaseId: rel.id,
      releasedAt: rel.releasedAt,
      deliveryState: status.deliveryState,
      canDeliver: status.canDeliver,
      totalDoorsCount: status.totalDoorsCount,
      deliveredDoorsCount: status.deliveredDoorsCount,
      remainingDoorsCount: status.remainingDoorsCount,
      ineligibilityReasons: status.ineligibilityReasons,
      deliveriesCount: status.deliveries.length,
      latestDeliveryAt: status.deliveries[0]?.deliveredAt ?? null,
    });
  }

  return results;
}

export type RecordDeliveryInput = {
  orderId: number;
  doorIds: number[];
  recipientName: string;
  recipientPhone: string;
  recipientType?: "customer" | "representative" | "driver" | "contractor";
  proofOfDeliveryType?: "signature" | "signed_receipt" | "photo" | "otp";
  proofOfDeliveryRef?: string | null;
  deliveredAt?: number;
  notes?: string | null;
  idempotencyKey: string;
};

export type RecordDeliveryResult = {
  delivery: {
    id: number;
    deliveryNumber: string;
    deliveryType: "partial" | "final";
    status: "completed" | "cancelled";
    deliveredDoorsCount: number;
    recipientName: string;
    recipientPhone: string;
    deliveredAt: number;
  };
  deliveredDoors: Array<{
    id: number;
    doorNumber: number;
    doorCode: string;
  }>;
  isExisting: boolean;
  isCompleted: boolean;
  remainingDoorsCount: number;
};

type DeliveryTx = Pick<
  MySql2Database<typeof schema>,
  "insert" | "select" | "update" | "delete"
>;

/**
 * Records a partial or complete delivery batch within an isolated database transaction.
 * 
 * Rules:
 * 1. Consistent lock hierarchy:
 *    - Lock door_orders row FOR UPDATE.
 *    - Check idempotency in deliveries FOR UPDATE.
 *    - Lock commercial_releases row FOR UPDATE.
 *    - Lock selected order_doors rows FOR UPDATE.
 *    - Lock delivery_doors rows FOR UPDATE to prevent double-delivery.
 * 2. Re-verifies all eligibility preconditions:
 *    - Active approved commercial order with materialState === "released".
 *    - Registered order_doors count equals door_orders.totalDoors (contract).
 *    - Approved commercial release exists.
 *    - Fully paid (confirmed payments >= accepted total).
 *    - All active work orders have passed final QC.
 * 3. Enforces that:
 *    - Selected doorIds belong to this order.
 *    - None of the selected doors have been delivered previously.
 * 4. Derives delivery type:
 *    - If cumulative delivered doors reach the contractual totalDoors -> deliveryType = "final",
 *      updates door_orders.status = "delivered".
 *    - Otherwise -> deliveryType = "partial"; remaining is measured against the contract count.
 * 5. Appends audit event: order.delivery.recorded.
 */
export async function recordDelivery(
  tx: DeliveryTx,
  input: RecordDeliveryInput,
  actor: { userId: number },
  materialGate: MaterialGateMode = "block"
): Promise<RecordDeliveryResult> {
  const now = Date.now();
  const orderId = input.orderId;

  if (!input.doorIds || !Array.isArray(input.doorIds) || input.doorIds.length === 0) {
    throw new DeliveryDomainError("BAD_REQUEST", "يجب تحديد باب واحد على الأقل للتسليم");
  }

  // 1. Lock commercial order row
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      commercialStatus: schema.doorOrders.commercialStatus,
      materialState: schema.doorOrders.materialState,
      status: schema.doorOrders.status,
      totalDoors: schema.doorOrders.totalDoors,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .for("update")
    .limit(1);

  if (!order) {
    throw new DeliveryDomainError("NOT_FOUND", "الطلب التجاري غير موجود");
  }

  if (order.status === "cancelled" || order.commercialStatus === "cancelled") {
    throw new DeliveryDomainError("CONFLICT", "لا يمكن تسجيل تسليم لطلب ملغى");
  }

  if (order.commercialStatus === "rejected") {
    throw new DeliveryDomainError("CONFLICT", "لا يمكن تسجيل تسليم لطلب مرفوض");
  }

  if (order.commercialStatus !== "approved") {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      `الطلب ليس في حالة اعتماد تجاري نهائي (الحالة: ${commercialStatusLabelAr(order.commercialStatus)})`
    );
  }

  // 2. Check Idempotency Key
  const [existingDelivery] = await tx
    .select()
    .from(schema.deliveries)
    .where(eq(schema.deliveries.idempotencyKey, input.idempotencyKey))
    .for("update")
    .limit(1);

  if (existingDelivery) {
    // A key may only replay a delivery of this same order; never leak another order's record.
    if (existingDelivery.doorOrderId !== orderId) {
      throw new DeliveryDomainError(
        "CONFLICT",
        "مفتاح منع التكرار مستخدم مسبقاً لتسليم طلب آخر"
      );
    }
    // Delivery already executed with this idempotency key
    const doors = await tx
      .select({
        id: schema.deliveryDoors.orderDoorId,
        doorNumber: schema.deliveryDoors.doorNumber,
        doorCode: schema.deliveryDoors.doorCode,
      })
      .from(schema.deliveryDoors)
      .where(eq(schema.deliveryDoors.deliveryId, existingDelivery.id));

    const allDoors = await tx
      .select({ id: schema.orderDoors.id })
      .from(schema.orderDoors)
      .where(eq(schema.orderDoors.orderId, orderId));

    const allDelivered = await tx
      .select({ id: schema.deliveryDoors.id })
      .from(schema.deliveryDoors)
      .where(eq(schema.deliveryDoors.doorOrderId, orderId));

    const remainingCount = Math.max(
      0,
      (contractDoorTotal(order.totalDoors) ?? allDoors.length) - allDelivered.length
    );

    return {
      delivery: {
        id: existingDelivery.id,
        deliveryNumber: existingDelivery.deliveryNumber,
        deliveryType: existingDelivery.deliveryType as "partial" | "final",
        status: existingDelivery.status as "completed" | "cancelled",
        deliveredDoorsCount: existingDelivery.deliveredDoorsCount,
        recipientName: existingDelivery.recipientName,
        recipientPhone: existingDelivery.recipientPhone,
        deliveredAt: existingDelivery.deliveredAt,
      },
      deliveredDoors: doors,
      isExisting: true,
      isCompleted: existingDelivery.deliveryType === "final",
      remainingDoorsCount: remainingCount,
    };
  }

  // 2b. Material issue is required for every NEW delivery when productionMaterialGate = block.
  // It is checked after the idempotent replay above so a historical delivery can still be returned unchanged.
  if (order.materialState !== "released" && materialGate === "block") {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      `لا يمكن تسجيل التسليم قبل صرف المواد للطلب. ${materialNotReleasedMessage(order.materialState)}`
    );
  }

  // 3. Lock and Verify Commercial Release
  const [release] = await tx
    .select()
    .from(schema.commercialReleases)
    .where(eq(schema.commercialReleases.doorOrderId, orderId))
    .for("update")
    .limit(1);

  if (!release) {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      "لا يمكن التسليم دون وجود إذن صرف تجاري صادر ومعتمد للطلب"
    );
  }

  // 4. Financial re-check: must be fully paid
  const accepted = parseExactMinor(order.acceptedTotalMinor);
  if (accepted == null || accepted <= 0n) {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      "لم يتم تحديد إجمالي تعاقدي مقبول للطلب"
    );
  }

  const totalPaid = (await sumConfirmedPayments(tx as any, orderId)) ?? 0n;
  if (totalPaid < accepted && !(release as { releasedBeforeFullPayment?: unknown }).releasedBeforeFullPayment) {
    const remaining = accepted - totalPaid;
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      `لم يكتمل سداد المبلغ المستحق للطلب (المتبقي: ${formatHalalasAsSar(remaining)})`
    );
  }

  // 5. QC re-check: all active work orders must pass final QC
  const wos = await tx
    .select({
      id: schema.workOrders.id,
      woNumber: schema.workOrders.woNumber,
      status: schema.workOrders.status,
    })
    .from(schema.workOrders)
    .where(eq(schema.workOrders.orderId, orderId));

  const activeWos = wos.filter((w: any) => w.status !== "cancelled");
  if (activeWos.length === 0) {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      "لا توجد أوامر تشغيل مرتبطة بهذا الطلب"
    );
  }

  for (const wo of activeWos) {
    const [latestQc] = await tx
      .select({
        id: schema.qcInspections.id,
        result: schema.qcInspections.result,
      })
      .from(schema.qcInspections)
      .where(
        and(
          eq(schema.qcInspections.qcType, "final"),
          eq(schema.qcInspections.orderSource, "door_order"),
          eq(schema.qcInspections.sourceId, wo.id)
        )
      )
      .orderBy(desc(schema.qcInspections.id))
      .limit(1);

    if (!latestQc || latestQc.result !== "pass") {
      throw new DeliveryDomainError(
        "PRECONDITION_FAILED",
        `أمر التشغيل ${wo.woNumber} لم يجتز فحص الجودة النهائي`
      );
    }
  }

  // 5b. Door-count integrity: registered order_doors must equal the contract count.
  // (Plain read; the selected rows are locked FOR UPDATE below, preserving lock order.)
  const contractTotal = contractDoorTotal(order.totalDoors);
  if (contractTotal == null) {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      "عدد الأبواب التعاقدي للطلب غير محدد أو غير صالح"
    );
  }
  const allOrderDoors = await tx
    .select({ id: schema.orderDoors.id })
    .from(schema.orderDoors)
    .where(eq(schema.orderDoors.orderId, orderId));
  if (allOrderDoors.length !== contractTotal) {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      `لا يمكن التسليم: ${doorMismatchMessage(allOrderDoors.length, contractTotal)}`
    );
  }

  // 6. Lock and Validate Order Doors
  const sortedDoorIds = [...new Set(input.doorIds)].sort((a, b) => a - b);
  const foundDoors = await tx
    .select()
    .from(schema.orderDoors)
    .where(
      and(
        eq(schema.orderDoors.orderId, orderId),
        inArray(schema.orderDoors.id, sortedDoorIds)
      )
    )
    .for("update");

  if (foundDoors.length !== sortedDoorIds.length) {
    throw new DeliveryDomainError(
      "BAD_REQUEST",
      "أحد الأبواب المحددة لا ينتمي لهذا الطلب أو غير موجود"
    );
  }

  // 7. Check if any requested door was already delivered
  const alreadyDeliveredDoors = await tx
    .select({
      orderDoorId: schema.deliveryDoors.orderDoorId,
      doorCode: schema.deliveryDoors.doorCode,
    })
    .from(schema.deliveryDoors)
    .where(inArray(schema.deliveryDoors.orderDoorId, sortedDoorIds))
    .for("update");

  if (alreadyDeliveredDoors.length > 0) {
    const deliveredCodes = alreadyDeliveredDoors.map((d: any) => d.doorCode).join(", ");
    throw new DeliveryDomainError(
      "CONFLICT",
      `تم تسليم الأبواب التالية مسبقاً ولا يمكن تسليمها مرة أخرى: ${deliveredCodes}`
    );
  }

  // 8. Calculate delivery type and progress
  const priorDeliveries = await tx
    .select({ id: schema.deliveries.id })
    .from(schema.deliveries)
    .where(eq(schema.deliveries.doorOrderId, orderId));

  const priorDeliveredDoors = await tx
    .select({ id: schema.deliveryDoors.id })
    .from(schema.deliveryDoors)
    .where(eq(schema.deliveryDoors.doorOrderId, orderId));

  // Progress is measured against the contract count, never the registered count.
  const totalOrderDoorsCount = contractTotal;
  const newCumulativeDelivered = priorDeliveredDoors.length + foundDoors.length;
  if (newCumulativeDelivered > totalOrderDoorsCount) {
    throw new DeliveryDomainError(
      "CONFLICT",
      `إجمالي الأبواب المسلمة (${newCumulativeDelivered}) سيتجاوز العدد التعاقدي (${totalOrderDoorsCount})؛ بيانات التسليم غير متسقة`
    );
  }
  const isFinalBatch = newCumulativeDelivered === totalOrderDoorsCount;
  const deliveryType = isFinalBatch ? "final" : "partial";

  const deliveryIndex = priorDeliveries.length + 1;
  const canonical = order.canonicalNumber || `SND-${orderId}`;
  const deliveryNumber = `${canonical}-DEL-${String(deliveryIndex).padStart(2, "0")}`;

  const deliveredAt = input.deliveredAt || now;

  // 9. Insert Delivery Record
  const [insertResult] = await tx.insert(schema.deliveries).values({
    doorOrderId: orderId,
    commercialReleaseId: release.id,
    deliveryNumber,
    deliveryType,
    status: "completed",
    deliveredDoorsCount: foundDoors.length,
    recipientName: input.recipientName.trim(),
    recipientPhone: input.recipientPhone.trim(),
    recipientType: input.recipientType || "customer",
    proofOfDeliveryType: input.proofOfDeliveryType || "signature",
    proofOfDeliveryRef: input.proofOfDeliveryRef?.trim() || null,
    deliveredByStaffUserId: actor.userId,
    deliveredAt,
    notes: input.notes?.trim() || null,
    idempotencyKey: input.idempotencyKey,
    createdAt: now,
    updatedAt: now,
  });

  let deliveryId = Number(insertResult?.insertId);
  if (!Number.isFinite(deliveryId) || deliveryId <= 0) {
    const [fetched] = await tx
      .select({ id: schema.deliveries.id })
      .from(schema.deliveries)
      .where(eq(schema.deliveries.idempotencyKey, input.idempotencyKey))
      .limit(1);
    deliveryId = fetched?.id ?? 1;
  }

  // 10. Insert individual delivered doors
  for (const door of foundDoors) {
    await tx.insert(schema.deliveryDoors).values({
      deliveryId,
      doorOrderId: orderId,
      orderDoorId: door.id,
      doorNumber: door.doorNumber,
      doorCode: door.doorCode,
      deliveredAt,
      createdAt: now,
    });
  }

  // 11. Update legacy door_orders status if final delivery batch completed
  if (isFinalBatch) {
    await tx
      .update(schema.doorOrders)
      .set({
        status: "delivered",
      })
      .where(eq(schema.doorOrders.id, orderId));
  }

  // 12. Record Audit Event
  await tx.insert(schema.auditEvents).values({
    eventType: "order.delivery.recorded",
    entityType: "door_order",
    entityId: orderId,
    canonicalNumber: order.canonicalNumber,
    actorStaffUserId: actor.userId,
    occurredAt: now,
    beforeJson: null,
    afterJson: {
      deliveryId,
      deliveryNumber,
      deliveryType,
      deliveredDoorsCount: foundDoors.length,
      doorCodes: foundDoors.map((d: any) => d.doorCode),
      recipientName: input.recipientName,
      isCompleted: isFinalBatch,
      remainingDoorsCount: Math.max(0, totalOrderDoorsCount - newCumulativeDelivered),
    },
  });

  return {
    delivery: {
      id: deliveryId,
      deliveryNumber,
      deliveryType,
      status: "completed",
      deliveredDoorsCount: foundDoors.length,
      recipientName: input.recipientName,
      recipientPhone: input.recipientPhone,
      deliveredAt,
    },
    deliveredDoors: foundDoors.map((d: any) => ({
      id: d.id,
      doorNumber: d.doorNumber,
      doorCode: d.doorCode,
    })),
    isExisting: false,
    isCompleted: isFinalBatch,
    remainingDoorsCount: Math.max(0, totalOrderDoorsCount - newCumulativeDelivered),
  };
}
