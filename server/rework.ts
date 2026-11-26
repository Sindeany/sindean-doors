import { eq, and, desc, inArray, sql } from "drizzle-orm";
import { reworkStatusLabelAr } from "../shared/status-labels.js";
import { db, schema } from "./db.js";
import type { StaffRole } from "./staff-sessions.js";

export class ReworkDomainError extends Error {
  constructor(
    public readonly code:
      | "BAD_REQUEST"
      | "FORBIDDEN"
      | "NOT_FOUND"
      | "CONFLICT"
      | "PRECONDITION_FAILED"
      | "INTERNAL_SERVER_ERROR",
    message: string
  ) {
    super(message);
    this.name = "ReworkDomainError";
  }
}

export const REWORK_TEAMS = [
  "laminating",
  "cutting",
  "auto_line",
  "frame_architrave",
  "packing",
] as const;

export type ReworkResponsibleTeam = (typeof REWORK_TEAMS)[number];

export const REWORK_STATUSES = [
  "assigned",
  "in_progress",
  "completed",
  "verified",
  "cancelled",
] as const;

export type ReworkTicketStatus = (typeof REWORK_STATUSES)[number];

export function mayPerformReworkAction(
  staffRoles: readonly string[],
  targetTeam: string
): boolean {
  if (staffRoles.includes("admin") || staffRoles.includes("production_manager")) {
    return true;
  }
  return staffRoles.includes(targetTeam);
}

export function generateReworkTicketNumber(
  woNumberOrPrefix: string,
  seq: number
): string {
  const cleanWo = String(woNumberOrPrefix || "WO").replace(/^WO-?/i, "");
  return `RWK-${cleanWo}-${String(seq).padStart(2, "0")}`;
}

export interface CreateReworkTicketInput {
  orderId: number;
  workOrderId: number;
  qcInspectionId: number;
  orderDoorId?: number | null;
  responsibleTeam: ReworkResponsibleTeam;
  defectType: string;
  defectDescription: string;
  assignedByStaffUserId: number;
}

type DbOrTx = any;

/**
 * Creates and assigns a rework ticket linked to a failed QC inspection.
 */
export async function createReworkTicket(
  dbOrTx: DbOrTx,
  input: CreateReworkTicketInput,
  ticketSeq = 1
) {
  if (!REWORK_TEAMS.includes(input.responsibleTeam)) {
    throw new ReworkDomainError(
      "BAD_REQUEST",
      `فريق العمل المسند إليه غير صالح: ${input.responsibleTeam}`
    );
  }

  if (!input.defectType?.trim()) {
    throw new ReworkDomainError("BAD_REQUEST", "نوع العيب مطلوب لإنشاء تذكرة إعادة العمل");
  }

  if (!input.defectDescription?.trim()) {
    throw new ReworkDomainError("BAD_REQUEST", "وصف العيب مطلوب لإنشاء تذكرة إعادة العمل");
  }

  // Validate orderDoorId if provided
  if (input.orderDoorId != null) {
    let doorRow: any;
    if (typeof dbOrTx.select === "function") {
      const rows = await dbOrTx
        .select()
        .from(schema.orderDoors)
        .where(eq(schema.orderDoors.id, input.orderDoorId))
        .limit(1);
      doorRow = rows[0];
    } else if (dbOrTx.query?.orderDoors) {
      const rows = await dbOrTx.query.orderDoors.findMany({
        where: eq(schema.orderDoors.id, input.orderDoorId),
        limit: 1,
      });
      doorRow = rows[0];
    }

    if (!doorRow) {
      throw new ReworkDomainError(
        "BAD_REQUEST",
        `الباب المحدد برقم ${input.orderDoorId} غير موجود`
      );
    }

    if (doorRow.orderId !== input.orderId) {
      throw new ReworkDomainError(
        "BAD_REQUEST",
        `الباب المحدد برقم ${input.orderDoorId} لا ينتمي للطلب التجاري رقم ${input.orderId}`
      );
    }
  }

  const now = Date.now();
  const ticketNumber = generateReworkTicketNumber(
    `ORD${input.orderId}-WO${input.workOrderId}`,
    ticketSeq
  );

  const insertTarget = dbOrTx.insert ? dbOrTx : db;
  const [res] = await insertTarget.insert(schema.reworkTickets).values({
    ticketNumber,
    orderId: input.orderId,
    workOrderId: input.workOrderId,
    qcInspectionId: input.qcInspectionId,
    orderDoorId: input.orderDoorId ?? null,
    responsibleTeam: input.responsibleTeam,
    defectType: input.defectType.trim(),
    defectDescription: input.defectDescription.trim(),
    status: "assigned",
    assignedByStaffUserId: input.assignedByStaffUserId,
    assignedAt: now,
    startedAt: null,
    completedAt: null,
    resolutionNotes: null,
    verifiedAt: null,
    verifiedByStaffUserId: null,
    verificationQcInspectionId: null,
    createdAt: now,
    updatedAt: now,
  });

  const insertedId = (res as any)?.insertId;

  return {
    id: insertedId,
    ticketNumber,
    orderId: input.orderId,
    workOrderId: input.workOrderId,
    qcInspectionId: input.qcInspectionId,
    orderDoorId: input.orderDoorId ?? null,
    responsibleTeam: input.responsibleTeam,
    defectType: input.defectType.trim(),
    defectDescription: input.defectDescription.trim(),
    status: "assigned" as const,
    assignedByStaffUserId: input.assignedByStaffUserId,
    assignedAt: now,
  };
}

/**
 * Starts repair on an assigned rework ticket by an authorized team member.
 */
export async function startTicketRepair(
  dbOrTx: DbOrTx,
  input: {
    ticketId: number;
    staffUser: { id: number; roles: readonly string[] };
  }
) {
  let ticket: any;
  if (typeof dbOrTx.select === "function") {
    const rows = await dbOrTx
      .select()
      .from(schema.reworkTickets)
      .where(eq(schema.reworkTickets.id, input.ticketId))
      .for?.("update")
      ?.limit(1) ??
      (await dbOrTx
        .select()
        .from(schema.reworkTickets)
        .where(eq(schema.reworkTickets.id, input.ticketId))
        .limit(1));
    ticket = rows[0];
  } else if (dbOrTx.query?.reworkTickets) {
    const rows = await dbOrTx.query.reworkTickets.findMany({
      where: eq(schema.reworkTickets.id, input.ticketId),
      limit: 1,
    });
    ticket = rows[0];
  }

  if (!ticket) {
    throw new ReworkDomainError("NOT_FOUND", "تذكرة إعادة العمل غير موجودة");
  }

  if (!mayPerformReworkAction(input.staffUser.roles, ticket.responsibleTeam)) {
    throw new ReworkDomainError(
      "FORBIDDEN",
      `ليست لديك صلاحية بدء مهام فريق ${ticket.responsibleTeam}`
    );
  }

  if (ticket.status !== "assigned") {
    throw new ReworkDomainError(
      "CONFLICT",
      `لا يمكن بدء الإصلاح للتذكرة ${ticket.ticketNumber} لأن حالتها الحالية هي (${reworkStatusLabelAr(ticket.status)}) وليست مُسندة`
    );
  }

  const now = Date.now();
  const updateTarget = dbOrTx.update ? dbOrTx : db;
  await updateTarget
    .update(schema.reworkTickets)
    .set({
      status: "in_progress",
      startedAt: now,
      updatedAt: now,
    })
    .where(eq(schema.reworkTickets.id, input.ticketId));

  return {
    ...ticket,
    status: "in_progress" as const,
    startedAt: now,
    updatedAt: now,
  };
}

/**
 * Completes repair on an in_progress rework ticket with resolution notes.
 */
export async function completeTicketRepair(
  dbOrTx: DbOrTx,
  input: {
    ticketId: number;
    resolutionNotes: string;
    staffUser: { id: number; roles: readonly string[] };
  }
) {
  if (!input.resolutionNotes?.trim()) {
    throw new ReworkDomainError(
      "BAD_REQUEST",
      "ملاحظات الإصلاح وتفاصيل العمل المنجز مطلوبة عند إتمام التذكرة"
    );
  }

  let ticket: any;
  if (typeof dbOrTx.select === "function") {
    const rows = await dbOrTx
      .select()
      .from(schema.reworkTickets)
      .where(eq(schema.reworkTickets.id, input.ticketId))
      .for?.("update")
      ?.limit(1) ??
      (await dbOrTx
        .select()
        .from(schema.reworkTickets)
        .where(eq(schema.reworkTickets.id, input.ticketId))
        .limit(1));
    ticket = rows[0];
  } else if (dbOrTx.query?.reworkTickets) {
    const rows = await dbOrTx.query.reworkTickets.findMany({
      where: eq(schema.reworkTickets.id, input.ticketId),
      limit: 1,
    });
    ticket = rows[0];
  }

  if (!ticket) {
    throw new ReworkDomainError("NOT_FOUND", "تذكرة إعادة العمل غير موجودة");
  }

  if (!mayPerformReworkAction(input.staffUser.roles, ticket.responsibleTeam)) {
    throw new ReworkDomainError(
      "FORBIDDEN",
      `ليست لديك صلاحية إتمام مهام فريق ${ticket.responsibleTeam}`
    );
  }

  if (ticket.status !== "in_progress") {
    throw new ReworkDomainError(
      "CONFLICT",
      `لا يمكن إتمام الإصلاح للتذكرة ${ticket.ticketNumber} لأن حالتها الحالية هي (${reworkStatusLabelAr(ticket.status)}) وليست قيد التنفيذ`
    );
  }

  const now = Date.now();
  const updateTarget = dbOrTx.update ? dbOrTx : db;
  await updateTarget
    .update(schema.reworkTickets)
    .set({
      status: "completed",
      completedAt: now,
      resolutionNotes: input.resolutionNotes.trim(),
      updatedAt: now,
    })
    .where(eq(schema.reworkTickets.id, input.ticketId));

  return {
    ...ticket,
    status: "completed" as const,
    completedAt: now,
    resolutionNotes: input.resolutionNotes.trim(),
    updatedAt: now,
  };
}

/**
 * Cancels a rework ticket (production_manager only) with a stated technical reason.
 */
export async function cancelTicketRepair(
  dbOrTx: DbOrTx,
  input: {
    ticketId: number;
    reason: string;
    staffUser: { id: number; roles: readonly string[] };
  }
) {
  if (!input.staffUser.roles.includes("production_manager")) {
    throw new ReworkDomainError(
      "FORBIDDEN",
      "إلغاء تذكرة إعادة العمل متاح فقط لمدير الإنتاج وفق الصلاحيات الفنية المعتمدة في وثائق المصنع"
    );
  }

  if (!input.reason?.trim() || input.reason.trim().length < 5) {
    throw new ReworkDomainError(
      "BAD_REQUEST",
      "سبب إلغاء تذكرة إعادة العمل مطلوب ويجب ألا يقل عن 5 أحرف لتوضيح المبرر الفني"
    );
  }

  let ticket: any;
  if (typeof dbOrTx.select === "function") {
    const rows = await dbOrTx
      .select()
      .from(schema.reworkTickets)
      .where(eq(schema.reworkTickets.id, input.ticketId))
      .limit(1);
    ticket = rows[0];
  } else if (dbOrTx.query?.reworkTickets) {
    const rows = await dbOrTx.query.reworkTickets.findMany({
      where: eq(schema.reworkTickets.id, input.ticketId),
      limit: 1,
    });
    ticket = rows[0];
  }

  if (!ticket) {
    throw new ReworkDomainError("NOT_FOUND", "تذكرة إعادة العمل غير موجودة");
  }

  if (ticket.status === "verified") {
    throw new ReworkDomainError(
      "CONFLICT",
      "لا يمكن إلغاء تذكرة معتمدة تم التحقق منها بفحص جودة ناجح"
    );
  }

  if (ticket.status === "cancelled") {
    throw new ReworkDomainError("CONFLICT", "التذكرة ملغاة بالفعل");
  }

  const now = Date.now();
  const cancellationAudit = `[ملغاة بواسطة مدير الإنتاج (مستخدم رقم ${input.staffUser.id}) بتاريخ ${new Date(now).toISOString()}]: ${input.reason.trim()}`;
  const updatedNotes = [ticket.resolutionNotes, cancellationAudit]
    .filter(Boolean)
    .join("\n");

  const updateTarget = dbOrTx.update ? dbOrTx : db;
  await updateTarget
    .update(schema.reworkTickets)
    .set({
      status: "cancelled",
      resolutionNotes: updatedNotes,
      updatedAt: now,
    })
    .where(eq(schema.reworkTickets.id, input.ticketId));

  return {
    ...ticket,
    status: "cancelled" as const,
    resolutionNotes: updatedNotes,
    updatedAt: now,
  };
}

/**
 * Verifies all completed rework tickets for a work order when a formal QC pass inspection is recorded.
 */
export async function verifyCompletedTicketsForWorkOrder(
  dbOrTx: DbOrTx,
  input: {
    workOrderId: number;
    verificationQcInspectionId: number;
    verifiedByStaffUserId: number;
  }
) {
  const now = Date.now();
  let completedTickets: any[] = [];

  if (typeof dbOrTx.select === "function") {
    completedTickets = await dbOrTx
      .select()
      .from(schema.reworkTickets)
      .where(
        and(
          eq(schema.reworkTickets.workOrderId, input.workOrderId),
          eq(schema.reworkTickets.status, "completed")
        )
      );
  } else if (dbOrTx.query?.reworkTickets) {
    completedTickets = await dbOrTx.query.reworkTickets.findMany({
      where: and(
        eq(schema.reworkTickets.workOrderId, input.workOrderId),
        eq(schema.reworkTickets.status, "completed")
      ),
    });
  }

  if (completedTickets.length === 0) {
    return { verifiedCount: 0, ticketIds: [] };
  }

  const updateTarget = dbOrTx.update ? dbOrTx : db;
  const ticketIds = completedTickets.map((t) => t.id);

  for (const tid of ticketIds) {
    await updateTarget
      .update(schema.reworkTickets)
      .set({
        status: "verified",
        verifiedAt: now,
        verifiedByStaffUserId: input.verifiedByStaffUserId,
        verificationQcInspectionId: input.verificationQcInspectionId,
        updatedAt: now,
      })
      .where(eq(schema.reworkTickets.id, tid));
  }

  return { verifiedCount: ticketIds.length, ticketIds };
}

/**
 * Checks if a work order has any active / unresolved rework tickets.
 */
export async function getWorkOrderReworkSummary(dbOrTx: DbOrTx, workOrderId: number) {
  let tickets: any[] = [];
  if (typeof dbOrTx.select === "function") {
    tickets = await dbOrTx
      .select()
      .from(schema.reworkTickets)
      .where(eq(schema.reworkTickets.workOrderId, workOrderId));
  } else if (dbOrTx.query?.reworkTickets) {
    tickets = await dbOrTx.query.reworkTickets.findMany({
      where: eq(schema.reworkTickets.workOrderId, workOrderId),
    });
  }

  const assigned = tickets.filter((t) => t.status === "assigned").length;
  const inProgress = tickets.filter((t) => t.status === "in_progress").length;
  const completed = tickets.filter((t) => t.status === "completed").length;
  const verified = tickets.filter((t) => t.status === "verified").length;
  const cancelled = tickets.filter((t) => t.status === "cancelled").length;

  const unresolvedCount = assigned + inProgress + completed + cancelled;
  const isCleanForQcPass = assigned === 0 && inProgress === 0 && cancelled === 0;

  return {
    totalTickets: tickets.length,
    assigned,
    inProgress,
    completed,
    verified,
    cancelled,
    unresolvedCount,
    isCleanForQcPass,
    tickets,
  };
}
