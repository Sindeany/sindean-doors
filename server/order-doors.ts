import { and, asc, eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "../drizzle/schema.js";

export class OrderDoorDomainError extends Error {
  readonly code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST" | "FORBIDDEN";

  constructor(
    code: "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST" | "FORBIDDEN",
    message: string
  ) {
    super(message);
    this.name = "OrderDoorDomainError";
    this.code = code;
  }
}

export type DoorSpecificationInput = {
  model?: string;
  width?: number;
  height?: number;
  direction?: "right" | "left" | "universal" | "none" | "";
  doorColor?: string | null;
  frameColor?: string | null;
  frameType?: string | null;
  edgeType?: "ABS" | "film" | string | null;
  lockType?: string | null;
  hingeType?: string | null;
  location?: string | null;
  room?: string | null;
  quantity?: number;
  specialReqs?: string | null;
  notes?: string | null;
};

export type ExpandedOrderDoor = {
  orderId: number;
  doorNumber: number;
  doorCode: string;
  model: string;
  width: number;
  height: number;
  direction: "right" | "left" | "universal" | "none";
  doorColor: string | null;
  frameColor: string | null;
  frameType: string | null;
  edgeType: string | null;
  lockType: string | null;
  hingeType: string | null;
  location: string | null;
  specialReqs: string | null;
  createdAt: number;
  updatedAt: number;
};

function normalizeDirection(
  dir: string | undefined | null
): "right" | "left" | "universal" | "none" {
  if (dir === "right" || dir === "left" || dir === "universal" || dir === "none") {
    return dir;
  }
  if (dir === "يمين") return "right";
  if (dir === "يسار") return "left";
  return "none";
}

/**
 * Expands an array of specification items (which may carry quantity >= 1)
 * into individual physical door records with deterministic sequential door numbers
 * and sticker-ready permanent codes.
 *
 * Example:
 * One spec line with quantity = 3 expands into 3 distinct door identities:
 * doorNumber: 1, 2, 3 with doorCode: SND-2026-0001-D01, SND-2026-0001-D02, SND-2026-0001-D03.
 * Preserves all specifications without loss or synthetic guessing.
 */
export function expandDoorSpecifications(
  orderId: number,
  canonicalNumber: string,
  specs: DoorSpecificationInput[],
  startingDoorNumber = 1,
  now = Date.now()
): ExpandedOrderDoor[] {
  if (!specs || !Array.isArray(specs) || specs.length === 0) {
    throw new OrderDoorDomainError("BAD_REQUEST", "قائمة مواصفات الأبواب فارغة");
  }

  const result: ExpandedOrderDoor[] = [];
  let currentDoorNum = startingDoorNumber;

  for (let i = 0; i < specs.length; i++) {
    const item = specs[i];
    // No silent coercion: a missing quantity means one door; anything else must be a positive integer.
    const qty = item.quantity === undefined || item.quantity === null ? 1 : item.quantity;
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty <= 0) {
      throw new OrderDoorDomainError(
        "BAD_REQUEST",
        `كمية الأبواب في البند رقم ${i + 1} يجب أن تكون عدداً صحيحاً موجباً`
      );
    }
    const width = Number(item.width);
    const height = Number(item.height);

    if (!Number.isFinite(width) || width <= 0) {
      throw new OrderDoorDomainError(
        "BAD_REQUEST",
        `عرض الباب غير صالح في البند رقم ${i + 1}`
      );
    }
    if (!Number.isFinite(height) || height <= 0) {
      throw new OrderDoorDomainError(
        "BAD_REQUEST",
        `ارتفاع الباب غير صالح في البند رقم ${i + 1}`
      );
    }
    // order_doors.width/height are integer columns: a fractional size is refused, never rounded.
    if (!Number.isInteger(width) || !Number.isInteger(height)) {
      throw new OrderDoorDomainError(
        "BAD_REQUEST",
        `مقاس الباب في البند رقم ${i + 1} كسري ولا يمكن تسجيله دون تقريب؛ صحّح المقاس`
      );
    }

    const model = (item.model && item.model.trim()) || "WPC";
    const direction = normalizeDirection(item.direction);
    const doorColor = item.doorColor?.trim() || null;
    const frameColor = item.frameColor?.trim() || null;
    const frameType = item.frameType?.trim() || null;
    const edgeType = item.edgeType?.trim() || null;
    const lockType = item.lockType?.trim() || null;
    const hingeType = item.hingeType?.trim() || null;
    const location = (item.location || item.room)?.trim() || null;
    const specialReqs = (item.specialReqs || item.notes)?.trim() || null;

    for (let q = 0; q < qty; q++) {
      const doorNum = currentDoorNum++;
      const doorCode = `${canonicalNumber}-D${String(doorNum).padStart(2, "0")}`;

      result.push({
        orderId,
        doorNumber: doorNum,
        doorCode,
        model,
        width,
        height,
        direction,
        doorColor,
        frameColor,
        frameType,
        edgeType,
        lockType,
        hingeType,
        location,
        specialReqs,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  return result;
}

type OrderDoorTx = Pick<
  MySql2Database<typeof schema>,
  "insert" | "select" | "update" | "delete"
>;

/**
 * Ensures individual order doors are created in MySQL within the caller's transaction.
 * 
 * Rules:
 * 1. Locks the door_orders row first.
 * 2. If order_doors already exist for this order:
 *    - Preserves existing stable identities (no duplicates, no re-generation).
 *    - Returns existing identities with isExisting = true.
 * 3. If no order_doors exist:
 *    - Expands specifications (supporting quantity >= 1 per specification row).
 *    - Inserts all doors.
 *    - Emits audit event order.doors.registered.
 *    - Returns created identities with isExisting = false.
 */
export async function ensureOrderDoors(
  tx: OrderDoorTx,
  orderId: number,
  specs: DoorSpecificationInput[],
  options?: {
    actorStaffUserId?: number | null;
    canonicalNumber?: string;
    now?: number;
    lockedOrder?: {
      id: number;
      canonicalNumber?: string | null;
      commercialStatus?: string | null;
      status?: string | null;
      totalDoors?: number | null;
    };
  }
): Promise<{
  orderId: number;
  doors: schema.OrderDoor[];
  isExisting: boolean;
}> {
  const now = options?.now ?? Date.now();

  // 1. Lock commercial order row (or reuse caller's locked row)
  let order = options?.lockedOrder;
  if (!order) {
    const [fetched] = await tx
      .select({
        id: schema.doorOrders.id,
        canonicalNumber: schema.doorOrders.canonicalNumber,
        commercialStatus: schema.doorOrders.commercialStatus,
        status: schema.doorOrders.status,
        totalDoors: schema.doorOrders.totalDoors,
      })
      .from(schema.doorOrders)
      .where(eq(schema.doorOrders.id, orderId))
      .for("update")
      .limit(1);
    order = fetched;
  }

  if (!order) {
    throw new OrderDoorDomainError("NOT_FOUND", "الطلب التجاري غير موجود");
  }

  if (order.commercialStatus === "cancelled" || order.status === "cancelled") {
    throw new OrderDoorDomainError("CONFLICT", "لا يمكن تسجيل أو إنشاء أبواب لطلب ملغى");
  }

  if (order.commercialStatus === "rejected") {
    throw new OrderDoorDomainError("CONFLICT", "لا يمكن تسجيل أو إنشاء أبواب لطلب مرفوض");
  }

  const canonical = options?.canonicalNumber || order.canonicalNumber || `SND-${order.id}`;

  // 2. Check existing order_doors rows
  const existingDoors =
    (await tx
      .select()
      .from(schema.orderDoors)
      .where(eq(schema.orderDoors.orderId, orderId))
      .for("update")) || [];
  if (Array.isArray(existingDoors)) {
    existingDoors.sort((a, b) => a.doorNumber - b.doorNumber);
  }

  if (existingDoors.length > 0) {
    // Idempotent: return existing identities without re-creating or altering
    return {
      orderId,
      doors: existingDoors,
      isExisting: true,
    };
  }

  // 3. Expand incoming specifications
  const expanded = expandDoorSpecifications(orderId, canonical, specs, 1, now);

  if (expanded.length === 0) {
    throw new OrderDoorDomainError(
      "BAD_REQUEST",
      "لم ينتج عن المواصفات المقدمة أي أبواب صالحة للإنشاء"
    );
  }

  // 4. Validate quantity matches approved order totalDoors (a missing or invalid contract count is refused)
  const approvedTotal = order.totalDoors;
  if (approvedTotal == null || !Number.isInteger(approvedTotal) || approvedTotal <= 0) {
    throw new OrderDoorDomainError(
      "BAD_REQUEST",
      "عدد الأبواب التعاقدي للطلب غير محدد أو غير صالح؛ لا يمكن تسجيل الأبواب"
    );
  }
  if (expanded.length !== approvedTotal) {
    throw new OrderDoorDomainError(
      "BAD_REQUEST",
      `عدد الأبواب في المواصفات (${expanded.length}) لا يطابق العدد المعتمد للطلب (${approvedTotal})`
    );
  }

  // 5. Insert each door record
  for (const door of expanded) {
    await tx.insert(schema.orderDoors).values({
      orderId: door.orderId,
      doorNumber: door.doorNumber,
      doorCode: door.doorCode,
      model: door.model,
      width: door.width,
      height: door.height,
      direction: door.direction,
      doorColor: door.doorColor,
      frameColor: door.frameColor,
      frameType: door.frameType,
      edgeType: door.edgeType,
      lockType: door.lockType,
      hingeType: door.hingeType,
      location: door.location,
      specialReqs: door.specialReqs,
      createdAt: door.createdAt,
      updatedAt: door.updatedAt,
    });
  }

  // 5. Query inserted records
  const createdDoors =
    (await tx
      .select()
      .from(schema.orderDoors)
      .where(eq(schema.orderDoors.orderId, orderId))) || [];
  if (Array.isArray(createdDoors)) {
    createdDoors.sort((a, b) => a.doorNumber - b.doorNumber);
  }

  // 6. Record audit event
  await tx.insert(schema.auditEvents).values({
    eventType: "order.doors.registered",
    entityType: "door_order",
    entityId: orderId,
    canonicalNumber: order.canonicalNumber,
    actorStaffUserId: options?.actorStaffUserId || null,
    occurredAt: now,
    beforeJson: null,
    afterJson: {
      totalDoors: createdDoors.length,
      doors: createdDoors.map((d) => ({
        id: d.id,
        doorNumber: d.doorNumber,
        doorCode: d.doorCode,
        width: d.width,
        height: d.height,
        direction: d.direction,
      })),
    },
  });

  return {
    orderId,
    doors: createdDoors,
    isExisting: false,
  };
}

/**
 * Lists permanent order doors for a given orderId, ordered by doorNumber.
 */
export async function listOrderDoors(
  reader: any,
  orderId: number
): Promise<schema.OrderDoor[]> {
  return await reader
    .select()
    .from(schema.orderDoors)
    .where(eq(schema.orderDoors.orderId, orderId))
    .orderBy(asc(schema.orderDoors.doorNumber));
}

/**
 * Historical order inspection protocol.
 * Analyzes whether historical order JSON data has coherent specifications
 * and matches the totalDoors count, without performing automatic backfill.
 */
export async function inspectHistoricalOrderDoors(
  reader: any,
  orderId: number
): Promise<{
  orderId: number;
  canonicalNumber: string | null;
  totalDoors: number | null;
  existingRegisteredDoors: number;
  hasWorkOrderDoors: boolean;
  workOrderDoorItemsCount: number;
  calculatedDoorQuantity: number;
  isConsistent: boolean;
  canSafelyRegister: boolean;
  candidateSpecs: DoorSpecificationInput[];
  issues: string[];
}> {
  const [order] = await reader
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      totalDoors: schema.doorOrders.totalDoors,
      dimensions: schema.doorOrders.dimensions,
      selections: schema.doorOrders.selections,
      commercialStatus: schema.doorOrders.commercialStatus,
      status: schema.doorOrders.status,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .limit(1);

  if (!order) {
    throw new OrderDoorDomainError("NOT_FOUND", "الطلب غير موجود");
  }

  const existing = await listOrderDoors(reader, orderId);
  const issues: string[] = [];

  const wos = await reader
    .select({
      id: schema.workOrders.id,
      woNumber: schema.workOrders.woNumber,
      doors: schema.workOrders.doors,
      totalDoors: schema.workOrders.totalDoors,
      status: schema.workOrders.status,
    })
    .from(schema.workOrders)
    .where(eq(schema.workOrders.orderId, orderId));

  const candidateSpecs: DoorSpecificationInput[] = [];
  let calculatedQty = 0;
  let hasWoDoors = false;

  for (const wo of wos) {
    if (Array.isArray(wo.doors) && wo.doors.length > 0) {
      hasWoDoors = true;
      for (const item of wo.doors as any[]) {
        const qty = Number(item.quantity) || 1;
        calculatedQty += qty;
        candidateSpecs.push({
          model: item.model,
          width: item.width,
          height: item.height,
          direction: item.direction,
          doorColor: item.doorColor,
          frameColor: item.frameColor,
          frameType: item.frameType,
          edgeType: item.edgeType,
          lockType: item.lockType,
          hingeType: item.hingeType,
          location: item.room || item.location,
          quantity: qty,
          specialReqs: item.specialReqs,
        });
      }
    }
  }

  if (existing.length > 0) {
    issues.push(`تم تسجيل ${existing.length} باب بالفعل لهذا الطلب`);
  }

  if (!hasWoDoors) {
    issues.push("لا توجد مصفوفة أبواب معرفة في أوامر التشغيل المرتبطة");
  } else if (order.totalDoors != null && calculatedQty !== order.totalDoors) {
    issues.push(
      `عدم تطابق في الكميات: إجمالي الطلب (${order.totalDoors}) لا يساوي مجموع أبواب أوامر التشغيل (${calculatedQty})`
    );
  }

  const isConsistent = issues.length === 0 && candidateSpecs.length > 0;
  const canSafelyRegister = isConsistent && existing.length === 0;

  return {
    orderId,
    canonicalNumber: order.canonicalNumber,
    totalDoors: order.totalDoors,
    existingRegisteredDoors: existing.length,
    hasWorkOrderDoors: hasWoDoors,
    workOrderDoorItemsCount: candidateSpecs.length,
    calculatedDoorQuantity: calculatedQty,
    isConsistent,
    canSafelyRegister,
    candidateSpecs,
    issues,
  };
}
