/**
 * Helper definitions and access guards for the Shop Floor (أرضية المصنع).
 * Reflects the 5 official teams from customer requirements (DOMAIN_LEARNINGS.md).
 */

export const SHOP_FLOOR_PATH = "/admin/production/floor";

export const FACTORY_TEAMS = [
  {
    id: "laminating",
    nameAr: "التلبيس",
    nameEn: "Laminating",
    role: "laminating",
    stageOrder: 1,
    description: "كبس وتلبيس الفيلم والألوان على ألواح الأبواب الخام",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
    headerColor: "from-blue-600 to-blue-700",
  },
  {
    id: "cutting",
    nameAr: "القص",
    nameEn: "Cutting",
    role: "cutting",
    stageOrder: 2,
    description: "قص الدرف حسب مقاسات فتحات العميل وطباعة ملصق القص المؤقت",
    badgeColor: "bg-amber-50 text-amber-700 border-amber-200",
    headerColor: "from-amber-600 to-amber-700",
  },
  {
    id: "auto_line",
    nameAr: "الخط الآلي",
    nameEn: "Auto Line / CNC",
    role: "auto_line",
    stageOrder: 3,
    description: "تخريم مقاعد الأقفال وتركيب أشرطة الحواف (ABS)",
    badgeColor: "bg-emerald-50 text-emerald-700 border-emerald-200",
    headerColor: "from-emerald-600 to-emerald-700",
  },
  {
    id: "frame_architrave",
    nameAr: "الحلق والبرواز",
    nameEn: "Frame & Architrave",
    role: "frame_architrave",
    stageOrder: 4,
    description: "تصنيع وتجهيز الحلق والبرواز (مسار متوازي مستقل)",
    badgeColor: "bg-indigo-50 text-indigo-700 border-indigo-200",
    headerColor: "from-indigo-600 to-indigo-700",
  },
  {
    id: "packing",
    nameAr: "التغليف",
    nameEn: "Packing & QC",
    role: "packing",
    stageOrder: 5,
    description: "الفحص الشامل لمدير الإنتاج والتغليف النهائي وطباعة ملصق التسليم",
    badgeColor: "bg-purple-50 text-purple-700 border-purple-200",
    headerColor: "from-purple-600 to-purple-700",
  },
] as const;

export type FactoryTeamId = (typeof FACTORY_TEAMS)[number]["id"];

export const PRODUCTION_STAFF_ROLES = [
  "admin",
  "production_manager",
  "laminating",
  "cutting",
  "auto_line",
  "frame_architrave",
  "packing",
] as const;

export type ShopFloorAccess = "loading" | "needs_staff_identity" | "forbidden" | "allowed";

export function canAccessShopFloor(roles: readonly string[] | null | undefined): boolean {
  if (!roles) return false;
  return roles.some((role) =>
    (PRODUCTION_STAFF_ROLES as readonly string[]).includes(role)
  );
}

export function shopFloorAccess(
  me: { roles: readonly string[] } | null | undefined,
  meStatus: "pending" | "success" | "error"
): ShopFloorAccess {
  if (meStatus === "pending") return "loading";
  if (meStatus !== "success" || !me) return "needs_staff_identity";
  if (!canAccessShopFloor(me.roles)) return "forbidden";
  return "allowed";
}

/**
 * Checks if the user is authorized to perform action on a specific department/team task.
 */
export function canActOnTeam(roles: readonly string[] | null | undefined, targetDeptId: string): boolean {
  if (!roles) return false;
  if (roles.includes("admin") || roles.includes("production_manager")) return true;
  if (roles.includes(targetDeptId)) return true;
  // Legacy mappings
  if (
    targetDeptId === "door_line" &&
    (roles.includes("laminating") || roles.includes("cutting") || roles.includes("auto_line"))
  ) {
    return true;
  }
  if (targetDeptId === "frame_line" && roles.includes("frame_architrave")) {
    return true;
  }
  if (targetDeptId === "accessories" && (roles.includes("auto_line") || roles.includes("frame_architrave"))) {
    return true;
  }
  if (targetDeptId === "qc" && (roles.includes("packing") || roles.includes("production_manager"))) {
    return true;
  }
  return false;
}

/**
 * Maps legacy or modern department IDs to the official Factory Team ID.
 */
export function mapDeptToTeam(deptId: string): FactoryTeamId {
  switch (deptId) {
    case "laminating":
      return "laminating";
    case "cutting":
      return "cutting";
    case "auto_line":
      return "auto_line";
    case "frame_architrave":
    case "frame_line":
      return "frame_architrave";
    case "packing":
    case "qc":
      return "packing";
    case "door_line":
      return "laminating";
    case "accessories":
      return "auto_line";
    default:
      return "laminating";
  }
}

/**
 * Evaluates advisory manufacturing readiness based on preceding stages:
 * - Laminating: independent start for door leaf.
 * - Cutting: waits for laminating.
 * - Auto Line: waits for cutting.
 * - Frame & Architrave: independent parallel path.
 * - Packing: waits for auto_line + frame_architrave.
 */
export function computeDependencyReadiness(
  teamOrDeptId: FactoryTeamId | string,
  allDeptTasks: Array<{ deptId: string; status: string }>
): { ready: boolean; reasonAr: string; variant: "ready" | "in_progress" | "waiting" | "independent" } {
  const teamId = mapDeptToTeam(teamOrDeptId);
  const statusOf = (id: string) => allDeptTasks.find((t) => t.deptId === id || mapDeptToTeam(t.deptId) === id)?.status;

  if (teamId === "laminating") {
    return { ready: true, reasonAr: "المرحلة الأولى للدرف — جاهز للبدء", variant: "ready" };
  }

  if (teamId === "frame_architrave") {
    return { ready: true, reasonAr: "مسار مستقل للحلق والبرواز — جاهز للبدء بالتوازي", variant: "independent" };
  }

  if (teamId === "cutting") {
    const lamStatus = statusOf("laminating");
    if (lamStatus === "completed") {
      return { ready: true, reasonAr: "اكتملت مرحلة التلبيس — جاهز للقص الفوري", variant: "ready" };
    }
    if (lamStatus === "in_progress") {
      return { ready: false, reasonAr: "قيد التلبيس حالياً بانتظار استلام الألواح", variant: "in_progress" };
    }
    return { ready: false, reasonAr: "بانتظار بدء واكتمال مرحلة التلبيس", variant: "waiting" };
  }

  if (teamId === "auto_line") {
    const cutStatus = statusOf("cutting");
    if (cutStatus === "completed") {
      return { ready: true, reasonAr: "اكتمل القص — جاهز للسي إن سي والتخريم والشريط", variant: "ready" };
    }
    if (cutStatus === "in_progress") {
      return { ready: false, reasonAr: "قيد القص حالياً في الورشة", variant: "in_progress" };
    }
    return { ready: false, reasonAr: "بانتظار اكتمال مرحلة القص", variant: "waiting" };
  }

  if (teamId === "packing") {
    const autoStatus = statusOf("auto_line");
    const frameStatus = statusOf("frame_architrave");
    const autoDone = autoStatus === "completed";
    const frameDone = frameStatus === "completed";

    if (autoDone && frameDone) {
      return { ready: true, reasonAr: "اكتمل مسارا الأبواب والحلق — جاهز للفحص النهائي والتغليف", variant: "ready" };
    }
    if (!autoDone && !frameDone) {
      return { ready: false, reasonAr: "بانتظار اكتمال مساري الأبواب والخط الآلي والإطارات", variant: "waiting" };
    }
    if (!autoDone) {
      return { ready: false, reasonAr: "بانتظار انتهاء الأبواب من الخط الآلي", variant: "waiting" };
    }
    return { ready: false, reasonAr: "بانتظار انتهاء خط الحلق والبرواز", variant: "waiting" };
  }

  return { ready: true, reasonAr: "جاهز", variant: "ready" };
}

/**
 * Readiness of one task under the server's team-sequence setting. The server sends, for each
 * task, why it cannot start (startBlockedReason) or complete (completeBlockedReason) right now;
 * null means the sequence allows it. The final decision is still made by the server under lock.
 */
export function taskSequenceReadiness(
  task: {
    teamId: string;
    status: string;
    startBlockedReason?: string | null;
    completeBlockedReason?: string | null;
  },
  allDeptTasks: Array<{ deptId: string; status: string }>
): { ready: boolean; reasonAr: string; variant: "ready" | "in_progress" | "waiting" | "independent" } {
  const display = computeDependencyReadiness(task.teamId, allDeptTasks);
  if (task.status === "completed") return display;
  if (task.status === "in_progress") {
    if (task.completeBlockedReason) {
      return { ready: false, reasonAr: task.completeBlockedReason, variant: "waiting" };
    }
    return { ready: true, reasonAr: "قيد التنفيذ — يمكن الإتمام", variant: "in_progress" };
  }
  if (task.startBlockedReason) {
    return { ready: false, reasonAr: task.startBlockedReason, variant: "waiting" };
  }
  if (display.ready) return display;
  return { ready: true, reasonAr: "جاهز للبدء حسب تسلسل الفرق المعتمد", variant: "ready" };
}

export const AWAITING_MATERIAL_RELEASE_LABEL = "بانتظار صرف المواد من المستودع";

/** The production gate's materials message, already present on the floor queue. */
export function awaitingMaterialRelease(reason: string | null | undefined): boolean {
  return typeof reason === "string" && reason.includes("لم يتم صرف المواد");
}

/**
 * Replaces a misleading "ready to start" badge when materials have not been issued.
 * A stage that is already waiting on a previous step keeps that explanation.
 */
export function shopFloorReadinessDisplay(input: {
  reasonAr: string;
  variant: "ready" | "in_progress" | "waiting" | "independent";
  executionBlockedReason: string | null | undefined;
}): { text: string; tone: "ready" | "in_progress" | "waiting" } {
  if (
    awaitingMaterialRelease(input.executionBlockedReason) &&
    (input.variant === "ready" || input.variant === "independent")
  ) {
    return { text: AWAITING_MATERIAL_RELEASE_LABEL, tone: "waiting" };
  }
  if (input.variant === "in_progress") return { text: input.reasonAr, tone: "in_progress" };
  if (input.variant === "waiting") return { text: input.reasonAr, tone: "waiting" };
  return { text: input.reasonAr, tone: "ready" };
}

/** Visible reason for a disabled start or complete control. Null when the control can be used. */
export function shopFloorDisabledReason(input: {
  canAct: boolean;
  dependencyReady: boolean;
  dependencyReasonAr: string;
  executionBlocked: boolean;
  executionBlockedReason: string | null | undefined;
}): string | null {
  if (input.executionBlocked) {
    if (awaitingMaterialRelease(input.executionBlockedReason)) {
      return "لا يمكن تنفيذ المهمة قبل صرف المواد من المستودع";
    }
    if (input.executionBlockedReason) return input.executionBlockedReason;
  }
  if (!input.dependencyReady) return input.dependencyReasonAr;
  if (!input.canAct) return "ليست لديك صلاحية بدء مهام هذا الفريق";
  return null;
}

export type AutoDistributeDoorItem = {
  quantity: number;
  doorColor: string;
  frameColor: string;
  edgeType?: string;
  lockType?: string;
  hingeType?: string;
  frameType?: string;
  specialReqs?: string;
};

export type AutoDistributeTask = {
  deptId: string;
  quantity: number;
  unit: string;
  specs: string;
  assignedTo: string;
  startDate: string;
  dueDate: string;
  status: "draft" | "issued" | "in_progress" | "completed" | "on_hold" | "cancelled";
  completedQty?: number;
  notes?: string;
};

/**
 * Automatically creates department tasks for the 5 approved teams based on true operational flow.
 */
export function autoDistribute(
  doors: AutoDistributeDoorItem[],
  startDate: string,
  dueDate: string
): AutoDistributeTask[] {
  const totalDoors = doors.reduce((s, d) => s + d.quantity, 0);
  if (totalDoors === 0) return [];

  const hasSpecial = doors.some(
    (d) => d.specialReqs && d.specialReqs.trim() !== ""
  );
  const hasFilm = doors.some((d) => d.edgeType === "film");
  const uniqueColors = new Set(doors.map((d) => d.doorColor)).size;

  const start = new Date(startDate || new Date().toISOString().split("T")[0]);
  const end = new Date(
    dueDate || new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0]
  );
  const totalMs = end.getTime() - start.getTime();

  function addDays(base: Date, days: number): string {
    const d = new Date(base.getTime() + days * 86400000);
    return d.toISOString().split("T")[0];
  }

  // توزيع الوقت بناءً على تسلسل العمليات الحقيقي للفرق الخمسة المعتمدة (DOMAIN_LEARNINGS.md):
  // 1. التلبيس (Laminating): البداية المستقلة للدرفة (25% من الوقت)
  // 2. القص (Cutting): قص فتحات العميل وإصدار ملصق القص (25% من الوقت)
  // 3. الخط الآلي (Auto Line): مقاعد الكوالين وشريط ABS (25% من الوقت)
  // 4. الحلق والبرواز (Frame & Architrave): مسار متوازٍ ومستقل تماماً (60% من الوقت)
  // 5. التغليف (Packing): فحص مدير الإنتاج وملصق التسليم (25% من الوقت)
  const totalDays = Math.max(4, Math.ceil(totalMs / 86400000));
  const lamDays = Math.max(1, Math.round(totalDays * 0.25));
  const cutDays = Math.max(1, Math.round(totalDays * 0.25));
  const autoDays = Math.max(1, Math.round(totalDays * 0.25));
  const frameDays = Math.max(1, Math.round(totalDays * 0.6));

  const lamStart = addDays(start, 0);
  const lamEnd = addDays(start, lamDays);

  const cutStart = lamEnd;
  const cutEnd = addDays(start, lamDays + cutDays);

  const autoStart = cutEnd;
  const autoEnd = addDays(start, lamDays + cutDays + autoDays);

  const frameStart = addDays(start, 0);
  const frameEnd = addDays(start, frameDays);

  const packStart = addDays(
    start,
    Math.min(totalDays - 1, Math.max(lamDays + cutDays + autoDays, frameDays))
  );
  const packEnd = end.toISOString().split("T")[0];

  const totalFrames = totalDoors;

  const colorsList = Array.from(new Set(doors.map((d) => d.doorColor))).join("، ");
  const frameColorsList = Array.from(new Set(doors.map((d) => d.frameColor))).join("، ");
  const edgeTypes = Array.from(new Set(doors.map((d) => d.edgeType))).join(" + ");
  const lockTypes = Array.from(new Set(doors.map((d) => d.lockType))).join("، ");
  const hingeTypes = Array.from(new Set(doors.map((d) => d.hingeType))).join("، ");

  const tasks: AutoDistributeTask[] = [
    {
      deptId: "laminating",
      quantity: totalDoors,
      unit: "باب",
      specs: `ألوان: ${colorsList} · كبس وتلبيس الفيلم على الألواح الخام${hasFilm ? " (فيلم)" : ""}${hasSpecial ? " · متطلبات خاصة" : ""} · ${uniqueColors} لون مختلف`,
      assignedTo: "التلبيس",
      startDate: lamStart,
      dueDate: lamEnd,
      status: "draft",
      completedQty: 0,
      notes: hasSpecial
        ? "⚠️ بعض الأبواب تحتوي على متطلبات خاصة — راجع جدول الأبواب"
        : undefined,
    },
    {
      deptId: "cutting",
      quantity: totalDoors,
      unit: "باب",
      specs: "قص الدرف حسب مقاسات فتحات العميل · طباعة ملصق القص المؤقت (R23)",
      assignedTo: "القص",
      startDate: cutStart,
      dueDate: cutEnd,
      status: "draft",
      completedQty: 0,
    },
    {
      deptId: "auto_line",
      quantity: totalDoors,
      unit: "باب",
      specs: `تخريم مقاعد الكوالين والمفصلات · تركيب أشرطة الحواف ABS · كوالين: ${lockTypes} · مفصلات: ${hingeTypes}`,
      assignedTo: "الخط الآلي",
      startDate: autoStart,
      dueDate: autoEnd,
      status: "draft",
      completedQty: 0,
    },
    {
      deptId: "frame_architrave",
      quantity: totalFrames,
      unit: "طقم",
      specs: `ألوان الإطارات: ${frameColorsList} · أنواع الإطارات: ${Array.from(new Set(doors.map((d) => d.frameType))).join("، ")} · مسار مستقل متوازٍ`,
      assignedTo: "الحلق والبرواز",
      startDate: frameStart,
      dueDate: frameEnd,
      status: "draft",
      completedQty: 0,
    },
    {
      deptId: "packing",
      quantity: totalDoors,
      unit: "طقم",
      specs: "تجميع الدرف والحلق والبرواز · فحص مدير الإنتاج النهائي · طباعة ملصق التسليم النهائي",
      assignedTo: "التغليف",
      startDate: packStart,
      dueDate: packEnd,
      status: "draft",
      completedQty: 0,
    },
  ];

  return tasks;
}

export const TASK_COMPLETION_NOTE_MAX = 2000;

/** Payload for workOrders.completeTask. A blank note is omitted so it is not stored. */
export function completeTaskInput(input: {
  workOrderId: number;
  deptId: string;
  notes: string;
}): { workOrderId: number; deptId: string; notes?: string } {
  const notes = input.notes.trim().slice(0, TASK_COMPLETION_NOTE_MAX);
  if (!notes) return { workOrderId: input.workOrderId, deptId: input.deptId };
  return { workOrderId: input.workOrderId, deptId: input.deptId, notes };
}

/** Arabic clock time for a stored completion instant. Missing or invalid values stay hidden. */
export function formatTaskCompletedAt(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("ar-SA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
