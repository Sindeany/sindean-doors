/**
 * Factory settings: keys, allowed values, defaults and the Arabic text shown to the admin.
 * Shared by the server (decisions) and the settings page (labels). The server never
 * trusts the browser copy: every decision reads the row again.
 */

export const PRODUCTION_MATERIAL_GATES = ["block", "warn", "off"] as const;
export const TEAM_SEQUENCES = ["strict", "flexible", "free"] as const;
export const APPROVAL_ADVANCE_GATES = ["block", "warn"] as const;
export const RELEASE_BEFORE_FULL_PAYMENT = ["forbidden", "admin_with_reason"] as const;
export const SALES_PERSON_VISIBILITY = ["own", "all"] as const;

export type ProductionMaterialGate = (typeof PRODUCTION_MATERIAL_GATES)[number];
export type TeamSequence = (typeof TEAM_SEQUENCES)[number];
export type ApprovalAdvanceGate = (typeof APPROVAL_ADVANCE_GATES)[number];
export type ReleaseBeforeFullPayment = (typeof RELEASE_BEFORE_FULL_PAYMENT)[number];
export type SalesPersonVisibility = (typeof SALES_PERSON_VISIBILITY)[number];

export type FactorySettings = {
  productionMaterialGate: ProductionMaterialGate;
  teamSequence: TeamSequence;
  approvalAdvanceGate: ApprovalAdvanceGate;
  releaseBeforeFullPayment: ReleaseBeforeFullPayment;
  salesPersonVisibility: SalesPersonVisibility;
};

/** Same values the migration seeds. Used only when the row is missing. */
export const DEFAULT_FACTORY_SETTINGS: FactorySettings = {
  productionMaterialGate: "warn",
  teamSequence: "flexible",
  approvalAdvanceGate: "warn",
  releaseBeforeFullPayment: "admin_with_reason",
  salesPersonVisibility: "own",
};

/** The behaviour that existed before phase 2. Tests of the old rules run with these. */
export const STRICT_FACTORY_SETTINGS: FactorySettings = {
  productionMaterialGate: "block",
  teamSequence: "strict",
  approvalAdvanceGate: "block",
  releaseBeforeFullPayment: "forbidden",
  salesPersonVisibility: "all",
};

export type FactorySettingKey = keyof FactorySettings;

export type FactorySettingDefinition = {
  key: FactorySettingKey;
  titleAr: string;
  options: ReadonlyArray<{ value: string; labelAr: string; meaningAr: string }>;
};

export const FACTORY_SETTING_DEFINITIONS: readonly FactorySettingDefinition[] = [
  {
    key: "productionMaterialGate",
    titleAr: "بدء الإنتاج قبل صرف المواد",
    options: [
      { value: "block", labelAr: "منع", meaningAr: "لا يبدأ أي فريق ولا يُفحص الطلب ولا يُفرج عنه قبل أن يسلّم المخزون المواد." },
      { value: "warn", labelAr: "تنبيه", meaningAr: "تبدأ الفرق وتُتم، وتظهر شارة صفراء \"المواد لم تُصرف بعد\" ويُسجَّل ذلك في التدقيق." },
      { value: "off", labelAr: "بلا قيد", meaningAr: "لا علاقة بين صرف المواد والإنتاج، ولا تظهر شارة." },
    ],
  },
  {
    key: "teamSequence",
    titleAr: "تسلسل الفرق",
    options: [
      { value: "strict", labelAr: "صارم", meaningAr: "لا يبدأ الفريق قبل أن يُتم الفريق السابق عمله بالكامل." },
      { value: "flexible", labelAr: "مرن", meaningAr: "يبدأ الفريق بعد أن يبدأ السابق، ولا يُتم إلا بعد أن يُتم السابق." },
      { value: "free", labelAr: "حر", meaningAr: "كل فريق يبدأ متى شاء؛ يبقى التغليف لا يُتم إلا بعد اكتمال الخط الآلي والحلق والبرواز." },
    ],
  },
  {
    key: "approvalAdvanceGate",
    titleAr: "الدفعة المقدمة عند الاعتماد",
    options: [
      { value: "block", labelAr: "منع", meaningAr: "لا تعتمد الإدارة الطلب قبل تأكيد الدفعة المقدمة المطلوبة، والحجز ينتظر الدفعة." },
      { value: "warn", labelAr: "تنبيه", meaningAr: "يظهر للإدارة نقص الدفعة المقدمة، والاعتماد والحجز لا ينتظرانها." },
    ],
  },
  {
    key: "releaseBeforeFullPayment",
    titleAr: "الإفراج قبل السداد الكامل",
    options: [
      { value: "forbidden", labelAr: "ممنوع", meaningAr: "لا تخرج الأبواب إلا بعد تأكيد سداد كامل المبلغ." },
      { value: "admin_with_reason", labelAr: "للإدارة بسبب مكتوب", meaningAr: "الإدارة وحدها تفرج قبل السداد الكامل بسبب مكتوب يُحفظ في التدقيق، ويظهر المتبقي على الطلب." },
    ],
  },
  {
    key: "salesPersonVisibility",
    titleAr: "ما يراه المندوب",
    options: [
      { value: "own", labelAr: "طلباته فقط", meaningAr: "المندوب يرى الطلبات التي أنشأها فقط، ولا يفتح طلب غيره." },
      { value: "all", labelAr: "كل الطلبات", meaningAr: "المندوب يرى كل الطلبات التجارية." },
    ],
  },
];

const ALLOWED: Record<FactorySettingKey, readonly string[]> = {
  productionMaterialGate: PRODUCTION_MATERIAL_GATES,
  teamSequence: TEAM_SEQUENCES,
  approvalAdvanceGate: APPROVAL_ADVANCE_GATES,
  releaseBeforeFullPayment: RELEASE_BEFORE_FULL_PAYMENT,
  salesPersonVisibility: SALES_PERSON_VISIBILITY,
};

/** Coerces a stored row. An unknown stored value falls back to the declared default for that key. */
export function normalizeFactorySettings(row: Partial<Record<FactorySettingKey, unknown>> | null | undefined): FactorySettings {
  const result = { ...DEFAULT_FACTORY_SETTINGS } as Record<FactorySettingKey, string>;
  if (!row) return result as FactorySettings;
  for (const key of Object.keys(ALLOWED) as FactorySettingKey[]) {
    const value = row[key];
    if (typeof value === "string" && ALLOWED[key].includes(value)) result[key] = value;
  }
  return result as FactorySettings;
}

export function factorySettingValueLabelAr(key: FactorySettingKey, value: string): string {
  const def = FACTORY_SETTING_DEFINITIONS.find((item) => item.key === key);
  return def?.options.find((option) => option.value === value)?.labelAr ?? "غير معروفة";
}

export function factorySettingTitleAr(key: string): string {
  return FACTORY_SETTING_DEFINITIONS.find((item) => item.key === key)?.titleAr ?? key;
}
