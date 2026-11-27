import {
  mysqlTable,
  varchar,
  text,
  longtext,
  int,
  bigint,
  mysqlEnum,
  json,
  float,
  boolean,
  tinyint,
  timestamp,
  index,
  unique,
  foreignKey,
  check,
} from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";

// ── Door Orders ──────────────────────────────────────────────────────────────
export const doorOrders = mysqlTable("door_orders", {
  id: int("id").autoincrement().primaryKey(),
  customerName: varchar("customer_name", { length: 255 }).notNull(),
  customerPhone: varchar("customer_phone", { length: 50 }).notNull(),
  customerEmail: varchar("customer_email", { length: 255 }),
  productId: varchar("product_id", { length: 100 }).notNull(),
  productName: varchar("product_name", { length: 255 }).notNull(),
  selections: json("selections").notNull(),
  subSelections: json("sub_selections").notNull(),
  dimensions: json("dimensions"),
  basePrice: int("base_price").notNull().default(0),
  totalPrice: int("total_price").notNull().default(0),
  status: mysqlEnum("status", [
    "new",
    "reviewing",
    "confirmed",
    "in_production",
    "ready",
    "delivered",
    "cancelled",
  ])
    .notNull()
    .default("new"),
  // ── حقول سير العمل التفصيلية (15 مرحلة) ──
  workflowStage: varchar("workflow_stage", { length: 50 }).default("po_review"),
  workflowStagesData: json("workflow_stages_data"), // Record<WorkflowStage, {status, completedAt?, notes?, assignee?}>
  priority: mysqlEnum("priority", ["normal", "urgent", "vip"]).default(
    "normal"
  ),
  expectedDelivery: bigint("expected_delivery", { mode: "number" }),
  totalDoors: int("total_doors").default(1),
  paymentStatus: mysqlEnum("payment_status_order", [
    "unpaid",
    "partial",
    "paid",
  ])
    .notNull()
    .default("unpaid"),
  notes: text("notes"),
  /**
   * Future server-generated public order number. NULL on every existing row.
   * Unique only when set; MySQL allows many NULLs.
   */
  canonicalNumber: varchar("canonical_number", { length: 32 }).unique(),
  /**
   * New commercial machine. NULL means the row is not on that machine.
   * Legacy `status` is not mapped into this column.
   */
  commercialStatus: mysqlEnum("commercial_status", [
    "draft",
    "coordinator_review",
    "admin_review",
    "approved",
    "rejected",
    "cancelled",
  ]),
  /** Dormant material-flow state. Existing rows default to not_started. */
  materialState: mysqlEnum("material_state", [
    "not_started",
    "pending_materials",
    "partially_reserved",
    "fully_reserved",
    "released",
  ])
    .notNull()
    .default("not_started"),
  /**
   * Accepted commercial total in minor units (SAR halalas). Set once by a
   * sales coordinator. Null until that command. Not derived from total_price.
   * mode bigint keeps every stored halala exact in JavaScript.
   */
  acceptedTotalMinor: bigint("accepted_total_minor", { mode: "bigint" }),
  /** Approval-time priority clock. Same epoch millis as created_at. */
  priorityAt: bigint("priority_at", { mode: "number" }),
  /**
   * Advance policy frozen when Reservation first commits material.
   * Null until then. Immutable afterwards. Deleting that policy is restricted.
   */
  reservationAdvancePolicyId: int("reservation_advance_policy_id").references(
    () => advancePolicies.id,
    { onDelete: "restrict" }
  ),
  /**
   * Published BOM rule set chosen at commercial approval.
   * Null on drafts and on approvals made before this binding existed.
   * Snapshot generation uses this row and does not follow a later publication.
   */
  approvedBomRuleSetId: int("approved_bom_rule_set_id").references(() => bomRuleSets.id, {
    onDelete: "restrict",
  }),
  /**
   * Contract total in halalas typed with the order and editable until approval (phase 2).
   * Copied into accepted_total_minor at approval, where the existing trigger freezes it.
   * NULL on every order created before phase 2.
   */
  contractTotalMinor: bigint("contract_total_minor", { mode: "bigint" }),
  /**
   * Phase 2: the admin's written reason when the order was last sent back to draft by a rejection.
   * Kept after resubmission so the coordinator still sees why; the audit keeps every rejection.
   */
  rejectionReason: text("rejection_reason"),
  rejectedAt: bigint("rejected_at", { mode: "number" }),
  rejectedByStaffUserId: int("rejected_by_staff_user_id").references(() => staffUsers.id, {
    onDelete: "restrict",
  }),
  /** Phase 2: written reason for the terminal cancellation. */
  cancelReason: text("cancel_reason"),
  /**
   * Phase 2: the staff user whose session created the order. NULL on orders created before phase 2;
   * with salesPersonVisibility = own a sales person never sees those.
   */
  createdByStaffUserId: int("created_by_staff_user_id").references(() => staffUsers.id, {
    onDelete: "restrict",
  }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, (table) => ({
  approvedBomRuleSetIdx: index("door_orders_approved_bom_rule_set_idx").on(
    table.approvedBomRuleSetId
  ),
  createdByIdx: index("door_orders_created_by_staff_user_idx").on(table.createdByStaffUserId),
}));

export type DoorOrder = typeof doorOrders.$inferSelect;
export type NewDoorOrder = typeof doorOrders.$inferInsert;

// ── Suppliers ────────────────────────────────────────────────────────────────
// الموردون المسجلون في المنصة
export const suppliers = mysqlTable("suppliers", {
  id: int("id").primaryKey().autoincrement(),
  // بيانات الشركة
  companyName: varchar("company_name", { length: 255 }).notNull(),
  contactName: varchar("contact_name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  phone: varchar("phone", { length: 50 }).notNull(),
  city: varchar("city", { length: 100 }),
  address: text("address"),
  website: varchar("website", { length: 255 }),
  // تصنيف المورد
  categories: json("categories"), // ["wood", "hardware", "glass", ...]
  // بيانات الحساب
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  status: mysqlEnum("status", ["pending", "active", "suspended"])
    .notNull()
    .default("pending"),
  // تقييم المورد (يُحسب تلقائياً)
  rating: float("rating").default(0),
  totalQuotes: int("total_quotes").default(0),
  wonQuotes: int("won_quotes").default(0),
  // ملاحظات الإدارة
  adminNotes: text("admin_notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type Supplier = typeof suppliers.$inferSelect;
export type NewSupplier = typeof suppliers.$inferInsert;

// ── RFQ (Request for Quotation) ──────────────────────────────────────────────
// طلبات عروض الأسعار التي تنشئها الإدارة
export const rfqs = mysqlTable("rfqs", {
  id: int("id").primaryKey().autoincrement(),
  rfqNumber: varchar("rfq_number", { length: 50 }).notNull().unique(), // RFQ-2024-001
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  // المواد/الخدمات المطلوبة (JSON array)
  items: json("items").notNull(), // [{ name, description, qty, unit, specs }]
  // شروط العرض
  currency: varchar("currency", { length: 10 }).default("SAR"),
  deliveryLocation: varchar("delivery_location", { length: 255 }),
  deliveryDays: int("delivery_days"), // المدة المطلوبة بالأيام
  paymentTerms: varchar("payment_terms", { length: 255 }), // "30 days net"
  warrantyMonths: int("warranty_months"),
  // مواعيد
  submissionDeadline: bigint("submission_deadline", {
    mode: "number",
  }).notNull(),
  // حالة الطلب
  status: mysqlEnum("status", [
    "draft", // مسودة
    "published", // منشور - تم إرسال الدعوات
    "closed", // مغلق - انتهى موعد التقديم
    "evaluated", // تم التقييم
    "awarded", // تم الترسية
    "cancelled", // ملغي
  ])
    .notNull()
    .default("draft"),
  // نتيجة الترسية
  awardedSupplierId: int("awarded_supplier_id"),
  awardedAt: bigint("awarded_at", { mode: "number" }),
  awardNotes: text("award_notes"),
  // تقييم الذكاء الاصطناعي (JSON)
  aiEvaluation: json("ai_evaluation"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type Rfq = typeof rfqs.$inferSelect;
export type NewRfq = typeof rfqs.$inferInsert;

// ── RFQ Invitations ──────────────────────────────────────────────────────────
// الدعوات المرسلة للموردين للمشاركة في طلب عرض الأسعار
export const rfqInvitations = mysqlTable("rfq_invitations", {
  id: int("id").primaryKey().autoincrement(),
  rfqId: int("rfq_id").notNull(),
  supplierId: int("supplier_id").notNull(),
  status: mysqlEnum("status", [
    "sent", // تم الإرسال
    "viewed", // شاهد المورد الدعوة
    "accepted", // قبل المشاركة
    "declined", // رفض المشاركة
    "submitted", // قدّم عرضاً
  ])
    .notNull()
    .default("sent"),
  sentAt: bigint("sent_at", { mode: "number" }).notNull(),
  viewedAt: bigint("viewed_at", { mode: "number" }),
  respondedAt: bigint("responded_at", { mode: "number" }),
  declineReason: text("decline_reason"),
});

export type RfqInvitation = typeof rfqInvitations.$inferSelect;

// ── Supplier Quotes ──────────────────────────────────────────────────────────
// عروض الأسعار المقدمة من الموردين
export const supplierQuotes = mysqlTable("supplier_quotes", {
  id: int("id").primaryKey().autoincrement(),
  rfqId: int("rfq_id").notNull(),
  supplierId: int("supplier_id").notNull(),
  invitationId: int("invitation_id"),
  // بيانات العرض
  quoteNumber: varchar("quote_number", { length: 50 }),
  totalPrice: float("total_price").notNull(),
  currency: varchar("currency", { length: 10 }).default("SAR"),
  // بنود العرض (JSON - مطابقة لـ rfq.items مع الأسعار)
  lineItems: json("line_items").notNull(), // [{ itemIndex, unitPrice, totalPrice, notes }]
  // شروط العرض
  deliveryDays: int("delivery_days"),
  paymentTerms: varchar("payment_terms", { length: 255 }),
  warrantyMonths: int("warranty_months"),
  validUntil: bigint("valid_until", { mode: "number" }),
  // ملفات مرفقة (JSON array of URLs)
  attachments: json("attachments"),
  // ملاحظات إضافية
  notes: text("notes"),
  technicalNotes: text("technical_notes"),
  // حالة العرض
  status: mysqlEnum("status", [
    "submitted", // مقدم
    "under_review", // قيد المراجعة
    "shortlisted", // في القائمة المختصرة
    "awarded", // فاز بالترسية
    "rejected", // مرفوض
  ])
    .notNull()
    .default("submitted"),
  // تقييم الذكاء الاصطناعي
  aiScore: float("ai_score"), // 0-100
  aiScoreBreakdown: json("ai_score_breakdown"), // { price, delivery, payment, warranty, risk, history }
  aiRecommendation: text("ai_recommendation"),
  // تقييم يدوي من الإدارة
  adminScore: float("admin_score"),
  adminNotes: text("admin_notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type SupplierQuote = typeof supplierQuotes.$inferSelect;
export type NewSupplierQuote = typeof supplierQuotes.$inferInsert;

// ── Purchase Orders ──────────────────────────────────────────────────────────
// أوامر الشراء الصادرة بعد الترسية
export const purchaseOrders = mysqlTable("purchase_orders", {
  id: int("id").primaryKey().autoincrement(),
  poNumber: varchar("po_number", { length: 50 }).notNull().unique(), // PO-2024-001
  rfqId: int("rfq_id"),
  supplierId: int("supplier_id").notNull(),
  quoteId: int("quote_id"),
  title: varchar("title", { length: 255 }).notNull(),
  items: json("items").notNull(),
  totalPrice: float("total_price").notNull(),
  currency: varchar("currency", { length: 10 }).default("SAR"),
  deliveryDays: int("delivery_days"),
  paymentTerms: varchar("payment_terms", { length: 255 }),
  deliveryLocation: varchar("delivery_location", { length: 255 }),
  status: mysqlEnum("status", [
    "issued", // صادر
    "confirmed", // مؤكد من المورد
    "in_progress", // جاري التنفيذ
    "delivered", // تم التسليم
    "invoiced", // صدرت فاتورة
    "paid", // تم الدفع
    "cancelled", // ملغي
  ])
    .notNull()
    .default("issued"),
  notes: text("notes"),
  issuedAt: bigint("issued_at", { mode: "number" }).notNull(),
  confirmedAt: bigint("confirmed_at", { mode: "number" }),
  deliveredAt: bigint("delivered_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type PurchaseOrder = typeof purchaseOrders.$inferSelect;

// ── Supplier Sessions ────────────────────────────────────────────────────────
// جلسات تسجيل دخول الموردين (JWT بسيط)
export const supplierSessions = mysqlTable("supplier_sessions", {
  id: int("id").primaryKey().autoincrement(),
  supplierId: int("supplier_id").notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

// ── RFQ Comments ─────────────────────────────────────────────────────────────
// تعليقات ورسائل التواصل داخل طلبات التسعير
export const rfqComments = mysqlTable("rfq_comments", {
  id: int("id").primaryKey().autoincrement(),
  rfqId: int("rfq_id").notNull(),
  authorType: mysqlEnum("author_type", ["admin", "supplier"]).notNull(),
  authorId: int("author_id").notNull(), // supplier_id أو 0 للإدارة
  authorName: varchar("author_name", { length: 100 }).notNull(),
  content: text("content").notNull(),
  isInternal: tinyint("is_internal").notNull().default(0), // 1 = داخلي للإدارة فقط
  parentId: int("parent_id"), // للردود المتداخلة
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type RfqComment = typeof rfqComments.$inferSelect;
export type NewRfqComment = typeof rfqComments.$inferInsert;

// ── Product Options (synced from Admin UI) ───────────────────────────────────
export const productOptions = mysqlTable("product_options", {
  id: int("id").autoincrement().primaryKey(),
  sectionsJson: text("sections_json").notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  updatedBy: varchar("updated_by", { length: 100 }).default("admin"),
});

export type ProductOptions = typeof productOptions.$inferSelect;

// ── Distributor Orders ────────────────────────────────────────────────────────
export const distributorOrders = mysqlTable("distributor_orders", {
  id: int("id").autoincrement().primaryKey(),
  orderNumber: varchar("order_number", { length: 50 }).notNull(),
  distributorId: varchar("distributor_id", { length: 100 }).notNull(),
  distributorName: varchar("distributor_name", { length: 200 }).notNull(),
  distributorCompany: varchar("distributor_company", { length: 200 }),
  orderType: mysqlEnum("order_type", [
    "purchase_order",
    "rfq",
    "sample_request",
  ])
    .notNull()
    .default("purchase_order"),
  items: text("items").notNull(), // JSON array of configured items
  totalAmount: float("total_amount").default(0),
  status: mysqlEnum("status", [
    "draft",
    "pending",
    "confirmed",
    "manufacturing",
    "shipped",
    "delivered",
    "cancelled",
  ])
    .notNull()
    .default("pending"),
  paymentStatus: mysqlEnum("payment_status", ["unpaid", "partial", "paid"])
    .notNull()
    .default("unpaid"),
  notes: text("notes"),
  source: mysqlEnum("source", ["manual", "excel_upload", "api"])
    .notNull()
    .default("manual"),
  excelFileName: varchar("excel_file_name", { length: 255 }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type DistributorOrder = typeof distributorOrders.$inferSelect;
export type NewDistributorOrder = typeof distributorOrders.$inferInsert;

// ── Distributor Payments ──────────────────────────────────
export const distributorPaymentMethodEnum = mysqlEnum("method", [
  "cash",
  "bank_transfer",
  "cheque",
  "card",
  "other",
]);

export const distributorPaymentStatusEnum = mysqlEnum("status", [
  "confirmed",
  "pending",
  "cancelled",
]);

export const distributorPayments = mysqlTable("distributor_payments", {
  id: int("id").primaryKey().autoincrement(),
  distributorId: int("distributor_id").notNull(),
  orderNumber: varchar("order_number", { length: 50 }),
  amount: float("amount").notNull(),
  method: mysqlEnum("method", [
    "cash",
    "bank_transfer",
    "cheque",
    "card",
    "other",
  ]).notNull().default("bank_transfer"),
  reference: varchar("reference", { length: 191 }),
  note: text("note"),
  paymentDate: timestamp("payment_date").notNull().defaultNow(),
  status: mysqlEnum("status", [
    "confirmed",
    "pending",
    "cancelled",
  ]).notNull().default("confirmed"),
  journalEntryId: int("journal_entry_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type DistributorPayment = typeof distributorPayments.$inferSelect;
export type NewDistributorPayment = typeof distributorPayments.$inferInsert;

// ── ZATCA Tax Invoices ────────────────────────────────────────────────────────
// الفواتير الضريبية الإلكترونية المتوافقة مع متطلبات هيئة الزكاة والضريبة والجمارك

export const taxInvoices = mysqlTable("tax_invoices", {
  id: int("id").autoincrement().primaryKey(),

  // معرّفات الفاتورة
  uuid: varchar("uuid", { length: 36 }).notNull().unique(), // UUID v4
  invoiceNumber: varchar("invoice_number", { length: 50 }).notNull().unique(), // INV-2024-000001
  invoiceType: mysqlEnum("invoice_type", ["standard", "simplified"])
    .notNull()
    .default("simplified"),
  // BT-3: 388 = Tax Invoice (all types), 381 = Credit Note, 383 = Debit Note
  invoiceTypeCode: varchar("invoice_type_code", { length: 10 })
    .notNull()
    .default("388"),
  // KSA-2: 010000 = Standard (B2B), 020000 = Simplified (B2C)
  invoiceSubTypeCode: varchar("invoice_sub_type_code", { length: 10 })
    .notNull()
    .default("020000"),
  // ZATCA Phase 2: hash of the previous invoice (chain integrity)
  previousInvoiceHash: varchar("previous_invoice_hash", { length: 64 }),
  previousInvoiceNumber: varchar("previous_invoice_number", { length: 50 }),

  // تاريخ ووقت الإصدار (UTC)
  issueDate: varchar("issue_date", { length: 10 }).notNull(), // YYYY-MM-DD
  issueTime: varchar("issue_time", { length: 8 }).notNull(), // HH:MM:SS

  // بيانات البائع (سنديان)
  sellerName: varchar("seller_name", { length: 255 }).notNull(),
  sellerVatNumber: varchar("seller_vat_number", { length: 15 }).notNull(),
  sellerCrNumber: varchar("seller_cr_number", { length: 20 }),
  sellerAddress: text("seller_address"),
  sellerCity: varchar("seller_city", { length: 100 }),
  sellerPostalCode: varchar("seller_postal_code", { length: 10 }),

  // بيانات المشتري
  buyerName: varchar("buyer_name", { length: 255 }).notNull(),
  buyerVatNumber: varchar("buyer_vat_number", { length: 15 }), // إلزامي للفاتورة القياسية
  buyerCrNumber: varchar("buyer_cr_number", { length: 20 }),
  buyerAddress: text("buyer_address"),
  buyerPhone: varchar("buyer_phone", { length: 50 }),
  buyerEmail: varchar("buyer_email", { length: 255 }),

  // بنود الفاتورة (JSON)
  lineItems: json("line_items").notNull(), // [{ description, qty, unitPrice, vatRate, vatAmount, lineTotal }]

  // الإجماليات (بالهللة - أعداد صحيحة لتفادي أخطاء الفاصلة العشرية)
  subtotalHalala: int("subtotal_halala").notNull().default(0), // المبلغ بدون ضريبة
  vatAmountHalala: int("vat_amount_halala").notNull().default(0), // مبلغ الضريبة
  totalHalala: int("total_halala").notNull().default(0), // الإجمالي الكلي
  vatRate: float("vat_rate").notNull().default(15), // نسبة الضريبة %

  // QR Code (Base64 TLV encoded)
  qrCodeData: text("qr_code_data"), // Base64 TLV string
  invoiceHash: varchar("invoice_hash", { length: 64 }), // SHA-256 hash

  // حالة الفاتورة
  status: mysqlEnum("status", ["draft", "issued", "paid", "cancelled"])
    .notNull()
    .default("draft"),
  paymentStatus: mysqlEnum("payment_status", ["unpaid", "partial", "paid"])
    .notNull()
    .default("unpaid"),

  // مرجع الطلب الأصلي (اختياري)
  sourceType: mysqlEnum("source_type", [
    "door_order",
    "distributor_order",
    "manual",
  ]).default("manual"),
  sourceId: int("source_id"),

  // ── ZATCA Phase 2 — حالة الإرسال لبوابة ZATCA ─────────────────────────────
  // pending: لم يُرسل بعد | submitted: تحت المعالجة | cleared: تمت المقاصة (B2B)
  // reported: تم الإبلاغ (B2C) | error: فشل الإرسال
  zatcaStatus: mysqlEnum("zatca_status", [
    "pending",
    "submitted",
    "cleared",
    "reported",
    "error",
  ]).default("pending"),
  zatcaSubmittedAt: bigint("zatca_submitted_at", { mode: "number" }), // timestamp الإرسال
  zatcaResponseCode: varchar("zatca_response_code", { length: 10 }), // HTTP status: 200, 400...
  zatcaWarnings: text("zatca_warnings"), // JSON array of warning strings from ZATCA
  zatcaInvoiceXml: longtext("zatca_invoice_xml"), // UBL 2.1 XML المُرسل للأرشفة

  notes: text("notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type TaxInvoice = typeof taxInvoices.$inferSelect;
export type NewTaxInvoice = typeof taxInvoices.$inferInsert;

// ── ZATCA Company Settings ────────────────────────────────────────────────────
// إعدادات بيانات الشركة الضريبية (تُستخدم كقيم افتراضية عند إنشاء الفواتير)

export const zatcaSettings = mysqlTable("zatca_settings", {
  id: int("id").autoincrement().primaryKey(),
  sellerName: varchar("seller_name", { length: 255 })
    .notNull()
    .default("سنديان للأبواب الخشبية"),
  sellerNameEn: varchar("seller_name_en", { length: 255 }).default(
    "Sindian Wooden Doors"
  ),
  vatNumber: varchar("vat_number", { length: 15 })
    .notNull()
    .default("300000000000003"),
  crNumber: varchar("cr_number", { length: 20 }).default("1234567890"),
  address: text("address"),
  city: varchar("city", { length: 100 }).default("الرياض"),
  postalCode: varchar("postal_code", { length: 10 }).default("12345"),
  country: varchar("country", { length: 5 }).default("SA"),
  phone: varchar("phone", { length: 50 }).default("920-000-000"),
  email: varchar("email", { length: 255 }).default("info@sindian.sa"),
  // عداد الفواتير (يُزاد بمقدار 1 عند كل فاتورة جديدة)
  invoiceCounter: int("invoice_counter").notNull().default(0),

  // ── ZATCA Phase 2 API Credentials ──────────────────────────────────────────
  // يُحصل عليها من بوابة ZATCA بعد عملية الإعداد (Onboarding)
  // sandbox: بيئة الاختبار (developer-portal) | production: الإنتاج
  zatcaEnvironment: mysqlEnum("zatca_environment", [
    "sandbox",
    "production",
  ]).default("sandbox"),
  zatcaCsid: text("zatca_csid"), // Cryptographic Stamp ID (CSID) المُصدر من ZATCA
  zatcaCsidSecret: text("zatca_csid_secret"), // CSID Secret / Private Key

  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type ZatcaSettings = typeof zatcaSettings.$inferSelect;

// ── Users (Retail Customers) ─────────────────────────────────────────────────
// حسابات العملاء التجزئة
export const users = mysqlTable("users", {
  id: int("id").primaryKey().autoincrement(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  phone: varchar("phone", { length: 50 }).notNull(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  wishlistIds: json("wishlist_ids").$type<number[]>().default([]),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

// ── User Sessions ────────────────────────────────────────────────────────────
export const userSessions = mysqlTable("user_sessions", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export type UserSession = typeof userSessions.$inferSelect;

// ── Admin Sessions ───────────────────────────────────────────────────────────
export const adminSessions = mysqlTable("admin_sessions", {
  id: int("id").primaryKey().autoincrement(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export type AdminSession = typeof adminSessions.$inferSelect;

// ── Staff identity (internal factory users) ──────────────────────────────────
// Individual workers. Team membership is a role assignment, not a separate table.
export const staffUsers = mysqlTable("staff_users", {
  id: int("id").primaryKey().autoincrement(),
  name: varchar("name", { length: 255 }).notNull(),
  loginName: varchar("login_name", { length: 100 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type StaffUser = typeof staffUsers.$inferSelect;
export type NewStaffUser = typeof staffUsers.$inferInsert;

export const staffUserRoles = mysqlTable(
  "staff_user_roles",
  {
    id: int("id").primaryKey().autoincrement(),
    userId: int("user_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "restrict" }),
    role: mysqlEnum("role", [
      "admin",
      "sales_coordinator",
      "sales_person",
      "stock_manager",
      "production_manager",
      "laminating",
      "cutting",
      "auto_line",
      "frame_architrave",
      "packing",
    ]).notNull(),
  },
  (table) => ({
    userIdIdx: index("user_id_idx").on(table.userId),
    userIdRoleUnique: unique("staff_user_roles_user_id_role_unique").on(
      table.userId,
      table.role
    ),
  })
);

export type StaffUserRole = typeof staffUserRoles.$inferSelect;
export type NewStaffUserRole = typeof staffUserRoles.$inferInsert;

export const staffSessions = mysqlTable(
  "staff_sessions",
  {
    id: int("id").primaryKey().autoincrement(),
    userId: int("user_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "restrict" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    revokedAt: bigint("revoked_at", { mode: "number" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    userIdIdx: index("user_id_idx").on(table.userId),
    expiresAtIdx: index("expires_at_idx").on(table.expiresAt),
  })
);

export type StaffSession = typeof staffSessions.$inferSelect;
export type NewStaffSession = typeof staffSessions.$inferInsert;

// ── Audit events (append-only shell; no writers in this phase) ──────────────
export const auditEvents = mysqlTable(
  "audit_events",
  {
    id: int("id").primaryKey().autoincrement(),
    eventType: varchar("event_type", { length: 100 }).notNull(),
    entityType: varchar("entity_type", { length: 64 }).notNull(),
    entityId: int("entity_id").notNull(),
    canonicalNumber: varchar("canonical_number", { length: 32 }),
    /** NULL means the event was produced by the system, not a staff session. */
    actorStaffUserId: int("actor_staff_user_id").references(() => staffUsers.id, {
      onDelete: "restrict",
    }),
    occurredAt: bigint("occurred_at", { mode: "number" }).notNull(),
    beforeJson: json("before_json"),
    afterJson: json("after_json"),
  },
  (table) => ({
    entityIdx: index("entity_type_entity_id_idx").on(table.entityType, table.entityId),
    canonicalNumberIdx: index("canonical_number_idx").on(table.canonicalNumber),
    actorStaffUserIdIdx: index("actor_staff_user_id_idx").on(table.actorStaffUserId),
    occurredAtIdx: index("occurred_at_idx").on(table.occurredAt),
  })
);

export type AuditEvent = typeof auditEvents.$inferSelect;
export type NewAuditEvent = typeof auditEvents.$inferInsert;

// ── Canonical order-number counters (unused until a later generation phase) ─
export const orderNumberCounters = mysqlTable("order_number_counters", {
  year: int("year").primaryKey(),
  lastValue: int("last_value").notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type OrderNumberCounter = typeof orderNumberCounters.$inferSelect;
export type NewOrderNumberCounter = typeof orderNumberCounters.$inferInsert;

// ── Advance payment eligibility ──────────────────────────────────────────────
// One global policy lineage. Each row is an immutable published version.
// is_current is 1 for the single current version and NULL once superseded.
// MySQL UNIQUE allows many NULLs, so the unique key admits only one current row.
// Historical basis points are never updated. order_payments is append-only.

export const advancePolicies = mysqlTable(
  "advance_policies",
  {
    id: int("id").primaryKey().autoincrement(),
    requiredAdvanceBps: int("required_advance_bps").notNull(),
    publishedByStaffUserId: int("published_by_staff_user_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "restrict" }),
    publishedAt: bigint("published_at", { mode: "number" }).notNull(),
    supersededAt: bigint("superseded_at", { mode: "number" }),
    /** 1 while this version is current. NULL after it is superseded. Never 0. */
    isCurrent: tinyint("is_current"),
  },
  (table) => ({
    oneCurrentUnique: unique("advance_policies_one_current_uq").on(table.isCurrent),
    publishedByIdx: index("advance_policies_published_by_idx").on(table.publishedByStaffUserId),
  })
);

export type AdvancePolicy = typeof advancePolicies.$inferSelect;
export type NewAdvancePolicy = typeof advancePolicies.$inferInsert;

export const orderPayments = mysqlTable(
  "order_payments",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id")
      .notNull()
      .references(() => doorOrders.id, { onDelete: "restrict" }),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    reference: varchar("reference", { length: 128 }),
    idempotencyKey: varchar("idempotency_key", { length: 64 }),
    recordedByStaffUserId: int("recorded_by_staff_user_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "restrict" }),
    receivedAt: bigint("received_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    doorOrderIdx: index("order_payments_door_order_idx").on(table.doorOrderId),
    recordedByIdx: index("order_payments_recorded_by_idx").on(table.recordedByStaffUserId),
    idempotencyKeyUq: unique("order_payments_idempotency_key_uq").on(table.idempotencyKey),
  })
);

export type OrderPayment = typeof orderPayments.$inferSelect;
export type NewOrderPayment = typeof orderPayments.$inferInsert;

/**
 * Admin confirmation of a recorded payment (phase 2). One row per payment, insert-only.
 * order_payments stays append-only and is never modified; "confirmed" means a row here.
 */
export const orderPaymentConfirmations = mysqlTable(
  "order_payment_confirmations",
  {
    id: int("id").primaryKey().autoincrement(),
    paymentId: int("payment_id").notNull(),
    doorOrderId: int("door_order_id").notNull(),
    confirmedByStaffUserId: int("confirmed_by_staff_user_id").notNull(),
    confirmedAt: bigint("confirmed_at", { mode: "number" }).notNull(),
    note: varchar("note", { length: 500 }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    paymentUq: unique("order_payment_confirmations_payment_uq").on(table.paymentId),
    doorOrderIdx: index("order_payment_confirmations_door_order_idx").on(table.doorOrderId),
    paymentFk: foreignKey({
      name: "opc_payment_fk",
      columns: [table.paymentId],
      foreignColumns: [orderPayments.id],
    }).onDelete("restrict"),
    doorOrderFk: foreignKey({
      name: "opc_door_order_fk",
      columns: [table.doorOrderId],
      foreignColumns: [doorOrders.id],
    }).onDelete("restrict"),
    confirmedByFk: foreignKey({
      name: "opc_confirmed_by_fk",
      columns: [table.confirmedByStaffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete("restrict"),
  })
);

export type OrderPaymentConfirmation = typeof orderPaymentConfirmations.$inferSelect;

// ── Inventory Items ──────────────────────────────────────────────────────────
// مواد المخزون الخام
export const inventoryItems = mysqlTable("inventory_items", {
  id: int("id").primaryKey().autoincrement(),
  code: varchar("code", { length: 100 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  nameEn: varchar("name_en", { length: 255 }),
  category: mysqlEnum("category", [
    "wpc_board",
    "film",
    "edge",
    "frame",
    "lock",
    "hinge",
    "accessory",
    "packaging",
    "chemical",
  ]).notNull(),
  unit: varchar("unit", { length: 50 }).notNull(),
  currentQty: int("current_qty").notNull().default(0),
  /** Cached sum of active reservation_lines. Not consumption. */
  reservedQty: int("reserved_qty").notNull().default(0),
  minQty: int("min_qty").notNull().default(0),
  maxQty: int("max_qty").notNull().default(0),
  reorderQty: int("reorder_qty").notNull().default(0),
  unitCost: float("unit_cost").notNull().default(0),
  supplier: varchar("supplier", { length: 255 }).notNull().default(""),
  supplierPhone: varchar("supplier_phone", { length: 50 }),
  location: varchar("location", { length: 255 }).notNull().default(""),
  lastReceived: varchar("last_received", { length: 10 }), // YYYY-MM-DD
  lastConsumed: varchar("last_consumed", { length: 10 }), // YYYY-MM-DD
  notes: text("notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type InventoryItemRow = typeof inventoryItems.$inferSelect;
export type NewInventoryItem = typeof inventoryItems.$inferInsert;

// ── Inventory Transactions ───────────────────────────────────────────────────
// حركات الدخول والخروج للمخزون
export const inventoryTransactions = mysqlTable(
  "inventory_transactions",
  {
    id: int("id").primaryKey().autoincrement(),
    itemId: int("item_id").notNull(),
    type: mysqlEnum("type", [
      "receive",
      "consume",
      "adjust",
      "return",
      "transfer",
    ]).notNull(),
    quantity: int("quantity").notNull(),
    balanceBefore: int("balance_before").notNull(),
    balanceAfter: int("balance_after").notNull(),
    reference: varchar("reference", { length: 255 }).notNull().default(""),
    note: text("note"),
    performedBy: varchar("performed_by", { length: 255 }).notNull().default(""),
    /** Authenticated staff actor. NULL for historical rows created before attribution. */
    staffUserId: int("staff_user_id").references(() => staffUsers.id, {
      onDelete: "restrict",
    }),
    date: varchar("date", { length: 10 }).notNull(), // YYYY-MM-DD
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    staffUserIdIdx: index("staff_user_id_idx").on(table.staffUserId),
  })
);

export type InventoryTransactionRow = typeof inventoryTransactions.$inferSelect;
export type NewInventoryTransaction = typeof inventoryTransactions.$inferInsert;

// ── Distributors ─────────────────────────────────────────────────────────────
// الموزعون المسجلون في المنصة
export const distributors = mysqlTable("distributors", {
  id: int("id").primaryKey().autoincrement(),
  name: varchar("name", { length: 255 }).notNull(),
  company: varchar("company", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }).notNull().default(""),
  region: varchar("region", { length: 100 }).notNull().default(""),
  phone: varchar("phone", { length: 50 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }),
  whatsapp: varchar("whatsapp", { length: 50 }),
  website: varchar("website", { length: 255 }),
  commercialReg: varchar("commercial_reg", { length: 50 }),
  vatNumber: varchar("vat_number", { length: 20 }),
  bankName: varchar("bank_name", { length: 255 }),
  bankIban: varchar("bank_iban", { length: 40 }),
  status: mysqlEnum("status_dist", [
    "active",
    "pending",
    "suspended",
    "rejected",
  ])
    .notNull()
    .default("pending"),
  tier: mysqlEnum("tier", ["bronze", "silver", "gold", "platinum"])
    .notNull()
    .default("bronze"),
  joinDate: varchar("join_date", { length: 10 }).notNull(),
  contractStart: varchar("contract_start", { length: 10 }),
  contractEnd: varchar("contract_end", { length: 10 }),
  creditLimit: int("credit_limit").default(50000),
  discountRate: int("discount_rate").default(5),
  totalOrders: int("total_orders").notNull().default(0),
  totalRevenue: float("total_revenue").notNull().default(0),
  avgRating: float("avg_rating").notNull().default(0),
  pendingOrders: int("pending_orders").notNull().default(0),
  openComplaints: int("open_complaints").notNull().default(0),
  notes: text("notes"),
  adminNotes: text("admin_notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type DistributorRow = typeof distributors.$inferSelect;
export type NewDistributor = typeof distributors.$inferInsert;

// ── Distributor Sessions ─────────────────────────────────────────────────────
// جلسات تسجيل دخول الموزعين
export const distributorSessions = mysqlTable("distributor_sessions", {
  id: int("id").primaryKey().autoincrement(),
  distributorId: int("distributor_id").notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

// -- Complaints ----------------------------------------------------------------
// ????? ???????? ????????
export const complaints = mysqlTable("complaints", {
  id: int("id").primaryKey().autoincrement(),
  ticketNumber: varchar("ticket_number", { length: 50 }).notNull().unique(), // TKT-2026-0001
  distributorId: int("distributor_id"), // null = ???? ?????
  distributorName: varchar("distributor_name", { length: 255 }).notNull(),
  companyName: varchar("company_name", { length: 255 }),
  orderNumber: varchar("order_number", { length: 50 }).notNull(),
  product: varchar("product", { length: 255 }).notNull(),
  type: mysqlEnum("complaint_type", [
    "size",
    "color",
    "damage",
    "shortage",
    "delay",
    "quality",
    "other",
  ]).notNull(),
  status: mysqlEnum("complaint_status", [
    "open",
    "under_review",
    "resolved",
    "rejected",
    "return_pending",
  ])
    .notNull()
    .default("open"),
  description: text("description").notNull(),
  images: json("images").$type<string[]>().notNull().default([]),
  satisfactionRating: int("satisfaction_rating"),
  resolvedAt: bigint("resolved_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type ComplaintRow = typeof complaints.$inferSelect;
export type NewComplaint = typeof complaints.$inferInsert;

// -- Complaint Messages --------------------------------------------------------
// ????? ??????? ???? ?? ????
export const complaintMessages = mysqlTable("complaint_messages", {
  id: int("id").primaryKey().autoincrement(),
  complaintId: int("complaint_id").notNull(),
  from: mysqlEnum("msg_from", ["admin", "distributor"]).notNull(),
  text: text("text").notNull(),
  date: varchar("date", { length: 10 }).notNull(), // YYYY-MM-DD
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export type ComplaintMessageRow = typeof complaintMessages.$inferSelect;
export type NewComplaintMessage = typeof complaintMessages.$inferInsert;

// ── QC Inspections ────────────────────────────────────────────────────────────
export const qcInspections = mysqlTable("qc_inspections", {
  id: int("id").primaryKey().autoincrement(),
  orderNumber: varchar("order_number", { length: 50 }).notNull(),
  orderSource: mysqlEnum("qc_order_source", [
    "door_order",
    "distributor_order",
    "manual",
  ])
    .notNull()
    .default("manual"),
  sourceId: int("source_id"),
  distributorName: varchar("distributor_name", { length: 255 }).notNull(),
  totalDoors: int("total_doors").notNull().default(1),
  qcType: mysqlEnum("qc_type", ["incoming", "final", "po_matching"]).notNull(),
  result: mysqlEnum("qc_result", ["pass", "fail", "pending"])
    .notNull()
    .default("pending"),
  inspector: varchar("inspector", { length: 255 }).notNull().default(""),
  checkItems: json("check_items"), // { color: true/false/null, ... }
  issues: json("issues"), // string[]
  photos: int("photos").notNull().default(0),
  notes: text("notes"),
  inspectedAt: bigint("inspected_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type QCInspectionRow = typeof qcInspections.$inferSelect;
export type NewQCInspection = typeof qcInspections.$inferInsert;

// ── Packing Orders ────────────────────────────────────────────────────────────
export const packingOrders = mysqlTable("packing_orders", {
  id: int("id").primaryKey().autoincrement(),
  orderNumber: varchar("order_number", { length: 50 }).notNull(),
  distributorName: varchar("distributor_name", { length: 255 }).notNull(),
  totalDoors: int("total_doors").notNull().default(1),
  packingType: varchar("packing_type", { length: 50 })
    .notNull()
    .default("محلي"),
  packingMethod: varchar("packing_method", { length: 50 })
    .notNull()
    .default("فردي"),
  packingStatus: mysqlEnum("packing_status", ["pending", "in_progress", "done"])
    .notNull()
    .default("pending"),
  deliveryDate: varchar("delivery_date", { length: 30 }).notNull().default(""),
  deliveryStatus: mysqlEnum("delivery_status", [
    "pending",
    "in_progress",
    "done",
  ])
    .notNull()
    .default("pending"),
  accountingStatus: mysqlEnum("accounting_status", [
    "pending",
    "in_progress",
    "done",
  ])
    .notNull()
    .default("pending"),
  totalValue: int("total_value").notNull().default(0),
  paidAmount: int("paid_amount").notNull().default(0),
  doors: json("doors"), // { code, dir, room, packed }[]
  documents: json("documents"), // { packingList, invoice, photos, certificate }
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type PackingOrderRow = typeof packingOrders.$inferSelect;
export type NewPackingOrder = typeof packingOrders.$inferInsert;

// ── Work Orders ───────────────────────────────────────────────────────────────
export const workOrders = mysqlTable("work_orders", {
  id: int("id").primaryKey().autoincrement(),
  orderId: int("order_id")
    .notNull()
    .references(() => doorOrders.id, { onDelete: "restrict" }),
  woNumber: varchar("wo_number", { length: 50 }).notNull().unique(),
  poNumber: varchar("po_number", { length: 50 }).notNull(),
  distributorName: varchar("distributor_name", { length: 255 }).notNull(),
  distributorPhone: varchar("distributor_phone", { length: 50 })
    .notNull()
    .default(""),
  issuedAt: bigint("issued_at", { mode: "number" }).notNull(),
  startDate: varchar("start_date", { length: 20 }).notNull(),
  dueDate: varchar("due_date", { length: 20 }).notNull(),
  status: mysqlEnum("wo_status", [
    "draft",
    "issued",
    "in_progress",
    "completed",
    "on_hold",
    "cancelled",
  ])
    .notNull()
    .default("issued"),
  priority: mysqlEnum("wo_priority", ["normal", "urgent", "vip"])
    .notNull()
    .default("normal"),
  orderType: mysqlEnum("wo_order_type", ["standard", "custom"])
    .notNull()
    .default("standard"),
  totalDoors: int("total_doors").notNull().default(1),
  totalValue: float("total_value").notNull().default(0),
  doors: json("doors"), // DoorItem[]
  deptTasks: json("dept_tasks"), // DeptTask[]
  supervisorName: varchar("supervisor_name", { length: 255 })
    .notNull()
    .default(""),
  notes: text("notes"),
  progressPercent: int("progress_percent").notNull().default(0),
  cancelReason: text("cancel_reason"),
  cancelledBy: varchar("cancelled_by", { length: 255 }),
  cancelledAt: bigint("cancelled_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, (table) => ({
  orderIdIdx: index("order_id_idx").on(table.orderId),
}));

export type WorkOrderRow = typeof workOrders.$inferSelect;
export type NewWorkOrder = typeof workOrders.$inferInsert;

// ── Decision Log ─────────────────────────────────────────────────────────────
export const decisionLog = mysqlTable("decision_log", {
  id: int("id").primaryKey().autoincrement(),
  orderNumber: varchar("order_number", { length: 50 }).notNull(),
  distributor: varchar("distributor", { length: 255 }).notNull(),
  company: varchar("company", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }).notNull().default(""),
  orderTotal: int("order_total").notNull().default(0),
  decision: mysqlEnum("dl_decision", [
    "approved",
    "rejected",
    "revision_requested",
  ]).notNull(),
  reason: text("reason"),
  decidedBy: varchar("decided_by", { length: 255 }).notNull(),
  decidedAt: varchar("decided_at", { length: 30 }).notNull(),
  responseTime: int("response_time").notNull().default(0),
  items: json("items"),
  notified: boolean("notified").notNull().default(false),
  followUp: text("follow_up"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
export type DecisionLogRow = typeof decisionLog.$inferSelect;
export type NewDecisionLog = typeof decisionLog.$inferInsert;

// ── Post-Order Reviews ───────────────────────────────────────────────────────
export const postOrderReviews = mysqlTable("post_order_reviews", {
  id: int("id").primaryKey().autoincrement(),
  orderNumber: varchar("order_number", { length: 50 }).notNull(),
  distributorName: varchar("distributor_name", { length: 255 }).notNull(),
  totalDoors: int("total_doors").notNull().default(1),
  completedAt: varchar("completed_at", { length: 20 }).notNull(),
  plannedDays: int("planned_days").notNull().default(0),
  actualDays: int("actual_days").notNull().default(0),
  clientRating: int("client_rating").notNull().default(0),
  clientFeedback: text("client_feedback").notNull(),
  errors: json("errors"),
  improvements: json("improvements"),
  status: mysqlEnum("por_status", ["pending_review", "reviewed", "closed"])
    .notNull()
    .default("pending_review"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
export type PostOrderReviewRow = typeof postOrderReviews.$inferSelect;
export type NewPostOrderReview = typeof postOrderReviews.$inferInsert;

// ── Daily Summary Recipients ──────────────────────────────────────────────────
export const summaryRecipients = mysqlTable("summary_recipients", {
  id: int("id").primaryKey().autoincrement(),
  name: varchar("name", { length: 255 }).notNull(),
  role: varchar("role", { length: 255 }).notNull().default(""),
  phone: varchar("phone", { length: 50 }).notNull().default(""),
  email: varchar("email", { length: 255 }).notNull().default(""),
  channels: json("channels").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
export type SummaryRecipientRow = typeof summaryRecipients.$inferSelect;
export type NewSummaryRecipient = typeof summaryRecipients.$inferInsert;

// ── Daily Summary Schedule (single config row) ────────────────────────────────
export const summarySchedule = mysqlTable("summary_schedule", {
  id: int("id").primaryKey().autoincrement(),
  sendTime: varchar("send_time", { length: 5 }).notNull().default("20:00"),
  activeDays: json("active_days").notNull(),
  enabledSections: json("enabled_sections").notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
export type SummaryScheduleRow = typeof summarySchedule.$inferSelect;

// ── Daily Summary Send History ────────────────────────────────────────────────
export const summarySendHistory = mysqlTable("summary_send_history", {
  id: int("id").primaryKey().autoincrement(),
  sentAt: bigint("sent_at", { mode: "number" }).notNull(),
  recipientsCount: int("recipients_count").notNull().default(0),
  channels: varchar("channels", { length: 100 }).notNull().default(""),
  status: mysqlEnum("summary_status", [
    "success",
    "partial",
    "skipped",
    "failed",
  ])
    .notNull()
    .default("success"),
  snapshotStats: json("snapshot_stats"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});
export type SummarySendHistoryRow = typeof summarySendHistory.$inferSelect;

// ══════════════════════════════════════════════════════════════════════════════
// ACCOUNTING MODULE — النظام المحاسبي
// ══════════════════════════════════════════════════════════════════════════════

// ── Chart of Accounts — دليل الحسابات ────────────────────────────────────────
export const accounts = mysqlTable("accounts", {
  id: int("id").primaryKey().autoincrement(),
  code: varchar("code", { length: 10 }).notNull().unique(), // e.g. "1120"
  name: varchar("name", { length: 255 }).notNull(), // Arabic
  nameEn: varchar("name_en", { length: 255 }).notNull().default(""),
  type: mysqlEnum("account_type", [
    "asset",
    "liability",
    "equity",
    "revenue",
    "expense",
  ]).notNull(),
  normalBalance: mysqlEnum("normal_balance", ["debit", "credit"]).notNull(),
  parentCode: varchar("parent_code", { length: 10 }),
  isSystem: boolean("is_system").notNull().default(false), // cannot be deleted
  isActive: boolean("is_active").notNull().default(true),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});
export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;

// ── Journal Entries — القيود اليومية (header) ─────────────────────────────────
export const journalEntries = mysqlTable("journal_entries", {
  id: int("id").primaryKey().autoincrement(),
  entryNumber: varchar("entry_number", { length: 30 }).notNull().unique(), // JE-2026-000001
  entryDate: varchar("entry_date", { length: 10 }).notNull(), // YYYY-MM-DD
  description: varchar("description", { length: 500 }).notNull(),
  sourceType: mysqlEnum("je_source_type", [
    "invoice",
    "payment",
    "manual",
    "vat_settlement",
  ])
    .notNull()
    .default("manual"),
  sourceId: int("source_id"), // references tax_invoices.id or other
  totalDebitHalala: int("total_debit_halala").notNull().default(0),
  totalCreditHalala: int("total_credit_halala").notNull().default(0),
  isPosted: boolean("is_posted").notNull().default(true),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
export type JournalEntry = typeof journalEntries.$inferSelect;
export type NewJournalEntry = typeof journalEntries.$inferInsert;

// ── Journal Lines — بنود القيد (detail / double-entry) ───────────────────────
export const journalLines = mysqlTable("journal_lines", {
  id: int("id").primaryKey().autoincrement(),
  journalEntryId: int("journal_entry_id").notNull(),
  accountCode: varchar("account_code", { length: 10 }).notNull(),
  accountName: varchar("account_name", { length: 255 }).notNull(), // denormalised
  debitHalala: int("debit_halala").notNull().default(0),
  creditHalala: int("credit_halala").notNull().default(0),
  description: varchar("line_description", { length: 500 }).default(""),
  sequence: int("sequence").notNull().default(1),
});
export type JournalLine = typeof journalLines.$inferSelect;
export type NewJournalLine = typeof journalLines.$inferInsert;

// ── Purchase Invoices — فواتير المشتريات (ضريبة المدخلات) ─────────────────────
export const purchaseInvoices = mysqlTable("purchase_invoices", {
  id: int("id").primaryKey().autoincrement(),
  invoiceNumber: varchar("invoice_number", { length: 100 }).notNull(), // رقم فاتورة المورّد
  supplierName: varchar("supplier_name", { length: 255 }).notNull(),
  supplierVatNumber: varchar("supplier_vat_number", { length: 15 }),
  issueDate: varchar("issue_date", { length: 10 }).notNull(), // YYYY-MM-DD
  subtotalHalala: int("subtotal_halala").notNull().default(0),
  vatAmountHalala: int("vat_amount_halala").notNull().default(0),
  totalHalala: int("total_halala").notNull().default(0),
  category: mysqlEnum("purchase_category", [
    "materials",
    "equipment",
    "services",
    "utilities",
    "other",
  ])
    .notNull()
    .default("materials"),
  description: varchar("purchase_desc", { length: 500 }).notNull().default(""),
  paymentStatus: mysqlEnum("purchase_pay_status", ["unpaid", "paid"])
    .notNull()
    .default("unpaid"),
  notes: text("purchase_notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
export type PurchaseInvoice = typeof purchaseInvoices.$inferSelect;
export type NewPurchaseInvoice = typeof purchaseInvoices.$inferInsert;

// ══════════════════════════════════════════════════════════════════════════════
// PRODUCTS — كتالوج المنتجات
// ══════════════════════════════════════════════════════════════════════════════
export const products = mysqlTable("products", {
  id: int("id").primaryKey().autoincrement(),
  sku: varchar("sku", { length: 100 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(), // Arabic name
  nameEn: varchar("name_en", { length: 255 }).notNull().default(""),
  category: varchar("category", { length: 50 }).notNull(), // interior/exterior/fire/acoustic/accessories
  subcategory: varchar("subcategory", { length: 50 }).notNull().default(""),
  woodType: varchar("wood_type", { length: 50 }).notNull().default("oak"),
  status: mysqlEnum("product_status", ["active", "archived"])
    .notNull()
    .default("active"),

  // ── Pricing (SAR, integers) ──
  basePrice: int("base_price").notNull().default(0), // retail SAR
  distributorPrice: int("distributor_price").notNull().default(0), // distributor SAR
  tiers: json("tiers"), // [{min, max, price, label}]

  // ── Media ──
  image: longtext("image").notNull(),
  images: json("images"), // string[]

  // ── Admin catalog fields ──
  sizes: json("sizes"), // string[]
  colors: json("colors"), // string[]
  stock: int("stock").notNull().default(0),

  // ── Public display ──
  badge: varchar("badge", { length: 100 }).default(""),
  badgeColor: varchar("badge_color", { length: 50 }).default(""),
  features: json("features"), // string[]
  description: text("description").notNull().default(""),
  specs: json("specs"), // [{label, value}]
  dimensions: varchar("dimensions", { length: 100 }).default(""),
  rating: float("rating").notNull().default(0),
  reviewCount: int("review_count").notNull().default(0),
  inStock: boolean("in_stock").notNull().default(true),
  isNew: boolean("is_new").notNull().default(false),
  isBestseller: boolean("is_bestseller").notNull().default(false),
  isCertified: boolean("is_certified").notNull().default(false),
  tags: json("tags"), // string[]
  weight: varchar("weight", { length: 50 }).default(""),
  warranty: varchar("warranty", { length: 100 }).default(""),
  options: json("options"), // ProductOption[] for door configurator

  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
export type ProductRow = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;

// ── Production Lines — خطوط الإنتاج ─────────────────────────────────────────
// إعدادات الطاقة الإنتاجية لكل خط في المصنع
export const productionLines = mysqlTable("production_lines", {
  id: int("id").primaryKey().autoincrement(),
  lineId: varchar("line_id", { length: 50 }).notNull().unique(), // door_line, frame_line, accessories, qc, packing
  nameAr: varchar("name_ar", { length: 100 }).notNull(),
  nameEn: varchar("name_en", { length: 100 }).notNull().default(""),
  dailyCapacity: int("daily_capacity").notNull().default(20), // وحدات/يوم
  workDaysPerWeek: int("work_days_per_week").notNull().default(6),
  shiftHours: int("shift_hours").notNull().default(8),
  isActive: boolean("is_active").notNull().default(true),
  notes: text("notes"),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
export type ProductionLine = typeof productionLines.$inferSelect;
export type NewProductionLine = typeof productionLines.$inferInsert;

// ── Bill of Materials (BOM) — قائمة المواد ──────────────────────────────────────
export const bom = mysqlTable("bom", {
  id: int("id").primaryKey().autoincrement(),
  productId: int("product_id").notNull(),                              // references products.id
  version: int("version").notNull().default(1),
  description: text("description"),
  totalCost: float("total_cost").notNull().default(0),                 // Total cost in SAR
  laborCost: float("labor_cost").notNull().default(0),                 // Labor cost in SAR
  wastagePercentage: float("wastage_percentage").notNull().default(5), // Wastage percentage (e.g. 5 for 5%)
  status: mysqlEnum("bom_status", ["draft", "active", "archived"]).notNull().default("draft"),
  createdBy: int("created_by"),                                        // creator user ID (admin)
  approvedBy: int("approved_by"),                                      // approver user ID (admin)
  approvedAt: bigint("approved_at", { mode: "number" }),
  notes: text("notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type BOMRow = typeof bom.$inferSelect;
export type NewBOM = typeof bom.$inferInsert;

export const bomItems = mysqlTable("bom_items", {
  id: int("id").primaryKey().autoincrement(),
  bomId: int("bom_id").notNull(),                                      // references bom.id
  itemId: int("item_id").notNull(),                                    // references inventory_items.id
  quantity: float("quantity").notNull(),                               // Required quantity of the component
  unitCost: float("unit_cost").notNull(),                              // Component cost per unit in SAR at the time of creation
  totalCost: float("total_cost").notNull(),                             // quantity * unitCost
  notes: text("notes"),
  lineNumber: int("line_number"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export type BOMItemRow = typeof bomItems.$inferSelect;
export type NewBOMItem = typeof bomItems.$inferInsert;

export const bomHistory = mysqlTable("bom_history", {
  id: int("id").primaryKey().autoincrement(),
  bomId: int("bom_id").notNull(),                                      // references bom.id
  changeType: mysqlEnum("bom_change_type", ["created", "updated", "approved", "archived"]).notNull(),
  changedBy: int("changed_by").notNull(),                              // user ID (admin)
  oldData: json("old_data"),
  newData: json("new_data"),
  changeReason: text("change_reason"),
  changedAt: bigint("changed_at", { mode: "number" }).notNull(),
});

export type BOMHistoryRow = typeof bomHistory.$inferSelect;
export type NewBOMHistory = typeof bomHistory.$inferInsert;

// ── Versioned BOM rules and immutable order snapshots ────────────────────────
// The cost-sheet tables above stay in place. These tables are the factory
// rule versions and the frozen per-order material requirements.
// Scope belongs to bom_lineages and is immutable. Versions do not carry scope.
// scope_key is never null: "factory", or "product:" plus the exact product id.
// Published rule sets and snapshot rows are immutable in the application.
// Snapshot lines are what reservation will reference later.

export const bomLineages = mysqlTable(
  "bom_lineages",
  {
    id: int("id").primaryKey().autoincrement(),
    lineageCode: varchar("lineage_code", { length: 64 }).notNull(),
    scopeKind: mysqlEnum("scope_kind", ["factory", "product"]).notNull(),
    /** Null only for factory scope. Product scope stores the exact product id. */
    productId: varchar("product_id", { length: 100 }),
    /**
     * Non-null ownership key. Factory scope is "factory".
     * Product scope is "product:" plus product_id. Unique, so one lineage owns a scope.
     */
    scopeKey: varchar("scope_key", { length: 128 }).notNull(),
    createdByStaffUserId: int("created_by_staff_user_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "restrict" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    lineageCodeUnique: unique("bom_lineages_code_uq").on(table.lineageCode),
    scopeKeyUnique: unique("bom_lineages_scope_key_uq").on(table.scopeKey),
  })
);

export type BomLineageRow = typeof bomLineages.$inferSelect;
export type NewBomLineage = typeof bomLineages.$inferInsert;

export const bomRuleSets = mysqlTable(
  "bom_rule_sets",
  {
    id: int("id").primaryKey().autoincrement(),
    lineageId: int("lineage_id")
      .notNull()
      .references(() => bomLineages.id, { onDelete: "restrict" }),
    name: varchar("name", { length: 255 }).notNull(),
    version: int("version").notNull(),
    status: mysqlEnum("rule_set_status", ["draft", "published"]).notNull().default("draft"),
    createdByStaffUserId: int("created_by_staff_user_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "restrict" }),
    publishedByStaffUserId: int("published_by_staff_user_id").references(() => staffUsers.id, {
      onDelete: "restrict",
    }),
    publishedAt: bigint("published_at", { mode: "number" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    lineageVersionUnique: unique("bom_rule_sets_lineage_version_uq").on(
      table.lineageId,
      table.version
    ),
    lineageStatusIdx: index("bom_rule_sets_lineage_status_idx").on(
      table.lineageId,
      table.status
    ),
  })
);

export type BomRuleSetRow = typeof bomRuleSets.$inferSelect;
export type NewBomRuleSet = typeof bomRuleSets.$inferInsert;

export const bomRules = mysqlTable(
  "bom_rules",
  {
    id: int("id").primaryKey().autoincrement(),
    ruleSetId: int("rule_set_id")
      .notNull()
      .references(() => bomRuleSets.id, { onDelete: "restrict" }),
    inventoryItemId: int("inventory_item_id")
      .notNull()
      .references(() => inventoryItems.id, { onDelete: "restrict" }),
    sortOrder: int("sort_order").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    kind: mysqlEnum("rule_kind", [
      "fixed_per_order",
      "fixed_per_door",
      "linear_dimension",
      "area_dimensions",
      "when_selection",
    ]).notNull(),
    /** Positive integer coefficient. Waste is applied separately. */
    quantity: int("quantity").notNull(),
    dimensionKey: varchar("dimension_key", { length: 64 }),
    secondaryDimensionKey: varchar("secondary_dimension_key", { length: 64 }),
    selectionKey: varchar("selection_key", { length: 64 }),
    selectionValue: varchar("selection_value", { length: 255 }),
    appliesPer: mysqlEnum("bom_rule_applies_per", ["order", "door"]),
    wasteNumerator: int("waste_numerator").notNull().default(0),
    wasteDenominator: int("waste_denominator").notNull().default(1),
    /** Counting unit copied from inventory_items.unit when the rule was saved. */
    expectedUnit: varchar("expected_unit", { length: 50 }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    ruleSetSortUnique: unique("bom_rules_set_sort_uq").on(table.ruleSetId, table.sortOrder),
    inventoryItemIdx: index("bom_rules_inventory_item_idx").on(table.inventoryItemId),
  })
);

export type BomRuleRow = typeof bomRules.$inferSelect;
export type NewBomRule = typeof bomRules.$inferInsert;

export const bomSnapshots = mysqlTable(
  "bom_snapshots",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id")
      .notNull()
      .references(() => doorOrders.id, { onDelete: "restrict" }),
    canonicalNumber: varchar("canonical_number", { length: 32 }).notNull(),
    ruleSetId: int("rule_set_id")
      .notNull()
      .references(() => bomRuleSets.id, { onDelete: "restrict" }),
    lineageCode: varchar("lineage_code", { length: 64 }).notNull(),
    ruleSetVersion: int("rule_set_version").notNull(),
    createdByStaffUserId: int("created_by_staff_user_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "restrict" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    doorOrderUnique: unique("bom_snapshots_door_order_uq").on(table.doorOrderId),
    canonicalNumberIdx: index("bom_snapshots_canonical_number_idx").on(table.canonicalNumber),
    ruleSetIdx: index("bom_snapshots_rule_set_idx").on(table.ruleSetId),
  })
);

export type BomSnapshotRow = typeof bomSnapshots.$inferSelect;
export type NewBomSnapshot = typeof bomSnapshots.$inferInsert;

export const bomSnapshotLines = mysqlTable(
  "bom_snapshot_lines",
  {
    id: int("id").primaryKey().autoincrement(),
    snapshotId: int("snapshot_id")
      .notNull()
      .references(() => bomSnapshots.id, { onDelete: "restrict" }),
    lineNumber: int("line_number").notNull(),
    ruleId: int("rule_id")
      .notNull()
      .references(() => bomRules.id, { onDelete: "restrict" }),
    inventoryItemId: int("inventory_item_id")
      .notNull()
      .references(() => inventoryItems.id, { onDelete: "restrict" }),
    requiredQty: int("required_qty").notNull(),
    /** Counting unit copied from inventory_items.unit at snapshot time. */
    unit: varchar("unit", { length: 50 }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    snapshotLineUnique: unique("bom_snapshot_lines_snapshot_line_uq").on(
      table.snapshotId,
      table.lineNumber
    ),
    inventoryItemIdx: index("bom_snapshot_lines_inventory_item_idx").on(table.inventoryItemId),
  })
);

export type BomSnapshotLineRow = typeof bomSnapshotLines.$inferSelect;
export type NewBomSnapshotLine = typeof bomSnapshotLines.$inferInsert;

// One lifecycle row per BOM snapshot line. Active quantity is the commitment.
// Cancelled rows stay as history. consumed is reserved for Material Release.
export const reservationLines = mysqlTable(
  "reservation_lines",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id")
      .notNull()
      .references(() => doorOrders.id, { onDelete: "restrict" }),
    bomSnapshotLineId: int("bom_snapshot_line_id")
      .notNull()
      .references(() => bomSnapshotLines.id, { onDelete: "restrict" }),
    inventoryItemId: int("inventory_item_id")
      .notNull()
      .references(() => inventoryItems.id, { onDelete: "restrict" }),
    reservedQty: int("reserved_qty").notNull(),
    status: mysqlEnum("reservation_line_status", ["active", "cancelled", "consumed"])
      .notNull()
      .default("active"),
    createdByStaffUserId: int("created_by_staff_user_id")
      .notNull()
      .references(() => staffUsers.id, { onDelete: "restrict" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    snapshotLineUnique: unique("reservation_lines_snapshot_line_uq").on(table.bomSnapshotLineId),
    itemStatusIdx: index("reservation_lines_item_status_idx").on(table.inventoryItemId, table.status),
    orderIdx: index("reservation_lines_order_idx").on(table.doorOrderId),
  })
);

export type ReservationLine = typeof reservationLines.$inferSelect;
export type NewReservationLine = typeof reservationLines.$inferInsert;

// One completed Material Release per order. Historical; application flow does not update it.
export const materialReleases = mysqlTable(
  "material_releases",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id").notNull(),
    bomSnapshotId: int("bom_snapshot_id").notNull(),
    advancePolicyId: int("advance_policy_id").notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
    releasedByStaffUserId: int("released_by_staff_user_id").notNull(),
    releasedAt: bigint("released_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    doorOrderUnique: unique("material_releases_door_order_uq").on(table.doorOrderId),
    idempotencyUnique: unique("material_releases_idempotency_uq").on(table.idempotencyKey),
    doorOrderFk: foreignKey({
      name: "mr_door_order_fk",
      columns: [table.doorOrderId],
      foreignColumns: [doorOrders.id],
    }).onDelete("restrict"),
    snapshotFk: foreignKey({
      name: "mr_snapshot_fk",
      columns: [table.bomSnapshotId],
      foreignColumns: [bomSnapshots.id],
    }).onDelete("restrict"),
    policyFk: foreignKey({
      name: "mr_advance_policy_fk",
      columns: [table.advancePolicyId],
      foreignColumns: [advancePolicies.id],
    }).onDelete("restrict"),
    releasedByFk: foreignKey({
      name: "mr_released_by_fk",
      columns: [table.releasedByStaffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete("restrict"),
  })
);

export type MaterialReleaseRow = typeof materialReleases.$inferSelect;
export type NewMaterialRelease = typeof materialReleases.$inferInsert;

// V1 physical issue header. Exactly one issue per Material Release.
export const materialIssues = mysqlTable(
  "material_issues",
  {
    id: int("id").primaryKey().autoincrement(),
    materialReleaseId: int("material_release_id").notNull(),
    issuedByStaffUserId: int("issued_by_staff_user_id").notNull(),
    issuedAt: bigint("issued_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    releaseUnique: unique("material_issues_release_uq").on(table.materialReleaseId),
    releaseFk: foreignKey({
      name: "mi_release_fk",
      columns: [table.materialReleaseId],
      foreignColumns: [materialReleases.id],
    }).onDelete("restrict"),
    issuedByFk: foreignKey({
      name: "mi_issued_by_fk",
      columns: [table.issuedByStaffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete("restrict"),
  })
);

export type MaterialIssueRow = typeof materialIssues.$inferSelect;
export type NewMaterialIssue = typeof materialIssues.$inferInsert;

// One traceable issue line per consumed reservation row and inventory transaction.
export const materialIssueLines = mysqlTable(
  "material_issue_lines",
  {
    id: int("id").primaryKey().autoincrement(),
    materialIssueId: int("material_issue_id").notNull(),
    reservationLineId: int("reservation_line_id").notNull(),
    bomSnapshotLineId: int("bom_snapshot_line_id").notNull(),
    inventoryItemId: int("inventory_item_id").notNull(),
    issuedQty: int("issued_qty").notNull(),
    unit: varchar("unit", { length: 50 }).notNull(),
    inventoryTransactionId: int("inventory_transaction_id").notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    reservationUnique: unique("material_issue_lines_reservation_uq").on(table.reservationLineId),
    transactionUnique: unique("material_issue_lines_transaction_uq").on(table.inventoryTransactionId),
    issueIdx: index("material_issue_lines_issue_idx").on(table.materialIssueId),
    issueFk: foreignKey({
      name: "mil_issue_fk",
      columns: [table.materialIssueId],
      foreignColumns: [materialIssues.id],
    }).onDelete("restrict"),
    reservationFk: foreignKey({
      name: "mil_reservation_fk",
      columns: [table.reservationLineId],
      foreignColumns: [reservationLines.id],
    }).onDelete("restrict"),
    snapshotLineFk: foreignKey({
      name: "mil_snapshot_line_fk",
      columns: [table.bomSnapshotLineId],
      foreignColumns: [bomSnapshotLines.id],
    }).onDelete("restrict"),
    itemFk: foreignKey({
      name: "mil_item_fk",
      columns: [table.inventoryItemId],
      foreignColumns: [inventoryItems.id],
    }).onDelete("restrict"),
    transactionFk: foreignKey({
      name: "mil_transaction_fk",
      columns: [table.inventoryTransactionId],
      foreignColumns: [inventoryTransactions.id],
    }).onDelete("restrict"),
  })
);

export type MaterialIssueLineRow = typeof materialIssueLines.$inferSelect;
export type NewMaterialIssueLine = typeof materialIssueLines.$inferInsert;


// ── Commercial Releases ──────────────────────────────────────────────────────
// إذن الصرف التجاري: يصدره منسق المبيعات بعد اكتمال التصنيع واجتياز الجودة وسداد كامل المبلغ
export const commercialReleases = mysqlTable(
  "commercial_releases",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id").notNull(),
    releasedByStaffUserId: int("released_by_staff_user_id").notNull(),
    releasedAt: bigint("released_at", { mode: "number" }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
    notes: text("notes"),
    acceptedTotalMinor: bigint("accepted_total_minor", { mode: "bigint" }).notNull(),
    paidTotalMinor: bigint("paid_total_minor", { mode: "bigint" }).notNull(),
    /** Phase 2: admin released before the confirmed payments reached the accepted total. */
    releasedBeforeFullPayment: boolean("released_before_full_payment").notNull().default(false),
    /** Phase 2: the admin's written reason (10+ characters) when releasedBeforeFullPayment. */
    overrideReason: text("override_reason"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    doorOrderUnique: unique("commercial_releases_door_order_uq").on(table.doorOrderId),
    idempotencyUnique: unique("commercial_releases_idempotency_uq").on(table.idempotencyKey),
    doorOrderFk: foreignKey({
      name: "cr_door_order_fk",
      columns: [table.doorOrderId],
      foreignColumns: [doorOrders.id],
    }).onDelete("restrict"),
    releasedByFk: foreignKey({
      name: "cr_released_by_fk",
      columns: [table.releasedByStaffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete("restrict"),
    // Full payment is required unless the admin released early with a recorded reason.
    paidCk: check(
      "commercial_releases_paid_ck",
      sql`\`accepted_total_minor\` > 0 AND (\`paid_total_minor\` >= \`accepted_total_minor\` OR (\`released_before_full_payment\` = 1 AND \`override_reason\` IS NOT NULL))`
    ),
  })
);

export type CommercialRelease = typeof commercialReleases.$inferSelect;
export type NewCommercialRelease = typeof commercialReleases.$inferInsert;

// ── Order Doors (Individual Door Identity) ───────────────────────────────────
// هوية الأبواب الفردية: تمثيل علائقي ثابت لكل باب فيزيائي برقم تسلسلي وكود ملصق ومواصفات
export const orderDoors = mysqlTable(
  "order_doors",
  {
    id: int("id").primaryKey().autoincrement(),
    orderId: int("order_id").notNull(),
    doorNumber: int("door_number").notNull(),
    doorCode: varchar("door_code", { length: 64 }).notNull(),
    model: varchar("model", { length: 100 }).notNull(),
    width: int("width").notNull(),
    height: int("height").notNull(),
    direction: mysqlEnum("direction", ["right", "left", "universal", "none"])
      .notNull()
      .default("none"),
    doorColor: varchar("door_color", { length: 100 }),
    frameColor: varchar("frame_color", { length: 100 }),
    frameType: varchar("frame_type", { length: 100 }),
    edgeType: varchar("edge_type", { length: 50 }),
    lockType: varchar("lock_type", { length: 100 }),
    hingeType: varchar("hinge_type", { length: 100 }),
    location: varchar("location", { length: 255 }),
    specialReqs: text("special_reqs"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    orderDoorNumberUq: unique("order_doors_order_door_number_uq").on(table.orderId, table.doorNumber),
    doorCodeUq: unique("order_doors_door_code_uq").on(table.doorCode),
    orderIdIdx: index("order_doors_order_id_idx").on(table.orderId),
    orderFk: foreignKey({
      name: "od_order_fk",
      columns: [table.orderId],
      foreignColumns: [doorOrders.id],
    }).onDelete("restrict"),
  })
);

export type OrderDoor = typeof orderDoors.$inferSelect;
export type NewOrderDoor = typeof orderDoors.$inferInsert;

// ── Deliveries & Delivery Doors (Phase 13 — Delivery Domain) ─────────────────
export const deliveries = mysqlTable(
  "deliveries",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id").notNull(),
    commercialReleaseId: int("commercial_release_id").notNull(),
    deliveryNumber: varchar("delivery_number", { length: 64 }).notNull(),
    deliveryType: mysqlEnum("delivery_type", ["partial", "final"])
      .notNull()
      .default("partial"),
    status: mysqlEnum("status", ["completed", "cancelled"])
      .notNull()
      .default("completed"),
    deliveredDoorsCount: int("delivered_doors_count").notNull(),
    recipientName: varchar("recipient_name", { length: 255 }).notNull(),
    recipientPhone: varchar("recipient_phone", { length: 50 }).notNull(),
    recipientType: varchar("recipient_type", { length: 50 })
      .notNull()
      .default("customer"),
    proofOfDeliveryType: varchar("proof_of_delivery_type", { length: 50 })
      .notNull()
      .default("signature"),
    proofOfDeliveryRef: varchar("proof_of_delivery_ref", { length: 255 }),
    deliveredByStaffUserId: int("delivered_by_staff_user_id").notNull(),
    deliveredAt: bigint("delivered_at", { mode: "number" }).notNull(),
    notes: text("notes"),
    idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    deliveryNumberUq: unique("deliveries_delivery_number_uq").on(table.deliveryNumber),
    idempotencyUq: unique("deliveries_idempotency_uq").on(table.idempotencyKey),
    doorOrderIdIdx: index("deliveries_door_order_id_idx").on(table.doorOrderId),
    commercialReleaseIdIdx: index("deliveries_commercial_release_id_idx").on(table.commercialReleaseId),
    doorOrderFk: foreignKey({
      name: "del_door_order_fk",
      columns: [table.doorOrderId],
      foreignColumns: [doorOrders.id],
    }).onDelete("restrict"),
    commercialReleaseFk: foreignKey({
      name: "del_commercial_release_fk",
      columns: [table.commercialReleaseId],
      foreignColumns: [commercialReleases.id],
    }).onDelete("restrict"),
    deliveredByFk: foreignKey({
      name: "del_delivered_by_fk",
      columns: [table.deliveredByStaffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete("restrict"),
  })
);

export type Delivery = typeof deliveries.$inferSelect;
export type NewDelivery = typeof deliveries.$inferInsert;

export const deliveryDoors = mysqlTable(
  "delivery_doors",
  {
    id: int("id").primaryKey().autoincrement(),
    deliveryId: int("delivery_id").notNull(),
    doorOrderId: int("door_order_id").notNull(),
    orderDoorId: int("order_door_id").notNull(),
    doorNumber: int("door_number").notNull(),
    doorCode: varchar("door_code", { length: 64 }).notNull(),
    deliveredAt: bigint("delivered_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    orderDoorIdUq: unique("delivery_doors_order_door_id_uq").on(table.orderDoorId),
    deliveryIdIdx: index("delivery_doors_delivery_id_idx").on(table.deliveryId),
    doorOrderIdIdx: index("delivery_doors_door_order_id_idx").on(table.doorOrderId),
    deliveryFk: foreignKey({
      name: "dd_delivery_fk",
      columns: [table.deliveryId],
      foreignColumns: [deliveries.id],
    }).onDelete("restrict"),
    doorOrderFk: foreignKey({
      name: "dd_door_order_fk",
      columns: [table.doorOrderId],
      foreignColumns: [doorOrders.id],
    }).onDelete("restrict"),
    orderDoorFk: foreignKey({
      name: "dd_order_door_fk",
      columns: [table.orderDoorId],
      foreignColumns: [orderDoors.id],
    }).onDelete("restrict"),
  })
);

export type DeliveryDoor = typeof deliveryDoors.$inferSelect;
export type NewDeliveryDoor = typeof deliveryDoors.$inferInsert;

// ── Rework Tickets (Phase 14 — Rework Management Domain) ─────────────────────
export const reworkTickets = mysqlTable(
  "rework_tickets",
  {
    id: int("id").primaryKey().autoincrement(),
    ticketNumber: varchar("ticket_number", { length: 64 }).notNull(),
    orderId: int("order_id").notNull(),
    workOrderId: int("work_order_id").notNull(),
    qcInspectionId: int("qc_inspection_id").notNull(),
    orderDoorId: int("order_door_id"),
    responsibleTeam: mysqlEnum("responsible_team", [
      "laminating",
      "cutting",
      "auto_line",
      "frame_architrave",
      "packing",
    ]).notNull(),
    defectType: varchar("defect_type", { length: 100 }).notNull(),
    defectDescription: text("defect_description").notNull(),
    status: mysqlEnum("status", [
      "assigned",
      "in_progress",
      "completed",
      "verified",
      "cancelled",
    ])
      .notNull()
      .default("assigned"),
    assignedByStaffUserId: int("assigned_by_staff_user_id").notNull(),
    assignedAt: bigint("assigned_at", { mode: "number" }).notNull(),
    startedAt: bigint("started_at", { mode: "number" }),
    completedAt: bigint("completed_at", { mode: "number" }),
    resolutionNotes: text("resolution_notes"),
    verifiedAt: bigint("verified_at", { mode: "number" }),
    verifiedByStaffUserId: int("verified_by_staff_user_id"),
    verificationQcInspectionId: int("verification_qc_inspection_id"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    ticketNumberUq: unique("rework_tickets_ticket_number_uq").on(table.ticketNumber),
    orderIdIdx: index("rework_tickets_order_id_idx").on(table.orderId),
    workOrderIdIdx: index("rework_tickets_work_order_id_idx").on(table.workOrderId),
    qcInspectionIdIdx: index("rework_tickets_qc_inspection_id_idx").on(table.qcInspectionId),
    orderDoorIdIdx: index("rework_tickets_order_door_id_idx").on(table.orderDoorId),
    responsibleTeamIdx: index("rework_tickets_responsible_team_idx").on(table.responsibleTeam),
    statusIdx: index("rework_tickets_status_idx").on(table.status),
    orderFk: foreignKey({
      name: "rwk_order_fk",
      columns: [table.orderId],
      foreignColumns: [doorOrders.id],
    }).onDelete("restrict"),
    workOrderFk: foreignKey({
      name: "rwk_work_order_fk",
      columns: [table.workOrderId],
      foreignColumns: [workOrders.id],
    }).onDelete("restrict"),
    qcInspectionFk: foreignKey({
      name: "rwk_qc_inspection_fk",
      columns: [table.qcInspectionId],
      foreignColumns: [qcInspections.id],
    }).onDelete("restrict"),
    orderDoorFk: foreignKey({
      name: "rwk_order_door_fk",
      columns: [table.orderDoorId],
      foreignColumns: [orderDoors.id],
    }).onDelete("restrict"),
    assignedByFk: foreignKey({
      name: "rwk_assigned_by_fk",
      columns: [table.assignedByStaffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete("restrict"),
    verifiedByFk: foreignKey({
      name: "rwk_verified_by_fk",
      columns: [table.verifiedByStaffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete("restrict"),
    verificationQcFk: foreignKey({
      name: "rwk_verification_qc_fk",
      columns: [table.verificationQcInspectionId],
      foreignColumns: [qcInspections.id],
    }).onDelete("restrict"),
  })
);

export type ReworkTicket = typeof reworkTickets.$inferSelect;
export type NewReworkTicket = typeof reworkTickets.$inferInsert;



// ── Factory settings (phase 2) ───────────────────────────────────────────────
// Exactly one row (id = 1). Typed columns, never free JSON. Every decision that
// depends on a setting reads this row on the server at decision time.
export const factorySettings = mysqlTable(
  "factory_settings",
  {
    id: int("id").primaryKey(),
    productionMaterialGate: mysqlEnum("production_material_gate", ["block", "warn", "off"])
      .notNull()
      .default("warn"),
    teamSequence: mysqlEnum("team_sequence", ["strict", "flexible", "free"])
      .notNull()
      .default("flexible"),
    approvalAdvanceGate: mysqlEnum("approval_advance_gate", ["block", "warn"])
      .notNull()
      .default("warn"),
    releaseBeforeFullPayment: mysqlEnum("release_before_full_payment", [
      "forbidden",
      "admin_with_reason",
    ])
      .notNull()
      .default("admin_with_reason"),
    salesPersonVisibility: mysqlEnum("sales_person_visibility", ["own", "all"])
      .notNull()
      .default("own"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    updatedByStaffUserId: int("updated_by_staff_user_id"),
  },
  (table) => ({
    singleRowCk: check("factory_settings_single_row_ck", sql`\`id\` = 1`),
    updatedByFk: foreignKey({
      name: "fs_updated_by_fk",
      columns: [table.updatedByStaffUserId],
      foreignColumns: [staffUsers.id],
    }).onDelete("restrict"),
  })
);

export type FactorySettingsRow = typeof factorySettings.$inferSelect;
