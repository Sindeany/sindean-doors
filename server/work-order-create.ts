import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "../drizzle/schema.js";
import { frameColorCatalogIds } from "../shared/catalog-labels.js";
import { commercialStatusLabelAr } from "../shared/status-labels.js";
import type { ManufactureConfirmationGroup } from "../shared/manufacture-confirmations.js";
import { minorToString, parseExactMinor } from "./advance-payment.js";
import { ensureOrderDoors, OrderDoorDomainError, type DoorSpecificationInput } from "./order-doors.js";
import {
  allocateValueMinor,
  buildDeptTasks,
  buildWorkOrderDoorLines,
  bindConfirmationFrameColors,
  capProblems,
  deriveApprovedSpec,
  nextWorkOrderNumber,
  parseConfirmationGroups,
  partialSplitRefusal,
  readSiblingValueMinor,
  verifyRegisteredDoors,
  type ApprovedSpec,
  type RegisteredDoorRow,
} from "./work-order-spec.js";

export const WORK_ORDER_CREATED_EVENT = "work_order.created";

/**
 * Cancelled legacy orders are already hidden from the admin order list and from
 * convert-to-work-order. Commercial cancelled and rejected are terminal.
 */
export type WorkOrderLinkRefusal = "missing" | "cancelled" | "rejected";

const WORK_ORDER_LINK_MESSAGES: Record<
  WorkOrderLinkRefusal,
  { code: "NOT_FOUND" | "CONFLICT"; message: string }
> = {
  missing: { code: "NOT_FOUND", message: "الطلب التجاري غير موجود" },
  cancelled: { code: "CONFLICT", message: "لا يمكن ربط أمر تشغيل بطلب ملغى" },
  rejected: {
    code: "CONFLICT",
    message: "لا يمكن ربط أمر تشغيل بطلب تجاري مرفوض",
  },
};

export function workOrderLinkRefusal(order: {
  status: string;
  commercialStatus: string | null;
} | null): WorkOrderLinkRefusal | null {
  if (!order) return "missing";
  if (order.status === "cancelled" || order.commercialStatus === "cancelled") {
    return "cancelled";
  }
  if (order.commercialStatus === "rejected") return "rejected";
  return null;
}

function errorChain(error: unknown): Array<{ errno?: unknown; code?: unknown }> {
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  const found: Array<{ errno?: unknown; code?: unknown }> = [];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current as { errno?: unknown; code?: unknown; cause?: unknown };
    found.push(record);
    if ("cause" in record) queue.push(record.cause);
  }
  return found;
}

export function isUnlinkedOrderInsertError(error: unknown): boolean {
  return errorChain(error).some((e) => e.errno === 1452 || e.code === "ER_NO_REFERENCED_ROW_2");
}

export function isDuplicateKeyError(error: unknown): boolean {
  return errorChain(error).some((e) => e.errno === 1062 || e.code === "ER_DUP_ENTRY");
}

export function refusalError(refusal: WorkOrderLinkRefusal): TRPCError {
  const failure = WORK_ORDER_LINK_MESSAGES[refusal];
  return new TRPCError({ code: failure.code, message: failure.message });
}

type CreateTx = Pick<MySql2Database<typeof schema>, "select" | "insert" | "update" | "delete">;

async function readLatestCatalog(tx: CreateTx): Promise<unknown> {
  const rows = await tx
    .select({
      sectionsJson: schema.productOptions.sectionsJson,
      updatedAt: schema.productOptions.updatedAt,
    })
    .from(schema.productOptions)
    .where(sql`1`);
  const latest = [...rows].sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt))[0];
  if (!latest || typeof latest.sectionsJson !== "string" || latest.sectionsJson.trim() === "") return null;
  try {
    return JSON.parse(latest.sectionsJson) as unknown;
  } catch {
    return null;
  }
}

export type CreateWorkOrderInput = {
  orderId: number;
  quantity?: number;
  startDate: string;
  dueDate: string;
  priority: "normal" | "urgent" | "vip";
  supervisorName: string;
  notes?: string;
  manufactureConfirmations?: ManufactureConfirmationGroup[];
};

export type CreateWorkOrderResult = {
  id: number;
  woNumber: string;
  totalDoors: number;
  valueMinor: string;
  orderDoors: "created" | "reused";
};

function insertIdOf(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = Number((header as { insertId?: number } | undefined)?.insertId);
  return Number.isInteger(insertId) && insertId > 0 ? insertId : 0;
}

function conflict(message: string): TRPCError {
  return new TRPCError({ code: "CONFLICT", message });
}

function precondition(prefix: string, problems: string[]): TRPCError {
  return new TRPCError({
    code: "PRECONDITION_FAILED",
    message: `${prefix}: ${capProblems(problems).join("؛ ")}`,
  });
}

/**
 * Creates one work order from an approved commercial order, inside the caller's transaction.
 *
 * Lock order (identical on every path that writes work orders):
 *   door_orders -> commercial_releases -> every work_orders row of the order (by id)
 *   -> order_doors -> audit_events.
 * All checks run before the first write. Nothing the client sends decides status, progress,
 * tasks, door count, specifications, value or number. `actor` is the staff session.
 */
export async function createWorkOrder(
  tx: CreateTx,
  input: CreateWorkOrderInput,
  actor: { userId: number },
  now = Date.now()
): Promise<CreateWorkOrderResult> {
  if (!Number.isInteger(actor.userId) || actor.userId <= 0) {
    throw conflict("هوية الموظف غير صالحة");
  }

  // 1. door_orders first.
  const [order] = await tx
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      status: schema.doorOrders.status,
      commercialStatus: schema.doorOrders.commercialStatus,
      totalDoors: schema.doorOrders.totalDoors,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
      productName: schema.doorOrders.productName,
      dimensions: schema.doorOrders.dimensions,
      selections: schema.doorOrders.selections,
      customerName: schema.doorOrders.customerName,
      customerPhone: schema.doorOrders.customerPhone,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, input.orderId))
    .for("update")
    .limit(1);
  const refusal = workOrderLinkRefusal(order ?? null);
  if (refusal) throw refusalError(refusal);

  if (order.commercialStatus === null) {
    throw conflict(
      "طلب قديم خارج دورة الاعتماد التجاري: لا تُنشأ له أوامر تشغيل جديدة (الأوامر القائمة تكمل وفق بوابة الإنتاج)"
    );
  }
  if (order.commercialStatus !== "approved") {
    throw conflict(`لا يمكن إنشاء أمر تشغيل قبل الاعتماد التجاري للطلب (الحالة: ${commercialStatusLabelAr(order.commercialStatus)})`);
  }
  if (order.status === "delivered") {
    throw conflict("لا يمكن إنشاء أمر تشغيل لطلب تم تسليمه");
  }
  const canonicalNumber = order.canonicalNumber;
  if (!canonicalNumber) {
    throw conflict("لا يمكن إنشاء أمر تشغيل لطلب بلا رقم موحد");
  }

  // 2. commercial_releases second.
  const [existingRelease] = await tx
    .select({ id: schema.commercialReleases.id })
    .from(schema.commercialReleases)
    .where(eq(schema.commercialReleases.doorOrderId, order.id))
    .for("update")
    .limit(1);
  if (existingRelease) {
    throw conflict("لا يمكن إنشاء أمر تشغيل جديد لطلب صدر له إذن صرف تجاري");
  }

  // 3. Every work order of the order (cancelled too, for numbering), by id.
  const siblings = await tx
    .select({
      id: schema.workOrders.id,
      woNumber: schema.workOrders.woNumber,
      status: schema.workOrders.status,
      totalDoors: schema.workOrders.totalDoors,
    })
    .from(schema.workOrders)
    .where(eq(schema.workOrders.orderId, order.id))
    .orderBy(asc(schema.workOrders.id))
    .for("update");
  const active = siblings.filter((wo) => wo.status !== "cancelled");

  // 4. Contract quantity guard.
  const contractDoors = order.totalDoors;
  if (typeof contractDoors !== "number" || !Number.isInteger(contractDoors) || contractDoors <= 0) {
    throw conflict("عدد الأبواب التعاقدي للطلب غير محدد أو غير صالح");
  }
  let activeDoors = 0;
  for (const wo of active) {
    if (!Number.isInteger(wo.totalDoors) || wo.totalDoors <= 0) {
      throw conflict(`عدد الأبواب في أمر التشغيل ${wo.woNumber} غير صالح (يجب أن يكون عدداً صحيحاً موجباً)`);
    }
    activeDoors += wo.totalDoors;
  }
  const remaining = contractDoors - activeDoors;
  if (remaining <= 0) {
    throw conflict(
      activeDoors > contractDoors
        ? `مجموع أبواب أوامر التشغيل النشطة (${activeDoors}) يتجاوز العدد التعاقدي (${contractDoors})`
        : `لا يوجد عدد متبقٍ من أبواب العقد (${contractDoors}) لإصدار أمر تشغيل جديد`
    );
  }
  const quantity = input.quantity ?? remaining;
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "كمية أمر التشغيل يجب أن تكون عدداً صحيحاً موجباً" });
  }
  if (quantity > remaining) {
    throw conflict(`كمية أمر التشغيل (${quantity}) تتجاوز المتبقي من العدد التعاقدي (${remaining})`);
  }

  // 5. Accepted contractual total (exact minor units).
  const accepted = parseExactMinor(order.acceptedTotalMinor);
  if (accepted == null || accepted <= 0n) {
    throw conflict("حدّد الإجمالي التعاقدي المقبول للطلب أولاً قبل إصدار أمر التشغيل");
  }

  // 6. Specification from the approved order. Missing frame_color does not block here:
  // approval already required it, so only orders approved before that rule reach this path.
  const specVerdict = deriveApprovedSpec(order, "work_order");
  if (!specVerdict.ok) {
    throw precondition("بيانات الطلب المعتمد لا تكفي لإصدار أمر التشغيل", specVerdict.problems);
  }
  const spec = specVerdict.value;

  // 7. Financial allocation: earlier active orders must prove their own exact value.
  let siblingsTotal = 0n;
  if (active.length > 0) {
    const events = await tx
      .select({ entityId: schema.auditEvents.entityId, afterJson: schema.auditEvents.afterJson })
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.entityType, "work_order"),
          eq(schema.auditEvents.eventType, WORK_ORDER_CREATED_EVENT),
          inArray(
            schema.auditEvents.entityId,
            active.map((wo) => wo.id)
          )
        )
      );
    for (const wo of active) {
      const sibling = readSiblingValueMinor(wo, events);
      if (!sibling.ok) throw conflict(sibling.reason);
      siblingsTotal += sibling.value;
    }
  }
  const allocation = allocateValueMinor({
    accepted,
    totalDoors: contractDoors,
    quantity,
    remaining,
    siblingsTotal,
  });
  if (!allocation.ok) throw conflict(allocation.reason);
  const valueMinor = allocation.value;

  // 8. Work order number: highest known sequence + 1, from rows and creation audit events.
  const auditNumbers = await tx
    .select({ afterJson: schema.auditEvents.afterJson })
    .from(schema.auditEvents)
    .where(
      and(
        eq(schema.auditEvents.entityType, "work_order"),
        eq(schema.auditEvents.eventType, WORK_ORDER_CREATED_EVENT),
        eq(schema.auditEvents.canonicalNumber, canonicalNumber)
      )
    );
  const known: string[] = siblings.map((wo) => wo.woNumber);
  for (const event of auditNumbers) {
    const after = event.afterJson as { woNumber?: unknown } | null;
    if (after && typeof after.woNumber === "string") known.push(after.woNumber);
  }
  const numbering = nextWorkOrderNumber(canonicalNumber, known);
  if (!numbering.ok) throw conflict(numbering.reason);

  // 9. order_doors: register once for the whole contract, or verify and reuse. Never repair.
  const registered = await tx
    .select()
    .from(schema.orderDoors)
    .where(eq(schema.orderDoors.orderId, order.id))
    .for("update");
  let confirmationGroups: ManufactureConfirmationGroup[];
  let orderDoorsMode: "created" | "reused";

  const submittedRaw =
    input.manufactureConfirmations === undefined
      ? null
      : parseConfirmationGroups(input.manufactureConfirmations, contractDoors);
  if (submittedRaw && !submittedRaw.ok) {
    throw precondition("تأكيدات التصنيع غير صالحة", submittedRaw.problems);
  }
  const catalog = await readLatestCatalog(tx);
  const submitted = submittedRaw?.ok
    ? bindConfirmationFrameColors(submittedRaw.value, spec, frameColorCatalogIds(catalog))
    : submittedRaw;
  if (submitted && !submitted.ok) {
    throw precondition("لون الإطار في التأكيد لا يطابق الطلب", submitted.problems);
  }

  if (registered.length === 0) {
    if (active.length > 0) {
      throw conflict(
        "لا توجد هويات أبواب مسجلة رغم وجود أوامر تشغيل نشطة للطلب؛ لا تُسجَّل تلقائياً. استخدم التسجيل التاريخي اليدوي ثم أعد المحاولة"
      );
    }
    if (!submitted) {
      const required = parseConfirmationGroups(undefined, contractDoors);
      throw precondition("تأكيدات التصنيع مطلوبة", required.ok ? [] : required.problems);
    }
    confirmationGroups = submitted.value;
    // Checked BEFORE registering any door: a refused split must not leave identities behind.
    const splitRefusal = partialSplitRefusal({ quantity, totalDoors: contractDoors, groups: confirmationGroups });
    if (splitRefusal) throw conflict(splitRefusal);
    const specs: DoorSpecificationInput[] = confirmationGroups.map((group) => ({
      model: spec.model,
      width: spec.width,
      height: spec.height,
      direction: group.direction,
      doorColor: spec.doorColor,
      frameColor: group.frameColor,
      frameType: group.frameType,
      edgeType: group.edgeType,
      lockType: spec.lockType,
      hingeType: spec.hingeType,
      quantity: group.quantity,
    }));
    try {
      await ensureOrderDoors(tx, order.id, specs, {
        actorStaffUserId: actor.userId,
        canonicalNumber,
        now,
        lockedOrder: {
          id: order.id,
          canonicalNumber,
          commercialStatus: order.commercialStatus,
          status: order.status,
          totalDoors: contractDoors,
        },
      });
    } catch (error) {
      if (error instanceof OrderDoorDomainError) {
        throw new TRPCError({ code: error.code, message: error.message });
      }
      throw error;
    }
    orderDoorsMode = "created";
  } else {
    const verdict = verifyRegisteredDoors({
      rows: registered.map(
        (row): RegisteredDoorRow => ({
          doorNumber: row.doorNumber,
          doorCode: row.doorCode,
          model: row.model,
          width: row.width,
          height: row.height,
          direction: row.direction,
          doorColor: row.doorColor,
          frameColor: row.frameColor,
          frameType: row.frameType,
          edgeType: row.edgeType,
          lockType: row.lockType,
          hingeType: row.hingeType,
        })
      ),
      spec,
      canonicalNumber,
      totalDoors: contractDoors,
      submittedGroups: submitted ? submitted.value : null,
      laterWorkOrder: active.length > 0,
    });
    if (!verdict.ok) {
      throw precondition("تعذر اعتماد أبواب الطلب المسجلة (لم يُعدَّل أي صف)", verdict.problems);
    }
    confirmationGroups = verdict.value.confirmationGroups;
    const splitRefusal = partialSplitRefusal({ quantity, totalDoors: contractDoors, groups: confirmationGroups });
    if (splitRefusal) throw conflict(splitRefusal);
    orderDoorsMode = "reused";
  }

  // 10. The work order itself.
  const frameColors = [...new Set(confirmationGroups.map((g) => g.frameColor))];
  const frameTypes = [...new Set(confirmationGroups.map((g) => g.frameType))];
  const inserted = await tx.insert(schema.workOrders).values({
    orderId: order.id,
    woNumber: numbering.woNumber,
    poNumber: canonicalNumber,
    distributorName: order.customerName,
    distributorPhone: order.customerPhone,
    issuedAt: now,
    startDate: input.startDate,
    dueDate: input.dueDate,
    status: "issued",
    priority: input.priority,
    orderType: "standard",
    totalDoors: quantity,
    // Display only (FLOAT). The exact value lives in the creation audit event.
    totalValue: Number(valueMinor) / 100,
    doors: buildWorkOrderDoorLines({ quantity, totalDoors: contractDoors, spec, groups: confirmationGroups }),
    deptTasks: buildDeptTasks({
      quantity,
      startDate: input.startDate,
      dueDate: input.dueDate,
      spec,
      frameColors,
      catalog,
      frameTypes,
    }),
    supervisorName: input.supervisorName,
    notes: input.notes ?? null,
    progressPercent: 0,
    createdAt: now,
    updatedAt: now,
  });
  const id = insertIdOf(inserted);
  if (id <= 0) throw new Error("work order id was not created");

  await tx.insert(schema.auditEvents).values({
    eventType: WORK_ORDER_CREATED_EVENT,
    entityType: "work_order",
    entityId: id,
    canonicalNumber,
    actorStaffUserId: actor.userId,
    occurredAt: now,
    beforeJson: null,
    afterJson: {
      orderId: order.id,
      woNumber: numbering.woNumber,
      quantity,
      valueMinor: minorToString(valueMinor),
      orderDoors: orderDoorsMode,
      manufactureConfirmations: confirmationGroups,
    },
  });

  return {
    id,
    woNumber: numbering.woNumber,
    totalDoors: quantity,
    valueMinor: minorToString(valueMinor),
    orderDoors: orderDoorsMode,
  };
}

export type CreationPreview = {
  orderId: number;
  /** Advisory only: the authoritative decision is re-made under locks by createWorkOrder. */
  eligible: boolean;
  blockers: string[];
  canonicalNumber: string | null;
  totalDoors: number | null;
  activeWorkOrderDoors: number;
  remaining: number | null;
  spec: ApprovedSpec | null;
  specProblems: string[];
  doorsRegistered: boolean;
  /** Registered doors passed the same verification create performs (false when none are registered). */
  registeredDoorsConsistent: boolean;
  /** null until doors are registered; false when several confirmation groups forbid a partial order. */
  partialSplitAllowed: boolean | null;
  /**
   * Confirmations must be sent only on the first registration of the order doors (no registered
   * doors and no active work order). In every other case the server reads or already holds them,
   * so the wizard must not ask for them again.
   */
  confirmationsRequired: boolean;
  /** Confirmations may be sent (and must then match) only while no other active work order exists. */
  confirmationsAllowed: boolean;
  /**
   * Customer and order identity, read from the approved order. The work order copies these from
   * the order on the server (poNumber = canonical number), so the wizard shows them read-only and
   * never asks staff to type them again.
   */
  header: {
    canonicalNumber: string | null;
    customerName: string;
    customerPhone: string;
    notes: string | null;
  } | null;
};

/** Read-only, lock-free summary for the wizard. Never a substitute for createWorkOrder's checks. */
export async function readCreationPreview(
  reader: Pick<MySql2Database<typeof schema>, "select">,
  orderId: number
): Promise<CreationPreview> {
  const empty: CreationPreview = {
    orderId,
    eligible: false,
    blockers: [],
    canonicalNumber: null,
    totalDoors: null,
    activeWorkOrderDoors: 0,
    remaining: null,
    spec: null,
    specProblems: [],
    doorsRegistered: false,
    registeredDoorsConsistent: false,
    partialSplitAllowed: null,
    confirmationsRequired: false,
    confirmationsAllowed: false,
    header: null,
  };
  const [order] = await reader
    .select({
      id: schema.doorOrders.id,
      canonicalNumber: schema.doorOrders.canonicalNumber,
      status: schema.doorOrders.status,
      commercialStatus: schema.doorOrders.commercialStatus,
      totalDoors: schema.doorOrders.totalDoors,
      acceptedTotalMinor: schema.doorOrders.acceptedTotalMinor,
      productName: schema.doorOrders.productName,
      dimensions: schema.doorOrders.dimensions,
      selections: schema.doorOrders.selections,
      customerName: schema.doorOrders.customerName,
      customerPhone: schema.doorOrders.customerPhone,
      notes: schema.doorOrders.notes,
    })
    .from(schema.doorOrders)
    .where(eq(schema.doorOrders.id, orderId))
    .limit(1);
  const refusal = workOrderLinkRefusal(order ?? null);
  if (refusal) {
    return { ...empty, blockers: [WORK_ORDER_LINK_MESSAGES[refusal].message] };
  }

  const blockers: string[] = [];
  if (order.commercialStatus === null) {
    blockers.push("طلب قديم خارج دورة الاعتماد التجاري: لا تُنشأ له أوامر تشغيل جديدة");
  } else if (order.commercialStatus !== "approved") {
    blockers.push(`الطلب لم يُعتمد تجارياً بعد (الحالة: ${commercialStatusLabelAr(order.commercialStatus)})`);
  }
  if (order.status === "delivered") blockers.push("الطلب تم تسليمه");
  if (!order.canonicalNumber) blockers.push("الطلب بلا رقم موحد");
  const accepted = parseExactMinor(order.acceptedTotalMinor);
  if (accepted == null || accepted <= 0n) blockers.push("لم يُحدَّد الإجمالي التعاقدي المقبول للطلب");

  const [release] = await reader
    .select({ id: schema.commercialReleases.id })
    .from(schema.commercialReleases)
    .where(eq(schema.commercialReleases.doorOrderId, order.id))
    .limit(1);
  if (release) blockers.push("صدر للطلب إذن صرف تجاري");

  const workOrders = await reader
    .select({ totalDoors: schema.workOrders.totalDoors, status: schema.workOrders.status })
    .from(schema.workOrders)
    .where(eq(schema.workOrders.orderId, order.id));
  const active = workOrders.filter((wo) => wo.status !== "cancelled");
  const activeDoors = active.reduce((sum, wo) => sum + (Number.isInteger(wo.totalDoors) ? wo.totalDoors : 0), 0);
  const contractDoors =
    typeof order.totalDoors === "number" && Number.isInteger(order.totalDoors) && order.totalDoors > 0
      ? order.totalDoors
      : null;
  if (contractDoors === null) blockers.push("عدد الأبواب التعاقدي غير محدد أو غير صالح");
  const remaining = contractDoors === null ? null : contractDoors - activeDoors;
  if (remaining !== null && remaining <= 0) blockers.push("لا يوجد عدد متبقٍ من أبواب العقد");

  const specVerdict = deriveApprovedSpec(order, "work_order");
  const specProblems = specVerdict.ok ? [] : specVerdict.problems;
  blockers.push(...specProblems);

  const registered = await reader
    .select()
    .from(schema.orderDoors)
    .where(eq(schema.orderDoors.orderId, order.id));
  const doorsRegistered = registered.length > 0;

  // createWorkOrder refuses this state: an active work order without any registered door is never
  // repaired automatically.
  if (!doorsRegistered && active.length > 0) {
    blockers.push(
      "لا توجد هويات أبواب مسجلة رغم وجود أوامر تشغيل نشطة للطلب؛ لا تُسجَّل تلقائياً. استخدم التسجيل التاريخي اليدوي ثم أعد المحاولة"
    );
  }

  // Doors registered beforehand are verified exactly as create will verify them. A consistent
  // registration needs no confirmations from the wizard; an inconsistent one blocks with the report.
  let registeredDoorsConsistent = false;
  let partialSplitAllowed: boolean | null = null;
  if (doorsRegistered && specVerdict.ok && order.canonicalNumber && contractDoors !== null) {
    const verdict = verifyRegisteredDoors({
      rows: registered.map(
        (row): RegisteredDoorRow => ({
          doorNumber: row.doorNumber,
          doorCode: row.doorCode,
          model: row.model,
          width: row.width,
          height: row.height,
          direction: row.direction,
          doorColor: row.doorColor,
          frameColor: row.frameColor,
          frameType: row.frameType,
          edgeType: row.edgeType,
          lockType: row.lockType,
          hingeType: row.hingeType,
        })
      ),
      spec: specVerdict.value,
      canonicalNumber: order.canonicalNumber,
      totalDoors: contractDoors,
      submittedGroups: null,
      laterWorkOrder: active.length > 0,
    });
    if (verdict.ok) {
      registeredDoorsConsistent = true;
      partialSplitAllowed = verdict.value.confirmationGroups.length === 1;
    } else {
      blockers.push(`أبواب الطلب المسجلة غير متسقة: ${verdict.problems.join("؛ ")}`);
    }
  }

  return {
    orderId,
    eligible: blockers.length === 0,
    blockers,
    canonicalNumber: order.canonicalNumber,
    totalDoors: contractDoors,
    activeWorkOrderDoors: activeDoors,
    remaining,
    spec: specVerdict.ok ? specVerdict.value : null,
    specProblems,
    doorsRegistered,
    registeredDoorsConsistent,
    partialSplitAllowed,
    confirmationsRequired: !doorsRegistered && active.length === 0,
    confirmationsAllowed: active.length === 0,
    header: {
      canonicalNumber: order.canonicalNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      notes: order.notes ?? null,
    },
  };
}
