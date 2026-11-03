var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// server/env.ts
import { z } from "zod/v4";
var envSchema = z.object({
  // ── Required ──────────────────────────────────────────────────────────────
  DATABASE_URL: z.string().min(1, "DATABASE_URL \u0645\u0637\u0644\u0648\u0628 \u2014 \u0645\u062B\u0627\u0644: mysql://user:pass@host:3306/dbname"),
  // ── Admin auth: يجب وجود واحد على الأقل ──────────────────────────────────
  ADMIN_PASSWORD_HASH: z.string().optional(),
  ADMIN_INTERNAL_KEY: z.string().optional(),
  // ── Optional: SMTP ────────────────────────────────────────────────────────
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().optional().refine((v) => !v || !isNaN(Number(v)), {
    message: "SMTP_PORT \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645\u0627\u064B"
  }),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  // ── Optional: Manus Forge (notifications + LLM) ───────────────────────────
  BUILT_IN_FORGE_API_URL: z.url().optional().or(z.literal("")).or(z.undefined()),
  BUILT_IN_FORGE_API_KEY: z.string().optional(),
  OWNER_OPEN_ID: z.string().optional(),
  OWNER_NAME: z.string().optional(),
  // ── Optional: CORS ────────────────────────────────────────────────────────
  ALLOWED_ORIGIN: z.string().optional(),
  // ── Optional: Runtime ─────────────────────────────────────────────────────
  PORT: z.string().optional().refine((v) => !v || !isNaN(Number(v)), {
    message: "PORT \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0631\u0642\u0645\u0627\u064B"
  }),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development")
});
function validate() {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  \u2022 ${i.path.join(".")}: ${i.message}`).join("\n");
    console.error(`
\u274C [env] \u0645\u062A\u063A\u064A\u0631\u0627\u062A \u0627\u0644\u0628\u064A\u0626\u0629 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u0629:
${issues}
`);
    process.exit(1);
  }
  const env2 = result.data;
  if (!env2.ADMIN_PASSWORD_HASH && !env2.ADMIN_INTERNAL_KEY) {
    console.error(
      `
\u274C [env] \u064A\u062C\u0628 \u062A\u0639\u064A\u064A\u0646 ADMIN_PASSWORD_HASH (bcrypt) \u0623\u0648 ADMIN_INTERNAL_KEY
  \u0644\u062A\u0648\u0644\u064A\u062F hash: node -e "require('bcryptjs').hash('\u0643\u0644\u0645\u0629_\u0627\u0644\u0645\u0631\u0648\u0631',12).then(h=>console.log(h))"
`
    );
    process.exit(1);
  }
  if (!env2.ADMIN_PASSWORD_HASH && env2.ADMIN_INTERNAL_KEY) {
    console.warn(
      "\u26A0\uFE0F  [env] ADMIN_INTERNAL_KEY \u0645\u064F\u0633\u062A\u062E\u062F\u0645 \u0643\u0646\u0635 \u0639\u0627\u062F\u064A. \u064A\u064F\u0646\u0635\u062D \u0628\u0627\u0633\u062A\u0628\u062F\u0627\u0644\u0647 \u0628\u0640 ADMIN_PASSWORD_HASH (bcrypt) \u0644\u0644\u0623\u0645\u0627\u0646 \u0627\u0644\u0623\u0645\u062B\u0644."
    );
  }
  const smtpFields = [env2.SMTP_HOST, env2.SMTP_USER, env2.SMTP_PASS];
  const smtpFilled = smtpFields.filter(Boolean).length;
  if (smtpFilled > 0 && smtpFilled < 3) {
    console.warn(
      "\u26A0\uFE0F  [env] \u0625\u0639\u062F\u0627\u062F\u0627\u062A SMTP \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u0629 \u2014 \u064A\u062C\u0628 \u062A\u0639\u064A\u064A\u0646 SMTP_HOST \u0648 SMTP_USER \u0648 SMTP_PASS \u0645\u0639\u0627\u064B \u0644\u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u0628\u0631\u064A\u062F."
    );
  }
  if (env2.BUILT_IN_FORGE_API_URL && !env2.BUILT_IN_FORGE_API_KEY || !env2.BUILT_IN_FORGE_API_URL && env2.BUILT_IN_FORGE_API_KEY) {
    console.warn(
      "\u26A0\uFE0F  [env] BUILT_IN_FORGE_API_URL \u0648 BUILT_IN_FORGE_API_KEY \u064A\u062C\u0628 \u062A\u0639\u064A\u064A\u0646\u0647\u0645\u0627 \u0645\u0639\u0627\u064B."
    );
  }
  if (env2.NODE_ENV === "production" && !env2.ALLOWED_ORIGIN) {
    console.warn(
      "\u26A0\uFE0F  [env] ALLOWED_ORIGIN \u063A\u064A\u0631 \u0645\u064F\u0639\u064A\u064E\u0651\u0646 \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u0625\u0646\u062A\u0627\u062C \u2014 CORS \u0645\u0641\u062A\u0648\u062D \u0644\u062C\u0645\u064A\u0639 \u0627\u0644\u0623\u0635\u0648\u0644."
    );
  }
  return env2;
}
var env = validate();

// server/index.ts
import express from "express";
import { createServer } from "http";
import path2 from "path";
import fs2 from "fs";
import { fileURLToPath } from "url";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";

// server/routers.ts
import { TRPCError as TRPCError28 } from "@trpc/server";
import { z as z37 } from "zod/v4";

// server/db.ts
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";

// drizzle/schema.ts
var schema_exports = {};
__export(schema_exports, {
  accounts: () => accounts,
  adminSessions: () => adminSessions,
  advancePolicies: () => advancePolicies,
  auditEvents: () => auditEvents,
  bom: () => bom,
  bomHistory: () => bomHistory,
  bomItems: () => bomItems,
  bomLineages: () => bomLineages,
  bomRuleSets: () => bomRuleSets,
  bomRules: () => bomRules,
  bomSnapshotLines: () => bomSnapshotLines,
  bomSnapshots: () => bomSnapshots,
  commercialReleases: () => commercialReleases,
  complaintMessages: () => complaintMessages,
  complaints: () => complaints,
  decisionLog: () => decisionLog,
  deliveries: () => deliveries,
  deliveryDoors: () => deliveryDoors,
  distributorOrders: () => distributorOrders,
  distributorPaymentMethodEnum: () => distributorPaymentMethodEnum,
  distributorPaymentStatusEnum: () => distributorPaymentStatusEnum,
  distributorPayments: () => distributorPayments,
  distributorSessions: () => distributorSessions,
  distributors: () => distributors,
  doorOrders: () => doorOrders,
  inventoryItems: () => inventoryItems,
  inventoryTransactions: () => inventoryTransactions,
  journalEntries: () => journalEntries,
  journalLines: () => journalLines,
  materialIssueLines: () => materialIssueLines,
  materialIssues: () => materialIssues,
  materialReleases: () => materialReleases,
  orderDoors: () => orderDoors,
  orderNumberCounters: () => orderNumberCounters,
  orderPayments: () => orderPayments,
  packingOrders: () => packingOrders,
  postOrderReviews: () => postOrderReviews,
  productOptions: () => productOptions,
  productionLines: () => productionLines,
  products: () => products,
  purchaseInvoices: () => purchaseInvoices,
  purchaseOrders: () => purchaseOrders,
  qcInspections: () => qcInspections,
  reservationLines: () => reservationLines,
  reworkTickets: () => reworkTickets,
  rfqComments: () => rfqComments,
  rfqInvitations: () => rfqInvitations,
  rfqs: () => rfqs,
  staffSessions: () => staffSessions,
  staffUserRoles: () => staffUserRoles,
  staffUsers: () => staffUsers,
  summaryRecipients: () => summaryRecipients,
  summarySchedule: () => summarySchedule,
  summarySendHistory: () => summarySendHistory,
  supplierQuotes: () => supplierQuotes,
  supplierSessions: () => supplierSessions,
  suppliers: () => suppliers,
  taxInvoices: () => taxInvoices,
  userSessions: () => userSessions,
  users: () => users,
  workOrders: () => workOrders,
  zatcaSettings: () => zatcaSettings
});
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
  check
} from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";
var doorOrders = mysqlTable("door_orders", {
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
    "cancelled"
  ]).notNull().default("new"),
  // ── حقول سير العمل التفصيلية (15 مرحلة) ──
  workflowStage: varchar("workflow_stage", { length: 50 }).default("po_review"),
  workflowStagesData: json("workflow_stages_data"),
  // Record<WorkflowStage, {status, completedAt?, notes?, assignee?}>
  priority: mysqlEnum("priority", ["normal", "urgent", "vip"]).default(
    "normal"
  ),
  expectedDelivery: bigint("expected_delivery", { mode: "number" }),
  totalDoors: int("total_doors").default(1),
  paymentStatus: mysqlEnum("payment_status_order", [
    "unpaid",
    "partial",
    "paid"
  ]).notNull().default("unpaid"),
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
    "cancelled"
  ]),
  /** Dormant material-flow state. Existing rows default to not_started. */
  materialState: mysqlEnum("material_state", [
    "not_started",
    "pending_materials",
    "partially_reserved",
    "fully_reserved",
    "released"
  ]).notNull().default("not_started"),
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
    onDelete: "restrict"
  }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
}, (table) => ({
  approvedBomRuleSetIdx: index("door_orders_approved_bom_rule_set_idx").on(
    table.approvedBomRuleSetId
  )
}));
var suppliers = mysqlTable("suppliers", {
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
  categories: json("categories"),
  // ["wood", "hardware", "glass", ...]
  // بيانات الحساب
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  status: mysqlEnum("status", ["pending", "active", "suspended"]).notNull().default("pending"),
  // تقييم المورد (يُحسب تلقائياً)
  rating: float("rating").default(0),
  totalQuotes: int("total_quotes").default(0),
  wonQuotes: int("won_quotes").default(0),
  // ملاحظات الإدارة
  adminNotes: text("admin_notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var rfqs = mysqlTable("rfqs", {
  id: int("id").primaryKey().autoincrement(),
  rfqNumber: varchar("rfq_number", { length: 50 }).notNull().unique(),
  // RFQ-2024-001
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  // المواد/الخدمات المطلوبة (JSON array)
  items: json("items").notNull(),
  // [{ name, description, qty, unit, specs }]
  // شروط العرض
  currency: varchar("currency", { length: 10 }).default("SAR"),
  deliveryLocation: varchar("delivery_location", { length: 255 }),
  deliveryDays: int("delivery_days"),
  // المدة المطلوبة بالأيام
  paymentTerms: varchar("payment_terms", { length: 255 }),
  // "30 days net"
  warrantyMonths: int("warranty_months"),
  // مواعيد
  submissionDeadline: bigint("submission_deadline", {
    mode: "number"
  }).notNull(),
  // حالة الطلب
  status: mysqlEnum("status", [
    "draft",
    // مسودة
    "published",
    // منشور - تم إرسال الدعوات
    "closed",
    // مغلق - انتهى موعد التقديم
    "evaluated",
    // تم التقييم
    "awarded",
    // تم الترسية
    "cancelled"
    // ملغي
  ]).notNull().default("draft"),
  // نتيجة الترسية
  awardedSupplierId: int("awarded_supplier_id"),
  awardedAt: bigint("awarded_at", { mode: "number" }),
  awardNotes: text("award_notes"),
  // تقييم الذكاء الاصطناعي (JSON)
  aiEvaluation: json("ai_evaluation"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var rfqInvitations = mysqlTable("rfq_invitations", {
  id: int("id").primaryKey().autoincrement(),
  rfqId: int("rfq_id").notNull(),
  supplierId: int("supplier_id").notNull(),
  status: mysqlEnum("status", [
    "sent",
    // تم الإرسال
    "viewed",
    // شاهد المورد الدعوة
    "accepted",
    // قبل المشاركة
    "declined",
    // رفض المشاركة
    "submitted"
    // قدّم عرضاً
  ]).notNull().default("sent"),
  sentAt: bigint("sent_at", { mode: "number" }).notNull(),
  viewedAt: bigint("viewed_at", { mode: "number" }),
  respondedAt: bigint("responded_at", { mode: "number" }),
  declineReason: text("decline_reason")
});
var supplierQuotes = mysqlTable("supplier_quotes", {
  id: int("id").primaryKey().autoincrement(),
  rfqId: int("rfq_id").notNull(),
  supplierId: int("supplier_id").notNull(),
  invitationId: int("invitation_id"),
  // بيانات العرض
  quoteNumber: varchar("quote_number", { length: 50 }),
  totalPrice: float("total_price").notNull(),
  currency: varchar("currency", { length: 10 }).default("SAR"),
  // بنود العرض (JSON - مطابقة لـ rfq.items مع الأسعار)
  lineItems: json("line_items").notNull(),
  // [{ itemIndex, unitPrice, totalPrice, notes }]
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
    "submitted",
    // مقدم
    "under_review",
    // قيد المراجعة
    "shortlisted",
    // في القائمة المختصرة
    "awarded",
    // فاز بالترسية
    "rejected"
    // مرفوض
  ]).notNull().default("submitted"),
  // تقييم الذكاء الاصطناعي
  aiScore: float("ai_score"),
  // 0-100
  aiScoreBreakdown: json("ai_score_breakdown"),
  // { price, delivery, payment, warranty, risk, history }
  aiRecommendation: text("ai_recommendation"),
  // تقييم يدوي من الإدارة
  adminScore: float("admin_score"),
  adminNotes: text("admin_notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var purchaseOrders = mysqlTable("purchase_orders", {
  id: int("id").primaryKey().autoincrement(),
  poNumber: varchar("po_number", { length: 50 }).notNull().unique(),
  // PO-2024-001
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
    "issued",
    // صادر
    "confirmed",
    // مؤكد من المورد
    "in_progress",
    // جاري التنفيذ
    "delivered",
    // تم التسليم
    "invoiced",
    // صدرت فاتورة
    "paid",
    // تم الدفع
    "cancelled"
    // ملغي
  ]).notNull().default("issued"),
  notes: text("notes"),
  issuedAt: bigint("issued_at", { mode: "number" }).notNull(),
  confirmedAt: bigint("confirmed_at", { mode: "number" }),
  deliveredAt: bigint("delivered_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var supplierSessions = mysqlTable("supplier_sessions", {
  id: int("id").primaryKey().autoincrement(),
  supplierId: int("supplier_id").notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull()
});
var rfqComments = mysqlTable("rfq_comments", {
  id: int("id").primaryKey().autoincrement(),
  rfqId: int("rfq_id").notNull(),
  authorType: mysqlEnum("author_type", ["admin", "supplier"]).notNull(),
  authorId: int("author_id").notNull(),
  // supplier_id أو 0 للإدارة
  authorName: varchar("author_name", { length: 100 }).notNull(),
  content: text("content").notNull(),
  isInternal: tinyint("is_internal").notNull().default(0),
  // 1 = داخلي للإدارة فقط
  parentId: int("parent_id"),
  // للردود المتداخلة
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var productOptions = mysqlTable("product_options", {
  id: int("id").autoincrement().primaryKey(),
  sectionsJson: text("sections_json").notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  updatedBy: varchar("updated_by", { length: 100 }).default("admin")
});
var distributorOrders = mysqlTable("distributor_orders", {
  id: int("id").autoincrement().primaryKey(),
  orderNumber: varchar("order_number", { length: 50 }).notNull(),
  distributorId: varchar("distributor_id", { length: 100 }).notNull(),
  distributorName: varchar("distributor_name", { length: 200 }).notNull(),
  distributorCompany: varchar("distributor_company", { length: 200 }),
  orderType: mysqlEnum("order_type", [
    "purchase_order",
    "rfq",
    "sample_request"
  ]).notNull().default("purchase_order"),
  items: text("items").notNull(),
  // JSON array of configured items
  totalAmount: float("total_amount").default(0),
  status: mysqlEnum("status", [
    "draft",
    "pending",
    "confirmed",
    "manufacturing",
    "shipped",
    "delivered",
    "cancelled"
  ]).notNull().default("pending"),
  paymentStatus: mysqlEnum("payment_status", ["unpaid", "partial", "paid"]).notNull().default("unpaid"),
  notes: text("notes"),
  source: mysqlEnum("source", ["manual", "excel_upload", "api"]).notNull().default("manual"),
  excelFileName: varchar("excel_file_name", { length: 255 }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var distributorPaymentMethodEnum = mysqlEnum("method", [
  "cash",
  "bank_transfer",
  "cheque",
  "card",
  "other"
]);
var distributorPaymentStatusEnum = mysqlEnum("status", [
  "confirmed",
  "pending",
  "cancelled"
]);
var distributorPayments = mysqlTable("distributor_payments", {
  id: int("id").primaryKey().autoincrement(),
  distributorId: int("distributor_id").notNull(),
  orderNumber: varchar("order_number", { length: 50 }),
  amount: float("amount").notNull(),
  method: mysqlEnum("method", [
    "cash",
    "bank_transfer",
    "cheque",
    "card",
    "other"
  ]).notNull().default("bank_transfer"),
  reference: varchar("reference", { length: 191 }),
  note: text("note"),
  paymentDate: timestamp("payment_date").notNull().defaultNow(),
  status: mysqlEnum("status", [
    "confirmed",
    "pending",
    "cancelled"
  ]).notNull().default("confirmed"),
  journalEntryId: int("journal_entry_id"),
  createdAt: timestamp("created_at").notNull().defaultNow()
});
var taxInvoices = mysqlTable("tax_invoices", {
  id: int("id").autoincrement().primaryKey(),
  // معرّفات الفاتورة
  uuid: varchar("uuid", { length: 36 }).notNull().unique(),
  // UUID v4
  invoiceNumber: varchar("invoice_number", { length: 50 }).notNull().unique(),
  // INV-2024-000001
  invoiceType: mysqlEnum("invoice_type", ["standard", "simplified"]).notNull().default("simplified"),
  // BT-3: 388 = Tax Invoice (all types), 381 = Credit Note, 383 = Debit Note
  invoiceTypeCode: varchar("invoice_type_code", { length: 10 }).notNull().default("388"),
  // KSA-2: 010000 = Standard (B2B), 020000 = Simplified (B2C)
  invoiceSubTypeCode: varchar("invoice_sub_type_code", { length: 10 }).notNull().default("020000"),
  // ZATCA Phase 2: hash of the previous invoice (chain integrity)
  previousInvoiceHash: varchar("previous_invoice_hash", { length: 64 }),
  previousInvoiceNumber: varchar("previous_invoice_number", { length: 50 }),
  // تاريخ ووقت الإصدار (UTC)
  issueDate: varchar("issue_date", { length: 10 }).notNull(),
  // YYYY-MM-DD
  issueTime: varchar("issue_time", { length: 8 }).notNull(),
  // HH:MM:SS
  // بيانات البائع (سنديان)
  sellerName: varchar("seller_name", { length: 255 }).notNull(),
  sellerVatNumber: varchar("seller_vat_number", { length: 15 }).notNull(),
  sellerCrNumber: varchar("seller_cr_number", { length: 20 }),
  sellerAddress: text("seller_address"),
  sellerCity: varchar("seller_city", { length: 100 }),
  sellerPostalCode: varchar("seller_postal_code", { length: 10 }),
  // بيانات المشتري
  buyerName: varchar("buyer_name", { length: 255 }).notNull(),
  buyerVatNumber: varchar("buyer_vat_number", { length: 15 }),
  // إلزامي للفاتورة القياسية
  buyerCrNumber: varchar("buyer_cr_number", { length: 20 }),
  buyerAddress: text("buyer_address"),
  buyerPhone: varchar("buyer_phone", { length: 50 }),
  buyerEmail: varchar("buyer_email", { length: 255 }),
  // بنود الفاتورة (JSON)
  lineItems: json("line_items").notNull(),
  // [{ description, qty, unitPrice, vatRate, vatAmount, lineTotal }]
  // الإجماليات (بالهللة - أعداد صحيحة لتفادي أخطاء الفاصلة العشرية)
  subtotalHalala: int("subtotal_halala").notNull().default(0),
  // المبلغ بدون ضريبة
  vatAmountHalala: int("vat_amount_halala").notNull().default(0),
  // مبلغ الضريبة
  totalHalala: int("total_halala").notNull().default(0),
  // الإجمالي الكلي
  vatRate: float("vat_rate").notNull().default(15),
  // نسبة الضريبة %
  // QR Code (Base64 TLV encoded)
  qrCodeData: text("qr_code_data"),
  // Base64 TLV string
  invoiceHash: varchar("invoice_hash", { length: 64 }),
  // SHA-256 hash
  // حالة الفاتورة
  status: mysqlEnum("status", ["draft", "issued", "paid", "cancelled"]).notNull().default("draft"),
  paymentStatus: mysqlEnum("payment_status", ["unpaid", "partial", "paid"]).notNull().default("unpaid"),
  // مرجع الطلب الأصلي (اختياري)
  sourceType: mysqlEnum("source_type", [
    "door_order",
    "distributor_order",
    "manual"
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
    "error"
  ]).default("pending"),
  zatcaSubmittedAt: bigint("zatca_submitted_at", { mode: "number" }),
  // timestamp الإرسال
  zatcaResponseCode: varchar("zatca_response_code", { length: 10 }),
  // HTTP status: 200, 400...
  zatcaWarnings: text("zatca_warnings"),
  // JSON array of warning strings from ZATCA
  zatcaInvoiceXml: longtext("zatca_invoice_xml"),
  // UBL 2.1 XML المُرسل للأرشفة
  notes: text("notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var zatcaSettings = mysqlTable("zatca_settings", {
  id: int("id").autoincrement().primaryKey(),
  sellerName: varchar("seller_name", { length: 255 }).notNull().default("\u0633\u0646\u062F\u064A\u0627\u0646 \u0644\u0644\u0623\u0628\u0648\u0627\u0628 \u0627\u0644\u062E\u0634\u0628\u064A\u0629"),
  sellerNameEn: varchar("seller_name_en", { length: 255 }).default(
    "Sindian Wooden Doors"
  ),
  vatNumber: varchar("vat_number", { length: 15 }).notNull().default("300000000000003"),
  crNumber: varchar("cr_number", { length: 20 }).default("1234567890"),
  address: text("address"),
  city: varchar("city", { length: 100 }).default("\u0627\u0644\u0631\u064A\u0627\u0636"),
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
    "production"
  ]).default("sandbox"),
  zatcaCsid: text("zatca_csid"),
  // Cryptographic Stamp ID (CSID) المُصدر من ZATCA
  zatcaCsidSecret: text("zatca_csid_secret"),
  // CSID Secret / Private Key
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var users = mysqlTable("users", {
  id: int("id").primaryKey().autoincrement(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  phone: varchar("phone", { length: 50 }).notNull(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  wishlistIds: json("wishlist_ids").$type().default([]),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var userSessions = mysqlTable("user_sessions", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull()
});
var adminSessions = mysqlTable("admin_sessions", {
  id: int("id").primaryKey().autoincrement(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull()
});
var staffUsers = mysqlTable("staff_users", {
  id: int("id").primaryKey().autoincrement(),
  name: varchar("name", { length: 255 }).notNull(),
  loginName: varchar("login_name", { length: 100 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var staffUserRoles = mysqlTable(
  "staff_user_roles",
  {
    id: int("id").primaryKey().autoincrement(),
    userId: int("user_id").notNull().references(() => staffUsers.id, { onDelete: "restrict" }),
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
      "packing"
    ]).notNull()
  },
  (table) => ({
    userIdIdx: index("user_id_idx").on(table.userId),
    userIdRoleUnique: unique("staff_user_roles_user_id_role_unique").on(
      table.userId,
      table.role
    )
  })
);
var staffSessions = mysqlTable(
  "staff_sessions",
  {
    id: int("id").primaryKey().autoincrement(),
    userId: int("user_id").notNull().references(() => staffUsers.id, { onDelete: "restrict" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    revokedAt: bigint("revoked_at", { mode: "number" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    userIdIdx: index("user_id_idx").on(table.userId),
    expiresAtIdx: index("expires_at_idx").on(table.expiresAt)
  })
);
var auditEvents = mysqlTable(
  "audit_events",
  {
    id: int("id").primaryKey().autoincrement(),
    eventType: varchar("event_type", { length: 100 }).notNull(),
    entityType: varchar("entity_type", { length: 64 }).notNull(),
    entityId: int("entity_id").notNull(),
    canonicalNumber: varchar("canonical_number", { length: 32 }),
    /** NULL means the event was produced by the system, not a staff session. */
    actorStaffUserId: int("actor_staff_user_id").references(() => staffUsers.id, {
      onDelete: "restrict"
    }),
    occurredAt: bigint("occurred_at", { mode: "number" }).notNull(),
    beforeJson: json("before_json"),
    afterJson: json("after_json")
  },
  (table) => ({
    entityIdx: index("entity_type_entity_id_idx").on(table.entityType, table.entityId),
    canonicalNumberIdx: index("canonical_number_idx").on(table.canonicalNumber),
    actorStaffUserIdIdx: index("actor_staff_user_id_idx").on(table.actorStaffUserId),
    occurredAtIdx: index("occurred_at_idx").on(table.occurredAt)
  })
);
var orderNumberCounters = mysqlTable("order_number_counters", {
  year: int("year").primaryKey(),
  lastValue: int("last_value").notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var advancePolicies = mysqlTable(
  "advance_policies",
  {
    id: int("id").primaryKey().autoincrement(),
    requiredAdvanceBps: int("required_advance_bps").notNull(),
    publishedByStaffUserId: int("published_by_staff_user_id").notNull().references(() => staffUsers.id, { onDelete: "restrict" }),
    publishedAt: bigint("published_at", { mode: "number" }).notNull(),
    supersededAt: bigint("superseded_at", { mode: "number" }),
    /** 1 while this version is current. NULL after it is superseded. Never 0. */
    isCurrent: tinyint("is_current")
  },
  (table) => ({
    oneCurrentUnique: unique("advance_policies_one_current_uq").on(table.isCurrent),
    publishedByIdx: index("advance_policies_published_by_idx").on(table.publishedByStaffUserId)
  })
);
var orderPayments = mysqlTable(
  "order_payments",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id").notNull().references(() => doorOrders.id, { onDelete: "restrict" }),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    reference: varchar("reference", { length: 128 }),
    idempotencyKey: varchar("idempotency_key", { length: 64 }),
    recordedByStaffUserId: int("recorded_by_staff_user_id").notNull().references(() => staffUsers.id, { onDelete: "restrict" }),
    receivedAt: bigint("received_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    doorOrderIdx: index("order_payments_door_order_idx").on(table.doorOrderId),
    recordedByIdx: index("order_payments_recorded_by_idx").on(table.recordedByStaffUserId),
    idempotencyKeyUq: unique("order_payments_idempotency_key_uq").on(table.idempotencyKey)
  })
);
var inventoryItems = mysqlTable("inventory_items", {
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
    "chemical"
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
  lastReceived: varchar("last_received", { length: 10 }),
  // YYYY-MM-DD
  lastConsumed: varchar("last_consumed", { length: 10 }),
  // YYYY-MM-DD
  notes: text("notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var inventoryTransactions = mysqlTable(
  "inventory_transactions",
  {
    id: int("id").primaryKey().autoincrement(),
    itemId: int("item_id").notNull(),
    type: mysqlEnum("type", [
      "receive",
      "consume",
      "adjust",
      "return",
      "transfer"
    ]).notNull(),
    quantity: int("quantity").notNull(),
    balanceBefore: int("balance_before").notNull(),
    balanceAfter: int("balance_after").notNull(),
    reference: varchar("reference", { length: 255 }).notNull().default(""),
    note: text("note"),
    performedBy: varchar("performed_by", { length: 255 }).notNull().default(""),
    /** Authenticated staff actor. NULL for historical rows created before attribution. */
    staffUserId: int("staff_user_id").references(() => staffUsers.id, {
      onDelete: "restrict"
    }),
    date: varchar("date", { length: 10 }).notNull(),
    // YYYY-MM-DD
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    staffUserIdIdx: index("staff_user_id_idx").on(table.staffUserId)
  })
);
var distributors = mysqlTable("distributors", {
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
    "rejected"
  ]).notNull().default("pending"),
  tier: mysqlEnum("tier", ["bronze", "silver", "gold", "platinum"]).notNull().default("bronze"),
  joinDate: varchar("join_date", { length: 10 }).notNull(),
  contractStart: varchar("contract_start", { length: 10 }),
  contractEnd: varchar("contract_end", { length: 10 }),
  creditLimit: int("credit_limit").default(5e4),
  discountRate: int("discount_rate").default(5),
  totalOrders: int("total_orders").notNull().default(0),
  totalRevenue: float("total_revenue").notNull().default(0),
  avgRating: float("avg_rating").notNull().default(0),
  pendingOrders: int("pending_orders").notNull().default(0),
  openComplaints: int("open_complaints").notNull().default(0),
  notes: text("notes"),
  adminNotes: text("admin_notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var distributorSessions = mysqlTable("distributor_sessions", {
  id: int("id").primaryKey().autoincrement(),
  distributorId: int("distributor_id").notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull()
});
var complaints = mysqlTable("complaints", {
  id: int("id").primaryKey().autoincrement(),
  ticketNumber: varchar("ticket_number", { length: 50 }).notNull().unique(),
  // TKT-2026-0001
  distributorId: int("distributor_id"),
  // null = ???? ?????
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
    "other"
  ]).notNull(),
  status: mysqlEnum("complaint_status", [
    "open",
    "under_review",
    "resolved",
    "rejected",
    "return_pending"
  ]).notNull().default("open"),
  description: text("description").notNull(),
  images: json("images").$type().notNull().default([]),
  satisfactionRating: int("satisfaction_rating"),
  resolvedAt: bigint("resolved_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var complaintMessages = mysqlTable("complaint_messages", {
  id: int("id").primaryKey().autoincrement(),
  complaintId: int("complaint_id").notNull(),
  from: mysqlEnum("msg_from", ["admin", "distributor"]).notNull(),
  text: text("text").notNull(),
  date: varchar("date", { length: 10 }).notNull(),
  // YYYY-MM-DD
  createdAt: bigint("created_at", { mode: "number" }).notNull()
});
var qcInspections = mysqlTable("qc_inspections", {
  id: int("id").primaryKey().autoincrement(),
  orderNumber: varchar("order_number", { length: 50 }).notNull(),
  orderSource: mysqlEnum("qc_order_source", [
    "door_order",
    "distributor_order",
    "manual"
  ]).notNull().default("manual"),
  sourceId: int("source_id"),
  distributorName: varchar("distributor_name", { length: 255 }).notNull(),
  totalDoors: int("total_doors").notNull().default(1),
  qcType: mysqlEnum("qc_type", ["incoming", "final", "po_matching"]).notNull(),
  result: mysqlEnum("qc_result", ["pass", "fail", "pending"]).notNull().default("pending"),
  inspector: varchar("inspector", { length: 255 }).notNull().default(""),
  checkItems: json("check_items"),
  // { color: true/false/null, ... }
  issues: json("issues"),
  // string[]
  photos: int("photos").notNull().default(0),
  notes: text("notes"),
  inspectedAt: bigint("inspected_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var packingOrders = mysqlTable("packing_orders", {
  id: int("id").primaryKey().autoincrement(),
  orderNumber: varchar("order_number", { length: 50 }).notNull(),
  distributorName: varchar("distributor_name", { length: 255 }).notNull(),
  totalDoors: int("total_doors").notNull().default(1),
  packingType: varchar("packing_type", { length: 50 }).notNull().default("\u0645\u062D\u0644\u064A"),
  packingMethod: varchar("packing_method", { length: 50 }).notNull().default("\u0641\u0631\u062F\u064A"),
  packingStatus: mysqlEnum("packing_status", ["pending", "in_progress", "done"]).notNull().default("pending"),
  deliveryDate: varchar("delivery_date", { length: 30 }).notNull().default(""),
  deliveryStatus: mysqlEnum("delivery_status", [
    "pending",
    "in_progress",
    "done"
  ]).notNull().default("pending"),
  accountingStatus: mysqlEnum("accounting_status", [
    "pending",
    "in_progress",
    "done"
  ]).notNull().default("pending"),
  totalValue: int("total_value").notNull().default(0),
  paidAmount: int("paid_amount").notNull().default(0),
  doors: json("doors"),
  // { code, dir, room, packed }[]
  documents: json("documents"),
  // { packingList, invoice, photos, certificate }
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var workOrders = mysqlTable("work_orders", {
  id: int("id").primaryKey().autoincrement(),
  orderId: int("order_id").notNull().references(() => doorOrders.id, { onDelete: "restrict" }),
  woNumber: varchar("wo_number", { length: 50 }).notNull().unique(),
  poNumber: varchar("po_number", { length: 50 }).notNull(),
  distributorName: varchar("distributor_name", { length: 255 }).notNull(),
  distributorPhone: varchar("distributor_phone", { length: 50 }).notNull().default(""),
  issuedAt: bigint("issued_at", { mode: "number" }).notNull(),
  startDate: varchar("start_date", { length: 20 }).notNull(),
  dueDate: varchar("due_date", { length: 20 }).notNull(),
  status: mysqlEnum("wo_status", [
    "draft",
    "issued",
    "in_progress",
    "completed",
    "on_hold",
    "cancelled"
  ]).notNull().default("issued"),
  priority: mysqlEnum("wo_priority", ["normal", "urgent", "vip"]).notNull().default("normal"),
  orderType: mysqlEnum("wo_order_type", ["standard", "custom"]).notNull().default("standard"),
  totalDoors: int("total_doors").notNull().default(1),
  totalValue: float("total_value").notNull().default(0),
  doors: json("doors"),
  // DoorItem[]
  deptTasks: json("dept_tasks"),
  // DeptTask[]
  supervisorName: varchar("supervisor_name", { length: 255 }).notNull().default(""),
  notes: text("notes"),
  progressPercent: int("progress_percent").notNull().default(0),
  cancelReason: text("cancel_reason"),
  cancelledBy: varchar("cancelled_by", { length: 255 }),
  cancelledAt: bigint("cancelled_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
}, (table) => ({
  orderIdIdx: index("order_id_idx").on(table.orderId)
}));
var decisionLog = mysqlTable("decision_log", {
  id: int("id").primaryKey().autoincrement(),
  orderNumber: varchar("order_number", { length: 50 }).notNull(),
  distributor: varchar("distributor", { length: 255 }).notNull(),
  company: varchar("company", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }).notNull().default(""),
  orderTotal: int("order_total").notNull().default(0),
  decision: mysqlEnum("dl_decision", [
    "approved",
    "rejected",
    "revision_requested"
  ]).notNull(),
  reason: text("reason"),
  decidedBy: varchar("decided_by", { length: 255 }).notNull(),
  decidedAt: varchar("decided_at", { length: 30 }).notNull(),
  responseTime: int("response_time").notNull().default(0),
  items: json("items"),
  notified: boolean("notified").notNull().default(false),
  followUp: text("follow_up"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var postOrderReviews = mysqlTable("post_order_reviews", {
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
  status: mysqlEnum("por_status", ["pending_review", "reviewed", "closed"]).notNull().default("pending_review"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var summaryRecipients = mysqlTable("summary_recipients", {
  id: int("id").primaryKey().autoincrement(),
  name: varchar("name", { length: 255 }).notNull(),
  role: varchar("role", { length: 255 }).notNull().default(""),
  phone: varchar("phone", { length: 50 }).notNull().default(""),
  email: varchar("email", { length: 255 }).notNull().default(""),
  channels: json("channels").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var summarySchedule = mysqlTable("summary_schedule", {
  id: int("id").primaryKey().autoincrement(),
  sendTime: varchar("send_time", { length: 5 }).notNull().default("20:00"),
  activeDays: json("active_days").notNull(),
  enabledSections: json("enabled_sections").notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var summarySendHistory = mysqlTable("summary_send_history", {
  id: int("id").primaryKey().autoincrement(),
  sentAt: bigint("sent_at", { mode: "number" }).notNull(),
  recipientsCount: int("recipients_count").notNull().default(0),
  channels: varchar("channels", { length: 100 }).notNull().default(""),
  status: mysqlEnum("summary_status", [
    "success",
    "partial",
    "skipped",
    "failed"
  ]).notNull().default("success"),
  snapshotStats: json("snapshot_stats"),
  createdAt: bigint("created_at", { mode: "number" }).notNull()
});
var accounts = mysqlTable("accounts", {
  id: int("id").primaryKey().autoincrement(),
  code: varchar("code", { length: 10 }).notNull().unique(),
  // e.g. "1120"
  name: varchar("name", { length: 255 }).notNull(),
  // Arabic
  nameEn: varchar("name_en", { length: 255 }).notNull().default(""),
  type: mysqlEnum("account_type", [
    "asset",
    "liability",
    "equity",
    "revenue",
    "expense"
  ]).notNull(),
  normalBalance: mysqlEnum("normal_balance", ["debit", "credit"]).notNull(),
  parentCode: varchar("parent_code", { length: 10 }),
  isSystem: boolean("is_system").notNull().default(false),
  // cannot be deleted
  isActive: boolean("is_active").notNull().default(true),
  createdAt: bigint("created_at", { mode: "number" }).notNull()
});
var journalEntries = mysqlTable("journal_entries", {
  id: int("id").primaryKey().autoincrement(),
  entryNumber: varchar("entry_number", { length: 30 }).notNull().unique(),
  // JE-2026-000001
  entryDate: varchar("entry_date", { length: 10 }).notNull(),
  // YYYY-MM-DD
  description: varchar("description", { length: 500 }).notNull(),
  sourceType: mysqlEnum("je_source_type", [
    "invoice",
    "payment",
    "manual",
    "vat_settlement"
  ]).notNull().default("manual"),
  sourceId: int("source_id"),
  // references tax_invoices.id or other
  totalDebitHalala: int("total_debit_halala").notNull().default(0),
  totalCreditHalala: int("total_credit_halala").notNull().default(0),
  isPosted: boolean("is_posted").notNull().default(true),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var journalLines = mysqlTable("journal_lines", {
  id: int("id").primaryKey().autoincrement(),
  journalEntryId: int("journal_entry_id").notNull(),
  accountCode: varchar("account_code", { length: 10 }).notNull(),
  accountName: varchar("account_name", { length: 255 }).notNull(),
  // denormalised
  debitHalala: int("debit_halala").notNull().default(0),
  creditHalala: int("credit_halala").notNull().default(0),
  description: varchar("line_description", { length: 500 }).default(""),
  sequence: int("sequence").notNull().default(1)
});
var purchaseInvoices = mysqlTable("purchase_invoices", {
  id: int("id").primaryKey().autoincrement(),
  invoiceNumber: varchar("invoice_number", { length: 100 }).notNull(),
  // رقم فاتورة المورّد
  supplierName: varchar("supplier_name", { length: 255 }).notNull(),
  supplierVatNumber: varchar("supplier_vat_number", { length: 15 }),
  issueDate: varchar("issue_date", { length: 10 }).notNull(),
  // YYYY-MM-DD
  subtotalHalala: int("subtotal_halala").notNull().default(0),
  vatAmountHalala: int("vat_amount_halala").notNull().default(0),
  totalHalala: int("total_halala").notNull().default(0),
  category: mysqlEnum("purchase_category", [
    "materials",
    "equipment",
    "services",
    "utilities",
    "other"
  ]).notNull().default("materials"),
  description: varchar("purchase_desc", { length: 500 }).notNull().default(""),
  paymentStatus: mysqlEnum("purchase_pay_status", ["unpaid", "paid"]).notNull().default("unpaid"),
  notes: text("purchase_notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var products = mysqlTable("products", {
  id: int("id").primaryKey().autoincrement(),
  sku: varchar("sku", { length: 100 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  // Arabic name
  nameEn: varchar("name_en", { length: 255 }).notNull().default(""),
  category: varchar("category", { length: 50 }).notNull(),
  // interior/exterior/fire/acoustic/accessories
  subcategory: varchar("subcategory", { length: 50 }).notNull().default(""),
  woodType: varchar("wood_type", { length: 50 }).notNull().default("oak"),
  status: mysqlEnum("product_status", ["active", "archived"]).notNull().default("active"),
  // ── Pricing (SAR, integers) ──
  basePrice: int("base_price").notNull().default(0),
  // retail SAR
  distributorPrice: int("distributor_price").notNull().default(0),
  // distributor SAR
  tiers: json("tiers"),
  // [{min, max, price, label}]
  // ── Media ──
  image: longtext("image").notNull(),
  images: json("images"),
  // string[]
  // ── Admin catalog fields ──
  sizes: json("sizes"),
  // string[]
  colors: json("colors"),
  // string[]
  stock: int("stock").notNull().default(0),
  // ── Public display ──
  badge: varchar("badge", { length: 100 }).default(""),
  badgeColor: varchar("badge_color", { length: 50 }).default(""),
  features: json("features"),
  // string[]
  description: text("description").notNull().default(""),
  specs: json("specs"),
  // [{label, value}]
  dimensions: varchar("dimensions", { length: 100 }).default(""),
  rating: float("rating").notNull().default(0),
  reviewCount: int("review_count").notNull().default(0),
  inStock: boolean("in_stock").notNull().default(true),
  isNew: boolean("is_new").notNull().default(false),
  isBestseller: boolean("is_bestseller").notNull().default(false),
  isCertified: boolean("is_certified").notNull().default(false),
  tags: json("tags"),
  // string[]
  weight: varchar("weight", { length: 50 }).default(""),
  warranty: varchar("warranty", { length: 100 }).default(""),
  options: json("options"),
  // ProductOption[] for door configurator
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var productionLines = mysqlTable("production_lines", {
  id: int("id").primaryKey().autoincrement(),
  lineId: varchar("line_id", { length: 50 }).notNull().unique(),
  // door_line, frame_line, accessories, qc, packing
  nameAr: varchar("name_ar", { length: 100 }).notNull(),
  nameEn: varchar("name_en", { length: 100 }).notNull().default(""),
  dailyCapacity: int("daily_capacity").notNull().default(20),
  // وحدات/يوم
  workDaysPerWeek: int("work_days_per_week").notNull().default(6),
  shiftHours: int("shift_hours").notNull().default(8),
  isActive: boolean("is_active").notNull().default(true),
  notes: text("notes"),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var bom = mysqlTable("bom", {
  id: int("id").primaryKey().autoincrement(),
  productId: int("product_id").notNull(),
  // references products.id
  version: int("version").notNull().default(1),
  description: text("description"),
  totalCost: float("total_cost").notNull().default(0),
  // Total cost in SAR
  laborCost: float("labor_cost").notNull().default(0),
  // Labor cost in SAR
  wastagePercentage: float("wastage_percentage").notNull().default(5),
  // Wastage percentage (e.g. 5 for 5%)
  status: mysqlEnum("bom_status", ["draft", "active", "archived"]).notNull().default("draft"),
  createdBy: int("created_by"),
  // creator user ID (admin)
  approvedBy: int("approved_by"),
  // approver user ID (admin)
  approvedAt: bigint("approved_at", { mode: "number" }),
  notes: text("notes"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var bomItems = mysqlTable("bom_items", {
  id: int("id").primaryKey().autoincrement(),
  bomId: int("bom_id").notNull(),
  // references bom.id
  itemId: int("item_id").notNull(),
  // references inventory_items.id
  quantity: float("quantity").notNull(),
  // Required quantity of the component
  unitCost: float("unit_cost").notNull(),
  // Component cost per unit in SAR at the time of creation
  totalCost: float("total_cost").notNull(),
  // quantity * unitCost
  notes: text("notes"),
  lineNumber: int("line_number"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull()
});
var bomHistory = mysqlTable("bom_history", {
  id: int("id").primaryKey().autoincrement(),
  bomId: int("bom_id").notNull(),
  // references bom.id
  changeType: mysqlEnum("bom_change_type", ["created", "updated", "approved", "archived"]).notNull(),
  changedBy: int("changed_by").notNull(),
  // user ID (admin)
  oldData: json("old_data"),
  newData: json("new_data"),
  changeReason: text("change_reason"),
  changedAt: bigint("changed_at", { mode: "number" }).notNull()
});
var bomLineages = mysqlTable(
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
    createdByStaffUserId: int("created_by_staff_user_id").notNull().references(() => staffUsers.id, { onDelete: "restrict" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    lineageCodeUnique: unique("bom_lineages_code_uq").on(table.lineageCode),
    scopeKeyUnique: unique("bom_lineages_scope_key_uq").on(table.scopeKey)
  })
);
var bomRuleSets = mysqlTable(
  "bom_rule_sets",
  {
    id: int("id").primaryKey().autoincrement(),
    lineageId: int("lineage_id").notNull().references(() => bomLineages.id, { onDelete: "restrict" }),
    name: varchar("name", { length: 255 }).notNull(),
    version: int("version").notNull(),
    status: mysqlEnum("rule_set_status", ["draft", "published"]).notNull().default("draft"),
    createdByStaffUserId: int("created_by_staff_user_id").notNull().references(() => staffUsers.id, { onDelete: "restrict" }),
    publishedByStaffUserId: int("published_by_staff_user_id").references(() => staffUsers.id, {
      onDelete: "restrict"
    }),
    publishedAt: bigint("published_at", { mode: "number" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull()
  },
  (table) => ({
    lineageVersionUnique: unique("bom_rule_sets_lineage_version_uq").on(
      table.lineageId,
      table.version
    ),
    lineageStatusIdx: index("bom_rule_sets_lineage_status_idx").on(
      table.lineageId,
      table.status
    )
  })
);
var bomRules = mysqlTable(
  "bom_rules",
  {
    id: int("id").primaryKey().autoincrement(),
    ruleSetId: int("rule_set_id").notNull().references(() => bomRuleSets.id, { onDelete: "restrict" }),
    inventoryItemId: int("inventory_item_id").notNull().references(() => inventoryItems.id, { onDelete: "restrict" }),
    sortOrder: int("sort_order").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    kind: mysqlEnum("rule_kind", [
      "fixed_per_order",
      "fixed_per_door",
      "linear_dimension",
      "area_dimensions",
      "when_selection"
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
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    ruleSetSortUnique: unique("bom_rules_set_sort_uq").on(table.ruleSetId, table.sortOrder),
    inventoryItemIdx: index("bom_rules_inventory_item_idx").on(table.inventoryItemId)
  })
);
var bomSnapshots = mysqlTable(
  "bom_snapshots",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id").notNull().references(() => doorOrders.id, { onDelete: "restrict" }),
    canonicalNumber: varchar("canonical_number", { length: 32 }).notNull(),
    ruleSetId: int("rule_set_id").notNull().references(() => bomRuleSets.id, { onDelete: "restrict" }),
    lineageCode: varchar("lineage_code", { length: 64 }).notNull(),
    ruleSetVersion: int("rule_set_version").notNull(),
    createdByStaffUserId: int("created_by_staff_user_id").notNull().references(() => staffUsers.id, { onDelete: "restrict" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    doorOrderUnique: unique("bom_snapshots_door_order_uq").on(table.doorOrderId),
    canonicalNumberIdx: index("bom_snapshots_canonical_number_idx").on(table.canonicalNumber),
    ruleSetIdx: index("bom_snapshots_rule_set_idx").on(table.ruleSetId)
  })
);
var bomSnapshotLines = mysqlTable(
  "bom_snapshot_lines",
  {
    id: int("id").primaryKey().autoincrement(),
    snapshotId: int("snapshot_id").notNull().references(() => bomSnapshots.id, { onDelete: "restrict" }),
    lineNumber: int("line_number").notNull(),
    ruleId: int("rule_id").notNull().references(() => bomRules.id, { onDelete: "restrict" }),
    inventoryItemId: int("inventory_item_id").notNull().references(() => inventoryItems.id, { onDelete: "restrict" }),
    requiredQty: int("required_qty").notNull(),
    /** Counting unit copied from inventory_items.unit at snapshot time. */
    unit: varchar("unit", { length: 50 }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    snapshotLineUnique: unique("bom_snapshot_lines_snapshot_line_uq").on(
      table.snapshotId,
      table.lineNumber
    ),
    inventoryItemIdx: index("bom_snapshot_lines_inventory_item_idx").on(table.inventoryItemId)
  })
);
var reservationLines = mysqlTable(
  "reservation_lines",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id").notNull().references(() => doorOrders.id, { onDelete: "restrict" }),
    bomSnapshotLineId: int("bom_snapshot_line_id").notNull().references(() => bomSnapshotLines.id, { onDelete: "restrict" }),
    inventoryItemId: int("inventory_item_id").notNull().references(() => inventoryItems.id, { onDelete: "restrict" }),
    reservedQty: int("reserved_qty").notNull(),
    status: mysqlEnum("reservation_line_status", ["active", "cancelled", "consumed"]).notNull().default("active"),
    createdByStaffUserId: int("created_by_staff_user_id").notNull().references(() => staffUsers.id, { onDelete: "restrict" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull()
  },
  (table) => ({
    snapshotLineUnique: unique("reservation_lines_snapshot_line_uq").on(table.bomSnapshotLineId),
    itemStatusIdx: index("reservation_lines_item_status_idx").on(table.inventoryItemId, table.status),
    orderIdx: index("reservation_lines_order_idx").on(table.doorOrderId)
  })
);
var materialReleases = mysqlTable(
  "material_releases",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id").notNull(),
    bomSnapshotId: int("bom_snapshot_id").notNull(),
    advancePolicyId: int("advance_policy_id").notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
    releasedByStaffUserId: int("released_by_staff_user_id").notNull(),
    releasedAt: bigint("released_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    doorOrderUnique: unique("material_releases_door_order_uq").on(table.doorOrderId),
    idempotencyUnique: unique("material_releases_idempotency_uq").on(table.idempotencyKey),
    doorOrderFk: foreignKey({
      name: "mr_door_order_fk",
      columns: [table.doorOrderId],
      foreignColumns: [doorOrders.id]
    }).onDelete("restrict"),
    snapshotFk: foreignKey({
      name: "mr_snapshot_fk",
      columns: [table.bomSnapshotId],
      foreignColumns: [bomSnapshots.id]
    }).onDelete("restrict"),
    policyFk: foreignKey({
      name: "mr_advance_policy_fk",
      columns: [table.advancePolicyId],
      foreignColumns: [advancePolicies.id]
    }).onDelete("restrict"),
    releasedByFk: foreignKey({
      name: "mr_released_by_fk",
      columns: [table.releasedByStaffUserId],
      foreignColumns: [staffUsers.id]
    }).onDelete("restrict")
  })
);
var materialIssues = mysqlTable(
  "material_issues",
  {
    id: int("id").primaryKey().autoincrement(),
    materialReleaseId: int("material_release_id").notNull(),
    issuedByStaffUserId: int("issued_by_staff_user_id").notNull(),
    issuedAt: bigint("issued_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    releaseUnique: unique("material_issues_release_uq").on(table.materialReleaseId),
    releaseFk: foreignKey({
      name: "mi_release_fk",
      columns: [table.materialReleaseId],
      foreignColumns: [materialReleases.id]
    }).onDelete("restrict"),
    issuedByFk: foreignKey({
      name: "mi_issued_by_fk",
      columns: [table.issuedByStaffUserId],
      foreignColumns: [staffUsers.id]
    }).onDelete("restrict")
  })
);
var materialIssueLines = mysqlTable(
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
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    reservationUnique: unique("material_issue_lines_reservation_uq").on(table.reservationLineId),
    transactionUnique: unique("material_issue_lines_transaction_uq").on(table.inventoryTransactionId),
    issueIdx: index("material_issue_lines_issue_idx").on(table.materialIssueId),
    issueFk: foreignKey({
      name: "mil_issue_fk",
      columns: [table.materialIssueId],
      foreignColumns: [materialIssues.id]
    }).onDelete("restrict"),
    reservationFk: foreignKey({
      name: "mil_reservation_fk",
      columns: [table.reservationLineId],
      foreignColumns: [reservationLines.id]
    }).onDelete("restrict"),
    snapshotLineFk: foreignKey({
      name: "mil_snapshot_line_fk",
      columns: [table.bomSnapshotLineId],
      foreignColumns: [bomSnapshotLines.id]
    }).onDelete("restrict"),
    itemFk: foreignKey({
      name: "mil_item_fk",
      columns: [table.inventoryItemId],
      foreignColumns: [inventoryItems.id]
    }).onDelete("restrict"),
    transactionFk: foreignKey({
      name: "mil_transaction_fk",
      columns: [table.inventoryTransactionId],
      foreignColumns: [inventoryTransactions.id]
    }).onDelete("restrict")
  })
);
var commercialReleases = mysqlTable(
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
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    doorOrderUnique: unique("commercial_releases_door_order_uq").on(table.doorOrderId),
    idempotencyUnique: unique("commercial_releases_idempotency_uq").on(table.idempotencyKey),
    doorOrderFk: foreignKey({
      name: "cr_door_order_fk",
      columns: [table.doorOrderId],
      foreignColumns: [doorOrders.id]
    }).onDelete("restrict"),
    releasedByFk: foreignKey({
      name: "cr_released_by_fk",
      columns: [table.releasedByStaffUserId],
      foreignColumns: [staffUsers.id]
    }).onDelete("restrict"),
    paidCk: check(
      "commercial_releases_paid_ck",
      sql`${table.acceptedTotalMinor} > 0 AND ${table.paidTotalMinor} >= ${table.acceptedTotalMinor}`
    )
  })
);
var orderDoors = mysqlTable(
  "order_doors",
  {
    id: int("id").primaryKey().autoincrement(),
    orderId: int("order_id").notNull(),
    doorNumber: int("door_number").notNull(),
    doorCode: varchar("door_code", { length: 64 }).notNull(),
    model: varchar("model", { length: 100 }).notNull(),
    width: int("width").notNull(),
    height: int("height").notNull(),
    direction: mysqlEnum("direction", ["right", "left", "universal", "none"]).notNull().default("none"),
    doorColor: varchar("door_color", { length: 100 }),
    frameColor: varchar("frame_color", { length: 100 }),
    frameType: varchar("frame_type", { length: 100 }),
    edgeType: varchar("edge_type", { length: 50 }),
    lockType: varchar("lock_type", { length: 100 }),
    hingeType: varchar("hinge_type", { length: 100 }),
    location: varchar("location", { length: 255 }),
    specialReqs: text("special_reqs"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull()
  },
  (table) => ({
    orderDoorNumberUq: unique("order_doors_order_door_number_uq").on(table.orderId, table.doorNumber),
    doorCodeUq: unique("order_doors_door_code_uq").on(table.doorCode),
    orderIdIdx: index("order_doors_order_id_idx").on(table.orderId),
    orderFk: foreignKey({
      name: "od_order_fk",
      columns: [table.orderId],
      foreignColumns: [doorOrders.id]
    }).onDelete("restrict")
  })
);
var deliveries = mysqlTable(
  "deliveries",
  {
    id: int("id").primaryKey().autoincrement(),
    doorOrderId: int("door_order_id").notNull(),
    commercialReleaseId: int("commercial_release_id").notNull(),
    deliveryNumber: varchar("delivery_number", { length: 64 }).notNull(),
    deliveryType: mysqlEnum("delivery_type", ["partial", "final"]).notNull().default("partial"),
    status: mysqlEnum("status", ["completed", "cancelled"]).notNull().default("completed"),
    deliveredDoorsCount: int("delivered_doors_count").notNull(),
    recipientName: varchar("recipient_name", { length: 255 }).notNull(),
    recipientPhone: varchar("recipient_phone", { length: 50 }).notNull(),
    recipientType: varchar("recipient_type", { length: 50 }).notNull().default("customer"),
    proofOfDeliveryType: varchar("proof_of_delivery_type", { length: 50 }).notNull().default("signature"),
    proofOfDeliveryRef: varchar("proof_of_delivery_ref", { length: 255 }),
    deliveredByStaffUserId: int("delivered_by_staff_user_id").notNull(),
    deliveredAt: bigint("delivered_at", { mode: "number" }).notNull(),
    notes: text("notes"),
    idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull()
  },
  (table) => ({
    deliveryNumberUq: unique("deliveries_delivery_number_uq").on(table.deliveryNumber),
    idempotencyUq: unique("deliveries_idempotency_uq").on(table.idempotencyKey),
    doorOrderIdIdx: index("deliveries_door_order_id_idx").on(table.doorOrderId),
    commercialReleaseIdIdx: index("deliveries_commercial_release_id_idx").on(table.commercialReleaseId),
    doorOrderFk: foreignKey({
      name: "del_door_order_fk",
      columns: [table.doorOrderId],
      foreignColumns: [doorOrders.id]
    }).onDelete("restrict"),
    commercialReleaseFk: foreignKey({
      name: "del_commercial_release_fk",
      columns: [table.commercialReleaseId],
      foreignColumns: [commercialReleases.id]
    }).onDelete("restrict"),
    deliveredByFk: foreignKey({
      name: "del_delivered_by_fk",
      columns: [table.deliveredByStaffUserId],
      foreignColumns: [staffUsers.id]
    }).onDelete("restrict")
  })
);
var deliveryDoors = mysqlTable(
  "delivery_doors",
  {
    id: int("id").primaryKey().autoincrement(),
    deliveryId: int("delivery_id").notNull(),
    doorOrderId: int("door_order_id").notNull(),
    orderDoorId: int("order_door_id").notNull(),
    doorNumber: int("door_number").notNull(),
    doorCode: varchar("door_code", { length: 64 }).notNull(),
    deliveredAt: bigint("delivered_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull()
  },
  (table) => ({
    orderDoorIdUq: unique("delivery_doors_order_door_id_uq").on(table.orderDoorId),
    deliveryIdIdx: index("delivery_doors_delivery_id_idx").on(table.deliveryId),
    doorOrderIdIdx: index("delivery_doors_door_order_id_idx").on(table.doorOrderId),
    deliveryFk: foreignKey({
      name: "dd_delivery_fk",
      columns: [table.deliveryId],
      foreignColumns: [deliveries.id]
    }).onDelete("restrict"),
    doorOrderFk: foreignKey({
      name: "dd_door_order_fk",
      columns: [table.doorOrderId],
      foreignColumns: [doorOrders.id]
    }).onDelete("restrict"),
    orderDoorFk: foreignKey({
      name: "dd_order_door_fk",
      columns: [table.orderDoorId],
      foreignColumns: [orderDoors.id]
    }).onDelete("restrict")
  })
);
var reworkTickets = mysqlTable(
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
      "packing"
    ]).notNull(),
    defectType: varchar("defect_type", { length: 100 }).notNull(),
    defectDescription: text("defect_description").notNull(),
    status: mysqlEnum("status", [
      "assigned",
      "in_progress",
      "completed",
      "verified",
      "cancelled"
    ]).notNull().default("assigned"),
    assignedByStaffUserId: int("assigned_by_staff_user_id").notNull(),
    assignedAt: bigint("assigned_at", { mode: "number" }).notNull(),
    startedAt: bigint("started_at", { mode: "number" }),
    completedAt: bigint("completed_at", { mode: "number" }),
    resolutionNotes: text("resolution_notes"),
    verifiedAt: bigint("verified_at", { mode: "number" }),
    verifiedByStaffUserId: int("verified_by_staff_user_id"),
    verificationQcInspectionId: int("verification_qc_inspection_id"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull()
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
      foreignColumns: [doorOrders.id]
    }).onDelete("restrict"),
    workOrderFk: foreignKey({
      name: "rwk_work_order_fk",
      columns: [table.workOrderId],
      foreignColumns: [workOrders.id]
    }).onDelete("restrict"),
    qcInspectionFk: foreignKey({
      name: "rwk_qc_inspection_fk",
      columns: [table.qcInspectionId],
      foreignColumns: [qcInspections.id]
    }).onDelete("restrict"),
    orderDoorFk: foreignKey({
      name: "rwk_order_door_fk",
      columns: [table.orderDoorId],
      foreignColumns: [orderDoors.id]
    }).onDelete("restrict"),
    assignedByFk: foreignKey({
      name: "rwk_assigned_by_fk",
      columns: [table.assignedByStaffUserId],
      foreignColumns: [staffUsers.id]
    }).onDelete("restrict"),
    verifiedByFk: foreignKey({
      name: "rwk_verified_by_fk",
      columns: [table.verifiedByStaffUserId],
      foreignColumns: [staffUsers.id]
    }).onDelete("restrict"),
    verificationQcFk: foreignKey({
      name: "rwk_verification_qc_fk",
      columns: [table.verificationQcInspectionId],
      foreignColumns: [qcInspections.id]
    }).onDelete("restrict")
  })
);

// server/db.ts
var useSsl = process.env.DB_SSL === "true";
var pool = mysql.createPool({
  uri: process.env.DATABASE_URL,
  charset: "utf8mb4",
  // Safe BIGINT values stay JS numbers, so COUNT(*) arithmetic keeps working.
  // Values above Number.MAX_SAFE_INTEGER stay decimal strings.
  // Money columns use Drizzle mode "bigint" and map both forms with BigInt.
  supportBigNumbers: true,
  ...useSsl ? { ssl: { rejectUnauthorized: true } } : {}
});
var db = drizzle(pool, { schema: schema_exports, mode: "default" });

// server/routers.ts
import { eq as eq42, desc as desc29, like as like4, ne as ne5, isNotNull as isNotNull3 } from "drizzle-orm";

// server/trpc.ts
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";

// server/admin-sessions.ts
import { nanoid } from "nanoid";
import { eq, lt } from "drizzle-orm";
var SESSION_TTL_MS = 8 * 60 * 60 * 1e3;
async function createAdminSession() {
  const token = nanoid(64);
  const now = Date.now();
  await db.delete(schema_exports.adminSessions).where(lt(schema_exports.adminSessions.expiresAt, now));
  await db.insert(schema_exports.adminSessions).values({
    token,
    expiresAt: now + SESSION_TTL_MS,
    createdAt: now
  });
  return token;
}
async function validateAdminSession(token) {
  const [session] = await db.select().from(schema_exports.adminSessions).where(eq(schema_exports.adminSessions.token, token)).limit(1);
  if (!session) return false;
  if (Date.now() > session.expiresAt) {
    await db.delete(schema_exports.adminSessions).where(eq(schema_exports.adminSessions.token, token));
    return false;
  }
  return true;
}
async function deleteAdminSession(token) {
  await db.delete(schema_exports.adminSessions).where(eq(schema_exports.adminSessions.token, token));
}

// server/staff-sessions.ts
import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { and, eq as eq2, isNull } from "drizzle-orm";
import { drizzle as drizzle2 } from "drizzle-orm/mysql2";
var STAFF_BOOTSTRAP_LOCK = "sindean_staff_bootstrap";
var STAFF_BOOTSTRAP_LOCK_TIMEOUT_SECONDS = 10;
var BCRYPT_COST = 12;
var STAFF_SESSION_TTL_MS = 8 * 60 * 60 * 1e3;
var DUMMY_PASSWORD_HASH = "$2b$12$47G4CsjZI..pqS7V61Swme0WsbsMMNuk0NozFGC1KHgb1h1hvanDW";
var STAFF_ROLES = [
  "admin",
  "sales_coordinator",
  "sales_person",
  "stock_manager",
  "production_manager",
  "laminating",
  "cutting",
  "auto_line",
  "frame_architrave",
  "packing"
];
var InvalidLoginNameError = class extends Error {
  constructor() {
    super("Invalid staff login name");
    this.name = "InvalidLoginNameError";
  }
};
var StaffBootstrapClosedError = class extends Error {
  constructor() {
    super("Staff bootstrap is closed");
    this.name = "StaffBootstrapClosedError";
  }
};
var StaffBootstrapLockError = class extends Error {
  constructor() {
    super("Staff bootstrap lock was not acquired");
    this.name = "StaffBootstrapLockError";
  }
};
function isStaffRole(value) {
  return STAFF_ROLES.includes(value);
}
function normalizeLoginName(value) {
  return value.normalize("NFKC").trim().toLowerCase();
}
function requireLoginName(value) {
  const loginName = normalizeLoginName(value);
  if (loginName.length < 1 || loginName.length > 100) {
    throw new InvalidLoginNameError();
  }
  return loginName;
}
function hashStaffSessionToken(rawToken) {
  return createHash("sha256").update(rawToken).digest("hex");
}
function generateStaffSessionToken() {
  return randomBytes(32).toString("base64url");
}
function staffSessionTokenFromRequest(req) {
  const token = req.cookies?.staffSession;
  return typeof token === "string" && token.length > 0 ? token : void 0;
}
function insertIdOf(result) {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = Number(header?.insertId);
  return Number.isInteger(insertId) ? insertId : 0;
}
async function listStaffRoles(userId) {
  const rows = await db.select().from(schema_exports.staffUserRoles).where(eq2(schema_exports.staffUserRoles.userId, userId));
  const found = /* @__PURE__ */ new Set();
  for (const row of rows) {
    if (isStaffRole(row.role)) found.add(row.role);
  }
  return STAFF_ROLES.filter((role) => found.has(role));
}
async function createFirstStaffAdmin(input) {
  const loginName = requireLoginName(input.loginName);
  const name = input.name.trim();
  const conn = await pool.getConnection();
  let locked = false;
  try {
    const [rows] = await conn.query(
      "SELECT GET_LOCK(?, ?) AS locked",
      [STAFF_BOOTSTRAP_LOCK, STAFF_BOOTSTRAP_LOCK_TIMEOUT_SECONDS]
    );
    locked = Number(rows[0]?.locked) === 1;
    if (!locked) throw new StaffBootstrapLockError();
    const txDb = drizzle2(conn, { schema: schema_exports, mode: "default" });
    return await txDb.transaction(async (tx) => {
      const existing = await tx.select().from(schema_exports.staffUsers).limit(1);
      if (existing.length > 0) throw new StaffBootstrapClosedError();
      const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);
      const now = Date.now();
      const inserted = await tx.insert(schema_exports.staffUsers).values({
        name,
        loginName,
        passwordHash,
        isActive: true,
        createdAt: now,
        updatedAt: now
      });
      const userId = insertIdOf(inserted);
      if (userId <= 0) throw new Error("staff user id was not created");
      await tx.insert(schema_exports.staffUserRoles).values({
        userId,
        role: "admin"
      });
      return { userId, name, loginName, roles: ["admin"] };
    });
  } finally {
    if (!locked) {
      conn.release();
    } else {
      try {
        const [rows] = await conn.query(
          "SELECT RELEASE_LOCK(?) AS released",
          [STAFF_BOOTSTRAP_LOCK]
        );
        const released = rows[0]?.released;
        if (released === 1) conn.release();
        else conn.destroy();
      } catch {
        conn.destroy();
      }
    }
  }
}
async function authenticateStaffPassword(loginNameInput, password) {
  let loginName;
  try {
    loginName = requireLoginName(loginNameInput);
  } catch (error) {
    if (error instanceof InvalidLoginNameError) return null;
    throw error;
  }
  const [user] = await db.select().from(schema_exports.staffUsers).where(eq2(schema_exports.staffUsers.loginName, loginName)).limit(1);
  const passwordOk = await bcrypt.compare(
    password,
    user?.passwordHash ?? DUMMY_PASSWORD_HASH
  );
  if (!user || !passwordOk || user.isActive !== true) return null;
  const roles = await listStaffRoles(user.id);
  return { userId: user.id, name: user.name, loginName: user.loginName, roles };
}
async function createStaffSession(userId) {
  const rawToken = generateStaffSessionToken();
  const tokenHash = hashStaffSessionToken(rawToken);
  const now = Date.now();
  const expiresAt = now + STAFF_SESSION_TTL_MS;
  const inserted = await db.insert(schema_exports.staffSessions).values({
    userId,
    tokenHash,
    expiresAt,
    revokedAt: null,
    createdAt: now
  });
  const sessionId = insertIdOf(inserted);
  if (sessionId <= 0) throw new Error("staff session id was not created");
  return { rawToken, sessionId, expiresAt };
}
async function validateStaffSession(rawToken) {
  if (!rawToken) return null;
  const tokenHash = hashStaffSessionToken(rawToken);
  const [session] = await db.select().from(schema_exports.staffSessions).where(eq2(schema_exports.staffSessions.tokenHash, tokenHash)).limit(1);
  if (!session) return null;
  const now = Date.now();
  if (session.revokedAt != null) return null;
  if (session.expiresAt <= now) {
    await db.delete(schema_exports.staffSessions).where(eq2(schema_exports.staffSessions.id, session.id)).catch(() => void 0);
    return null;
  }
  const [user] = await db.select().from(schema_exports.staffUsers).where(eq2(schema_exports.staffUsers.id, session.userId)).limit(1);
  if (!user || user.isActive !== true) return null;
  const roles = await listStaffRoles(user.id);
  return {
    userId: user.id,
    sessionId: session.id,
    name: user.name,
    loginName: user.loginName,
    roles,
    expiresAt: session.expiresAt
  };
}
async function revokeStaffSession(rawToken) {
  if (!rawToken) return;
  const tokenHash = hashStaffSessionToken(rawToken);
  await db.update(schema_exports.staffSessions).set({ revokedAt: Date.now() }).where(
    and(
      eq2(schema_exports.staffSessions.tokenHash, tokenHash),
      isNull(schema_exports.staffSessions.revokedAt)
    )
  );
}

// server/trpc.ts
import { eq as eq3, and as and2, gt } from "drizzle-orm";
var t = initTRPC.context().create({ transformer: superjson });
var router = t.router;
var publicProcedure = t.procedure;
var originCheckedProcedure = t.procedure.use(async ({ ctx, next }) => {
  validateRequestOrigin(ctx.req);
  return next({ ctx });
});
function validateRequestOrigin(req) {
  if (!req) return;
  const origin = req.headers["origin"];
  if (!origin) return;
  const isProduction = process.env.NODE_ENV === "production";
  if (isProduction) {
    const appUrl = process.env.APP_URL || "";
    if (!appUrl || origin !== appUrl) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "\u0637\u0644\u0628 \u0645\u0646 \u0645\u0635\u062F\u0631 \u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0628\u0647"
      });
    }
  } else {
    try {
      const { hostname, protocol } = new URL(origin);
      if (protocol !== "http:" || hostname !== "localhost" && hostname !== "127.0.0.1") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "\u0637\u0644\u0628 \u0645\u0646 \u0645\u0635\u062F\u0631 \u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0628\u0647"
        });
      }
    } catch (e) {
      if (e instanceof TRPCError) throw e;
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "\u0637\u0644\u0628 \u0645\u0646 \u0645\u0635\u062F\u0631 \u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0628\u0647"
      });
    }
  }
}
var staffProcedure = originCheckedProcedure.use(async ({ ctx, next }) => {
  const staff = await validateStaffSession(ctx.staffToken);
  if (!staff) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "\u064A\u0631\u062C\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644" });
  }
  return next({ ctx: { ...ctx, staff } });
});
function requireAnyStaffRole(roles) {
  if (roles.length === 0) {
    throw new Error("requireAnyStaffRole needs at least one role");
  }
  const allowed = new Set(roles);
  return staffProcedure.use(async ({ ctx, next }) => {
    const staff = ctx.staff;
    if (!staff) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "\u064A\u0631\u062C\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644" });
    }
    if (!staff.roles.some((role) => allowed.has(role))) {
      throw new TRPCError({ code: "FORBIDDEN", message: "\u0644\u064A\u0633\u062A \u0644\u062F\u064A\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0647\u0630\u0627 \u0627\u0644\u0625\u062C\u0631\u0627\u0621" });
    }
    return next({ ctx: { ...ctx, staff } });
  });
}
function requireStaffRole(role) {
  return requireAnyStaffRole([role]);
}
var requireAdminSession = t.middleware(async ({ ctx, next }) => {
  if (!ctx.adminToken || !await validateAdminSession(ctx.adminToken)) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D: \u064A\u0631\u062C\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0643\u0645\u062F\u064A\u0631"
    });
  }
  return next({ ctx });
});
var adminProcedure = t.procedure.use(requireAdminSession);
var adminOriginProcedure = originCheckedProcedure.use(requireAdminSession);
var userProcedure = t.procedure.use(async ({ ctx, next }) => {
  validateRequestOrigin(ctx.req);
  const token = ctx.userToken;
  if (!token)
    throw new TRPCError({ code: "UNAUTHORIZED", message: "\u064A\u0631\u062C\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644" });
  const now = Date.now();
  const session = await db.query.userSessions.findFirst({
    where: and2(
      eq3(schema_exports.userSessions.token, token),
      gt(schema_exports.userSessions.expiresAt, now)
    )
  });
  if (!session)
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u062C\u0644\u0633\u0629\u060C \u064A\u0631\u062C\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0645\u062C\u062F\u062F\u0627\u064B"
    });
  const user = await db.query.users.findFirst({
    where: eq3(schema_exports.users.id, session.userId)
  });
  if (!user) throw new TRPCError({ code: "UNAUTHORIZED" });
  return next({ ctx: { ...ctx, user } });
});
var supplierProcedure = t.procedure.use(async ({ ctx, next }) => {
  validateRequestOrigin(ctx.req);
  const token = ctx.supplierToken;
  if (!token)
    throw new TRPCError({ code: "UNAUTHORIZED", message: "\u064A\u0631\u062C\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644" });
  const now = Date.now();
  const session = await db.query.supplierSessions.findFirst({
    where: and2(
      eq3(schema_exports.supplierSessions.token, token),
      gt(schema_exports.supplierSessions.expiresAt, now)
    )
  });
  if (!session)
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "\u0627\u0646\u062A\u0647\u062A \u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0644\u062C\u0644\u0633\u0629"
    });
  const supplier = await db.query.suppliers.findFirst({
    where: eq3(schema_exports.suppliers.id, session.supplierId)
  });
  if (!supplier) throw new TRPCError({ code: "UNAUTHORIZED" });
  return next({ ctx: { ...ctx, supplier } });
});
var distributorProcedure = t.procedure.use(async ({ ctx, next }) => {
  validateRequestOrigin(ctx.req);
  const token = ctx.distributorToken;
  if (!token)
    throw new TRPCError({ code: "UNAUTHORIZED", message: "\u064A\u0631\u062C\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644" });
  const now = Date.now();
  const session = await db.query.distributorSessions.findFirst({
    where: and2(
      eq3(schema_exports.distributorSessions.token, token),
      gt(schema_exports.distributorSessions.expiresAt, now)
    )
  });
  if (!session)
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "\u0627\u0646\u062A\u0647\u062A \u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0644\u062C\u0644\u0633\u0629"
    });
  const distributor = await db.query.distributors.findFirst({
    where: eq3(schema_exports.distributors.id, session.distributorId)
  });
  if (!distributor) throw new TRPCError({ code: "UNAUTHORIZED" });
  return next({ ctx: { ...ctx, distributor } });
});

// server/bom-rules.ts
import { and as and3, asc, desc, eq as eq4 } from "drizzle-orm";

// shared/factory-config.ts
var MAX_ORDER_DIMENSION = 1e9;
var SAFE_CONFIG_KEY = /^(?!__)[A-Za-z][A-Za-z0-9_]{0,63}$/;
var RESERVED_CONFIG_KEYS = /* @__PURE__ */ new Set(["prototype", "constructor"]);
function isSafeConfigKey(key) {
  return SAFE_CONFIG_KEY.test(key) && !RESERVED_CONFIG_KEYS.has(key);
}
function isStoredPhysicalDimension(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= MAX_ORDER_DIMENSION;
}
function keyMessage(field) {
  return `\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u062A\u0643\u0648\u064A\u0646 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D: ${field}. \u0627\u0633\u062A\u062E\u062F\u0645 \u0645\u0639\u0631\u0641 \u0627\u0644\u0643\u062A\u0627\u0644\u0648\u062C \u0643\u0645\u0627 \u0647\u0648: \u062D\u0631\u0641 \u0625\u0646\u062C\u0644\u064A\u0632\u064A \u062B\u0645 \u0623\u062D\u0631\u0641 \u0623\u0648 \u0623\u0631\u0642\u0627\u0645 \u0623\u0648 _ \u0641\u0642\u0637\u060C \u0628\u062F\u0648\u0646 \u0645\u0633\u0627\u0641\u0627\u062A \u0623\u0648 \u0631\u0645\u0648\u0632\u060C \u0648\u0628\u062F\u0648\u0646 __proto__ \u0623\u0648 prototype \u0623\u0648 constructor.`;
}
function dimensionMessage(field) {
  return `\u0627\u0644\u0628\u0639\u062F ${field} \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0639\u062F\u062F\u0627\u064B \u0645\u0648\u062C\u0628\u0627\u064B \u0645\u0646\u062A\u0647\u064A\u0627\u064B \u062D\u062A\u0649 ${MAX_ORDER_DIMENSION} \u0628\u0644\u0627 \u062A\u0642\u0631\u064A\u0628 \u0623\u0648 \u0642\u0635.`;
}
function factoryConfigIssues(input) {
  const issues = [];
  for (const [key, value] of Object.entries(input.selections)) {
    if (!isSafeConfigKey(key)) {
      issues.push({ field: `selections.${key}`, message: keyMessage(`selections.${key}`) });
    }
    if (typeof value !== "string") {
      issues.push({
        field: `selections.${key}`,
        message: `\u0642\u064A\u0645\u0629 \u0627\u0644\u0627\u062E\u062A\u064A\u0627\u0631 selections.${key} \u064A\u062C\u0628 \u0623\u0646 \u062A\u0628\u0642\u0649 \u0646\u0635\u0627\u064B \u0643\u0645\u0627 \u0623\u064F\u062F\u062E\u0644\u062A.`
      });
    }
  }
  for (const [groupId, group] of Object.entries(input.subSelections)) {
    if (!isSafeConfigKey(groupId)) {
      issues.push({
        field: `subSelections.${groupId}`,
        message: keyMessage(`subSelections.${groupId}`)
      });
    }
    if (!group || typeof group !== "object" || Array.isArray(group)) continue;
    for (const subId of Object.keys(group)) {
      if (!isSafeConfigKey(subId)) {
        issues.push({
          field: `subSelections.${groupId}.${subId}`,
          message: keyMessage(`subSelections.${groupId}.${subId}`)
        });
      }
    }
  }
  if (input.dimensions != null) {
    for (const [key, value] of Object.entries(input.dimensions)) {
      if (!isSafeConfigKey(key)) {
        issues.push({ field: `dimensions.${key}`, message: keyMessage(`dimensions.${key}`) });
      }
      if (!isStoredPhysicalDimension(value)) {
        issues.push({ field: `dimensions.${key}`, message: dimensionMessage(`dimensions.${key}`) });
      }
    }
  }
  return issues;
}

// server/bom-rules.ts
var MAX_BOM_QUANTITY = 1e9;
var BOM_RULE_SET_PUBLISHED_EVENT = "bom.rule_set.published";
var BOM_SNAPSHOT_CREATED_EVENT = "order.bom_snapshot.created";
var FACTORY_SCOPE_KEY = "factory";
function bomLineageScope(productId2) {
  if (!productId2) {
    return { scopeKind: "factory", productId: null, scopeKey: FACTORY_SCOPE_KEY };
  }
  return { scopeKind: "product", productId: productId2, scopeKey: `product:${productId2}` };
}
function isDuplicateKeyError(error) {
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    const errno = typeof record.errno === "number" ? record.errno : null;
    const code = typeof record.code === "string" ? record.code : "";
    const message = typeof record.message === "string" ? record.message : "";
    if (errno === 1062 || code === "ER_DUP_ENTRY" || message.includes("Duplicate entry")) return true;
    if ("cause" in record) queue.push(record.cause);
  }
  return false;
}
function databaseMessage(error) {
  const parts = [];
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    if (typeof record.message === "string") parts.push(record.message);
    if ("cause" in record) queue.push(record.cause);
  }
  return parts.join("\n");
}
function isDeadlockError(error) {
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    const errno = typeof record.errno === "number" ? record.errno : null;
    const code = typeof record.code === "string" ? record.code : "";
    const message = typeof record.message === "string" ? record.message : "";
    if (errno === 1213 || code === "ER_LOCK_DEADLOCK" || message.includes("Deadlock found")) {
      return true;
    }
    if ("cause" in record) queue.push(record.cause);
  }
  return false;
}
function conflictFromDatabaseError(error) {
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    const errno = typeof record.errno === "number" ? record.errno : null;
    const code = typeof record.code === "string" ? record.code : "";
    const sqlState = typeof record.sqlState === "string" ? record.sqlState : "";
    const message = typeof record.message === "string" ? record.message : "";
    if (errno === 1062 || code === "ER_DUP_ENTRY" || message.includes("Duplicate entry")) {
      return new BomDomainError("CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0646\u0637\u0627\u0642 \u0623\u0648 \u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F");
    }
    if (errno === 1205 || errno === 1213 || errno === 1451 || errno === 1452 || errno === 1644 || errno === 3819 || sqlState === "45000" || code === "ER_LOCK_WAIT_TIMEOUT" || code === "ER_LOCK_DEADLOCK" || code === "ER_SIGNAL_EXCEPTION" || code === "ER_NO_REFERENCED_ROW_2" || code === "ER_ROW_IS_REFERENCED_2" || code === "ER_CHECK_CONSTRAINT_VIOLATED" || message.includes("Deadlock found") || message.includes("Lock wait timeout")) {
      return new BomDomainError("CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u062A\u062D\u062F\u064A\u062B \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F");
    }
    if ("cause" in record) queue.push(record.cause);
  }
  return null;
}
var BomDomainError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BomDomainError";
    this.code = code;
  }
};
function insertIdOf2(result) {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = Number(header?.insertId);
  return Number.isInteger(insertId) && insertId > 0 ? insertId : 0;
}
function requireActor(actorStaffUserId) {
  if (!Number.isInteger(actorStaffUserId) || actorStaffUserId <= 0) {
    throw new BomDomainError("CONFLICT", "\u0647\u0648\u064A\u0629 \u0627\u0644\u0645\u0648\u0638\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
  }
}
function requirePositiveQuantity(value, message) {
  if (typeof value !== "number" || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new BomDomainError("CONFLICT", message);
  }
  if (value <= 0 || value > MAX_BOM_QUANTITY) {
    throw new BomDomainError("CONFLICT", message);
  }
  return value;
}
function multiplyExact(left, right) {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) {
    throw new BomDomainError("CONFLICT", "\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u062E\u0627\u0631\u062C \u0627\u0644\u062D\u062F \u0627\u0644\u0622\u0645\u0646");
  }
  const product = left * right;
  if (!Number.isSafeInteger(product) || product > MAX_BOM_QUANTITY) {
    throw new BomDomainError("CONFLICT", "\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u062E\u0627\u0631\u062C \u0627\u0644\u062D\u062F \u0627\u0644\u0622\u0645\u0646");
  }
  return product;
}
function assertConfigKey(key, label) {
  if (!key || !isSafeConfigKey(key)) {
    throw new BomDomainError("CONFLICT", label);
  }
  return key;
}
function assertDraftRule(rule) {
  requirePositiveQuantity(rule.quantity, "\u0645\u0639\u0627\u0645\u0644 \u0627\u0644\u0642\u0627\u0639\u062F\u0629 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0639\u062F\u062F\u0627\u064B \u0635\u062D\u064A\u062D\u0627\u064B \u0645\u0648\u062C\u0628\u0627\u064B");
  if (!Number.isInteger(rule.wasteNumerator) || rule.wasteNumerator < 0 || rule.wasteNumerator > MAX_BOM_QUANTITY || !Number.isInteger(rule.wasteDenominator) || rule.wasteDenominator <= 0 || rule.wasteDenominator > 1e6) {
    throw new BomDomainError("CONFLICT", "\u0647\u062F\u0631 \u0627\u0644\u0642\u0627\u0639\u062F\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  if (!Number.isInteger(rule.inventoryItemId) || rule.inventoryItemId <= 0) {
    throw new BomDomainError("CONFLICT", "\u0627\u0644\u0645\u0627\u062F\u0629 \u0627\u0644\u062E\u0627\u0645 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  }
  if (rule.kind === "fixed_per_order" || rule.kind === "fixed_per_door") {
    return;
  }
  if (rule.kind === "linear_dimension") {
    assertConfigKey(rule.dimensionKey, "\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0628\u0639\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
    return;
  }
  if (rule.kind === "area_dimensions") {
    assertConfigKey(rule.dimensionKey, "\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0628\u0639\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
    assertConfigKey(rule.secondaryDimensionKey, "\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0628\u0639\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
    return;
  }
  if (rule.kind === "when_selection") {
    assertConfigKey(rule.selectionKey, "\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u0627\u062E\u062A\u064A\u0627\u0631 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
    if (!rule.selectionValue || rule.selectionValue.length > 255) {
      throw new BomDomainError("CONFLICT", "\u0642\u064A\u0645\u0629 \u0627\u0644\u0627\u062E\u062A\u064A\u0627\u0631 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
    }
    if (rule.appliesPer !== "order" && rule.appliesPer !== "door") {
      throw new BomDomainError("CONFLICT", "\u0646\u0637\u0627\u0642 \u0627\u0644\u0642\u0627\u0639\u062F\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
    }
    return;
  }
  throw new BomDomainError("CONFLICT", "\u0646\u0648\u0639 \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645");
}
function applyWaste(base, numerator, denominator) {
  const safeBase = requirePositiveQuantity(base, "\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0639\u062F\u062F\u0627\u064B \u0635\u062D\u064A\u062D\u0627\u064B \u0645\u0648\u062C\u0628\u0627\u064B");
  if (numerator === 0) return safeBase;
  const scaled = multiplyExact(safeBase, numerator);
  if (scaled % denominator !== 0) {
    throw new BomDomainError("CONFLICT", "\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0639\u062F\u062F\u0627\u064B \u0635\u062D\u064A\u062D\u0627\u064B \u0645\u0648\u062C\u0628\u0627\u064B");
  }
  const total = safeBase + scaled / denominator;
  return requirePositiveQuantity(total, "\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0639\u062F\u062F\u0627\u064B \u0635\u062D\u064A\u062D\u0627\u064B \u0645\u0648\u062C\u0628\u0627\u064B");
}
function readSelections(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new BomDomainError("CONFLICT", "\u062A\u0643\u0648\u064A\u0646 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const selections = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!isSafeConfigKey(key) || typeof entry !== "string") {
      throw new BomDomainError("CONFLICT", "\u062A\u0643\u0648\u064A\u0646 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
    }
    selections[key] = entry;
  }
  return selections;
}
function readDimensions(value) {
  if (value == null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new BomDomainError("CONFLICT", "\u062A\u0643\u0648\u064A\u0646 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  return value;
}
function readOrderConfiguration(order) {
  if (typeof order.productId !== "string" || order.productId.trim() === "") {
    throw new BomDomainError("CONFLICT", "\u062A\u0643\u0648\u064A\u0646 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  if (order.totalDoors == null || !Number.isInteger(order.totalDoors) || order.totalDoors <= 0 || order.totalDoors > MAX_BOM_QUANTITY) {
    throw new BomDomainError("CONFLICT", "\u062A\u0643\u0648\u064A\u0646 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  return {
    productId: order.productId,
    totalDoors: order.totalDoors,
    selections: readSelections(order.selections),
    dimensions: readDimensions(order.dimensions)
  };
}
function readCountingDimension(dimensions, key) {
  const safeKey = assertConfigKey(key, "\u062A\u0643\u0648\u064A\u0646 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  if (!Object.prototype.hasOwnProperty.call(dimensions, safeKey)) {
    throw new BomDomainError("CONFLICT", `\u0627\u0644\u0628\u0639\u062F \u0627\u0644\u0645\u0637\u0644\u0648\u0628 ${safeKey} \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0627\u0644\u0637\u0644\u0628`);
  }
  const value = dimensions[safeKey];
  if (typeof value === "number" && Number.isFinite(value) && !Number.isInteger(value)) {
    throw new BomDomainError(
      "CONFLICT",
      `\u0627\u0644\u0628\u0639\u062F ${safeKey} \u0642\u064A\u0645\u062A\u0647 ${value} \u0648\u0644\u064A\u0633 \u0639\u062F\u062F\u0627\u064B \u0635\u062D\u064A\u062D\u0627\u064B. \u0644\u0627 \u064A\u062A\u0645 \u0627\u0644\u062A\u0642\u0631\u064A\u0628 \u0623\u0648 \u0627\u0644\u062A\u062D\u0648\u064A\u0644`
    );
  }
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new BomDomainError("CONFLICT", `\u0627\u0644\u0628\u0639\u062F ${safeKey} \u063A\u064A\u0631 \u0635\u0627\u0644\u062D \u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0648\u0627\u062F`);
  }
  return requirePositiveQuantity(value, `\u0627\u0644\u0628\u0639\u062F ${safeKey} \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0639\u062F\u062F\u0627\u064B \u0635\u062D\u064A\u062D\u0627\u064B \u0645\u0648\u062C\u0628\u0627\u064B \u0636\u0645\u0646 \u062D\u062F \u0627\u0644\u0643\u0645\u064A\u0629`);
}
function baseQuantity(rule, config) {
  if (rule.kind === "fixed_per_order") return rule.quantity;
  if (rule.kind === "fixed_per_door") return multiplyExact(rule.quantity, config.totalDoors);
  if (rule.kind === "linear_dimension") {
    const dimension = readCountingDimension(config.dimensions, rule.dimensionKey ?? "");
    return multiplyExact(dimension, rule.quantity);
  }
  if (rule.kind === "area_dimensions") {
    const width = readCountingDimension(config.dimensions, rule.dimensionKey ?? "");
    const height = readCountingDimension(config.dimensions, rule.secondaryDimensionKey ?? "");
    return multiplyExact(multiplyExact(width, height), rule.quantity);
  }
  if (rule.kind === "when_selection") {
    const key = rule.selectionKey ?? "";
    if (!Object.prototype.hasOwnProperty.call(config.selections, key)) return null;
    if (config.selections[key] !== rule.selectionValue) return null;
    if (rule.appliesPer === "door") return multiplyExact(rule.quantity, config.totalDoors);
    return rule.quantity;
  }
  throw new BomDomainError("CONFLICT", "\u0646\u0648\u0639 \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645");
}
function explainRuleFailure(rule, error) {
  if (!(error instanceof BomDomainError)) throw error;
  const subject = rule.kind === "linear_dimension" ? `\u0627\u0644\u0628\u0639\u062F ${rule.dimensionKey}` : rule.kind === "area_dimensions" ? `\u0627\u0644\u0628\u0639\u062F\u064A\u0646 ${rule.dimensionKey} \u0648 ${rule.secondaryDimensionKey}` : rule.kind === "when_selection" ? `\u0627\u0644\u0627\u062E\u062A\u064A\u0627\u0631 ${rule.selectionKey}` : "\u0627\u0644\u0643\u0645\u064A\u0629";
  throw new BomDomainError(
    "CONFLICT",
    `\u0627\u0644\u0642\u0627\u0639\u062F\u0629 ${rule.id} \u0645\u0646 \u0646\u0648\u0639 ${rule.kind} \u0639\u0644\u0649 ${subject} \u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0642\u064A\u064A\u0645\u0647\u0627: ${error.message}`
  );
}
function evaluateBomRules(rules, config, unitsByItemId) {
  const ordered = [...rules].sort((left, right) => left.sortOrder - right.sortOrder);
  const lines = [];
  for (const rule of ordered) {
    assertDraftRule(rule);
    if (!rule.enabled) continue;
    let base;
    try {
      base = baseQuantity(rule, config);
    } catch (error) {
      throw explainRuleFailure(rule, error);
    }
    if (base == null) continue;
    let requiredQty;
    try {
      requiredQty = applyWaste(base, rule.wasteNumerator, rule.wasteDenominator);
    } catch (error) {
      throw explainRuleFailure(rule, error);
    }
    const currentUnit = unitsByItemId.get(rule.inventoryItemId);
    if (currentUnit == null) {
      throw new BomDomainError("CONFLICT", "\u0627\u0644\u0645\u0627\u062F\u0629 \u0627\u0644\u062E\u0627\u0645 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    }
    if (currentUnit.trim() === "" || rule.expectedUnit.trim() === "") {
      throw new BomDomainError("CONFLICT", "\u0648\u062D\u062F\u0629 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0627\u062F\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
    }
    if (currentUnit !== rule.expectedUnit) {
      throw new BomDomainError("CONFLICT", "\u0648\u062D\u062F\u0629 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0627\u062F\u0629 \u062A\u063A\u064A\u0631\u062A \u0648\u062A\u062D\u062A\u0627\u062C \u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u062C\u062F\u064A\u062F\u0629");
    }
    lines.push({
      ruleId: rule.id,
      inventoryItemId: rule.inventoryItemId,
      requiredQty,
      unit: rule.expectedUnit
    });
  }
  if (lines.length === 0) {
    throw new BomDomainError("CONFLICT", "\u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u0644\u0645 \u062A\u0646\u062A\u062C \u0623\u064A \u0645\u062A\u0637\u0644\u0628\u0627\u062A");
  }
  return lines;
}
async function lockRuleSet(tx, ruleSetId) {
  const [row] = await tx.select({
    id: bomRuleSets.id,
    lineageId: bomRuleSets.lineageId,
    name: bomRuleSets.name,
    version: bomRuleSets.version,
    status: bomRuleSets.status
  }).from(bomRuleSets).where(eq4(bomRuleSets.id, ruleSetId)).for("update").limit(1);
  if (!row) throw new BomDomainError("NOT_FOUND", "\u0645\u062C\u0645\u0648\u0639\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  return row;
}
async function lockLineage(tx, lineageId) {
  const [row] = await tx.select({
    id: bomLineages.id,
    lineageCode: bomLineages.lineageCode,
    scopeKind: bomLineages.scopeKind,
    productId: bomLineages.productId,
    scopeKey: bomLineages.scopeKey
  }).from(bomLineages).where(eq4(bomLineages.id, lineageId)).for("update").limit(1);
  if (!row) throw new BomDomainError("NOT_FOUND", "\u0633\u0644\u0627\u0644\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  return row;
}
function assertDraft(status) {
  if (status !== "draft") {
    throw new BomDomainError("CONFLICT", "\u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u0645\u0646\u0634\u0648\u0631\u0629 \u062B\u0627\u0628\u062A\u0629 \u0648\u0644\u0627 \u062A\u064F\u0639\u062F\u064E\u0651\u0644");
  }
}
async function loadItemUnits(tx, itemIds, locking = true) {
  const units = /* @__PURE__ */ new Map();
  for (const itemId of [...new Set(itemIds)].sort((left, right) => left - right)) {
    const query = tx.select({ id: inventoryItems.id, unit: inventoryItems.unit }).from(inventoryItems).where(eq4(inventoryItems.id, itemId));
    const [row] = locking ? await query.for("update").limit(1) : await query.limit(1);
    if (!row || row.unit.trim() === "") {
      throw new BomDomainError("CONFLICT", "\u0627\u0644\u0645\u0627\u062F\u0629 \u0627\u0644\u062E\u0627\u0645 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    }
    units.set(row.id, row.unit);
  }
  return units;
}
async function throwIfDuplicate(error, message) {
  const conflict2 = conflictFromDatabaseError(error);
  if (conflict2) throw new BomDomainError("CONFLICT", message);
  throw error;
}
async function loadRules(tx, ruleSetId, locking = true) {
  const query = tx.select({
    id: bomRules.id,
    inventoryItemId: bomRules.inventoryItemId,
    sortOrder: bomRules.sortOrder,
    enabled: bomRules.enabled,
    kind: bomRules.kind,
    quantity: bomRules.quantity,
    dimensionKey: bomRules.dimensionKey,
    secondaryDimensionKey: bomRules.secondaryDimensionKey,
    selectionKey: bomRules.selectionKey,
    selectionValue: bomRules.selectionValue,
    appliesPer: bomRules.appliesPer,
    wasteNumerator: bomRules.wasteNumerator,
    wasteDenominator: bomRules.wasteDenominator,
    expectedUnit: bomRules.expectedUnit
  }).from(bomRules).where(eq4(bomRules.ruleSetId, ruleSetId)).orderBy(asc(bomRules.sortOrder));
  const rows = locking ? await query.for("update") : await query;
  return rows.map((row) => ({
    id: row.id,
    inventoryItemId: row.inventoryItemId,
    sortOrder: row.sortOrder,
    enabled: row.enabled,
    kind: row.kind,
    quantity: row.quantity,
    dimensionKey: row.dimensionKey,
    secondaryDimensionKey: row.secondaryDimensionKey,
    selectionKey: row.selectionKey,
    selectionValue: row.selectionValue,
    appliesPer: row.appliesPer,
    wasteNumerator: row.wasteNumerator,
    wasteDenominator: row.wasteDenominator,
    expectedUnit: row.expectedUnit
  }));
}
async function createDraftBomRuleSet(tx, input, actorStaffUserId, now = Date.now()) {
  requireActor(actorStaffUserId);
  const lineageCode2 = input.lineageCode.trim();
  const name = input.name.trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(lineageCode2) || name.length === 0 || name.length > 255) {
    throw new BomDomainError("CONFLICT", "\u062A\u0639\u0631\u064A\u0641 \u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0642\u0648\u0627\u0639\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const productId2 = input.productId?.trim() || null;
  if (productId2 && productId2.length > 100) {
    throw new BomDomainError("CONFLICT", "\u062A\u0639\u0631\u064A\u0641 \u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0642\u0648\u0627\u0639\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const scope = bomLineageScope(productId2);
  let lineageId = 0;
  try {
    const lineageInsert = await tx.insert(bomLineages).values({
      lineageCode: lineageCode2,
      scopeKind: scope.scopeKind,
      productId: scope.productId,
      scopeKey: scope.scopeKey,
      createdByStaffUserId: actorStaffUserId,
      createdAt: now
    });
    lineageId = insertIdOf2(lineageInsert);
  } catch (error) {
    await rejectDuplicateLineage(tx, error, lineageCode2, scope.scopeKey);
  }
  if (lineageId <= 0) throw new BomDomainError("CONFLICT", "\u062A\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u0633\u0644\u0627\u0644\u0629 \u0627\u0644\u0642\u0648\u0627\u0639\u062F");
  let ruleSetId = 0;
  try {
    const inserted = await tx.insert(bomRuleSets).values({
      lineageId,
      name,
      version: 1,
      status: "draft",
      createdByStaffUserId: actorStaffUserId,
      publishedByStaffUserId: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now
    });
    ruleSetId = insertIdOf2(inserted);
  } catch (error) {
    await throwIfDuplicate(error, "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0646\u0637\u0627\u0642 \u0623\u0648 \u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F");
  }
  if (ruleSetId <= 0) throw new BomDomainError("CONFLICT", "\u062A\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0642\u0648\u0627\u0639\u062F");
  return { ruleSetId, version: 1, lineageId, scopeKey: scope.scopeKey };
}
var LINEAGE_CODE_CONFLICT = "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0642\u0648\u0627\u0639\u062F \u0645\u0648\u062C\u0648\u062F\u0629 \u0648\u062A\u062D\u062A\u0627\u062C \u0646\u0633\u062E\u0629 \u062C\u062F\u064A\u062F\u0629";
var LINEAGE_SCOPE_CONFLICT = "\u0646\u0637\u0627\u0642 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u0645\u0645\u0644\u0648\u0643 \u0644\u0633\u0644\u0627\u0644\u0629 \u0623\u062E\u0631\u0649";
async function rejectDuplicateLineage(tx, error, lineageCode2, scopeKey) {
  if (!isDuplicateKeyError(error)) throw error;
  const message = databaseMessage(error);
  if (message.includes("bom_lineages_code_uq")) {
    await tx.select({ id: bomLineages.id }).from(bomLineages).where(eq4(bomLineages.lineageCode, lineageCode2)).for("update").limit(1);
    throw new BomDomainError("CONFLICT", LINEAGE_CODE_CONFLICT);
  }
  if (message.includes("bom_lineages_scope_key_uq")) {
    await tx.select({ id: bomLineages.id }).from(bomLineages).where(eq4(bomLineages.scopeKey, scopeKey)).for("update").limit(1);
    throw new BomDomainError("CONFLICT", LINEAGE_SCOPE_CONFLICT);
  }
  throw new BomDomainError("CONFLICT", LINEAGE_SCOPE_CONFLICT);
}
async function readRuleSetIdentity(tx, ruleSetId) {
  const [row] = await tx.select({
    id: bomRuleSets.id,
    lineageId: bomRuleSets.lineageId
  }).from(bomRuleSets).where(eq4(bomRuleSets.id, ruleSetId)).limit(1);
  if (!row) throw new BomDomainError("NOT_FOUND", "\u0645\u062C\u0645\u0648\u0639\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  return row;
}
async function lockRuleSetInLineage(tx, ruleSetId) {
  const identity = await readRuleSetIdentity(tx, ruleSetId);
  const lineage = await lockLineage(tx, identity.lineageId);
  const row = await lockRuleSet(tx, ruleSetId);
  if (row.lineageId !== lineage.id) {
    throw new BomDomainError("CONFLICT", "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0642\u0648\u0627\u0639\u062F \u0644\u0627 \u062A\u062A\u0628\u0639 \u0633\u0644\u0627\u0644\u062A\u0647\u0627");
  }
  return { row, lineage };
}
async function lockRuleSetsForLineage(tx, lineageId) {
  const rows = await tx.select({
    id: bomRuleSets.id,
    lineageId: bomRuleSets.lineageId,
    name: bomRuleSets.name,
    version: bomRuleSets.version,
    status: bomRuleSets.status
  }).from(bomRuleSets).where(eq4(bomRuleSets.lineageId, lineageId)).orderBy(asc(bomRuleSets.id)).for("update");
  return [...rows].sort((left, right) => left.id - right.id);
}
var BOUND_RULE_SCOPE_MISMATCH = "\u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u0645\u0631\u0628\u0648\u0637\u0629 \u0644\u0627 \u062A\u0637\u0627\u0628\u0642 \u0645\u0646\u062A\u062C \u0627\u0644\u0637\u0644\u0628";
function assertBoundLineageScope(lineage, productId2) {
  if (lineage.scopeKey === FACTORY_SCOPE_KEY) {
    if (lineage.scopeKind === "factory" && lineage.productId == null) return;
    throw new BomDomainError("CONFLICT", BOUND_RULE_SCOPE_MISMATCH);
  }
  const expected = bomLineageScope(productId2);
  if (lineage.scopeKey === expected.scopeKey && lineage.scopeKind === "product" && lineage.productId === productId2) {
    return;
  }
  throw new BomDomainError("CONFLICT", BOUND_RULE_SCOPE_MISMATCH);
}
async function updateDraftBomRuleSet(tx, ruleSetId, input, actorStaffUserId, now = Date.now()) {
  requireActor(actorStaffUserId);
  const { row } = await lockRuleSetInLineage(tx, ruleSetId);
  assertDraft(row.status);
  const name = input.name.trim();
  if (name.length === 0 || name.length > 255) {
    throw new BomDomainError("CONFLICT", "\u062A\u0639\u0631\u064A\u0641 \u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0642\u0648\u0627\u0639\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  await tx.update(bomRuleSets).set({ name, updatedAt: now }).where(eq4(bomRuleSets.id, row.id));
  return { ruleSetId: row.id };
}
async function setDraftBomRules(tx, ruleSetId, rules, actorStaffUserId, now = Date.now()) {
  requireActor(actorStaffUserId);
  const { row } = await lockRuleSetInLineage(tx, ruleSetId);
  assertDraft(row.status);
  if (rules.length === 0 || rules.length > 200) {
    throw new BomDomainError("CONFLICT", "\u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
  }
  rules.forEach(assertDraftRule);
  const units = await loadItemUnits(
    tx,
    rules.map((rule) => rule.inventoryItemId)
  );
  await tx.delete(bomRules).where(eq4(bomRules.ruleSetId, row.id));
  for (let index2 = 0; index2 < rules.length; index2 += 1) {
    const rule = rules[index2];
    const expectedUnit = units.get(rule.inventoryItemId);
    if (!expectedUnit) {
      throw new BomDomainError("CONFLICT", "\u0627\u0644\u0645\u0627\u062F\u0629 \u0627\u0644\u062E\u0627\u0645 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    }
    await tx.insert(bomRules).values({
      ruleSetId: row.id,
      inventoryItemId: rule.inventoryItemId,
      sortOrder: index2 + 1,
      enabled: rule.enabled,
      kind: rule.kind,
      quantity: rule.quantity,
      dimensionKey: rule.dimensionKey,
      secondaryDimensionKey: rule.secondaryDimensionKey,
      selectionKey: rule.selectionKey,
      selectionValue: rule.selectionValue,
      appliesPer: rule.appliesPer,
      wasteNumerator: rule.wasteNumerator,
      wasteDenominator: rule.wasteDenominator,
      expectedUnit,
      createdAt: now
    });
  }
  await tx.update(bomRuleSets).set({ updatedAt: now }).where(eq4(bomRuleSets.id, row.id));
  return { ruleCount: rules.length };
}
async function publishBomRuleSet(tx, ruleSetId, actorStaffUserId, now = Date.now()) {
  requireActor(actorStaffUserId);
  const { row, lineage } = await lockRuleSetInLineage(tx, ruleSetId);
  assertDraft(row.status);
  const rules = await loadRules(tx, row.id);
  if (!rules.some((rule) => rule.enabled)) {
    throw new BomDomainError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0646\u0634\u0631 \u0645\u062C\u0645\u0648\u0639\u0629 \u0642\u0648\u0627\u0639\u062F \u0641\u0627\u0631\u063A\u0629");
  }
  rules.forEach(assertDraftRule);
  const units = await loadItemUnits(
    tx,
    rules.map((rule) => rule.inventoryItemId)
  );
  for (const rule of rules) {
    if (units.get(rule.inventoryItemId) !== rule.expectedUnit) {
      throw new BomDomainError("CONFLICT", "\u0648\u062D\u062F\u0629 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0627\u062F\u0629 \u062A\u063A\u064A\u0631\u062A \u0648\u062A\u062D\u062A\u0627\u062C \u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u062C\u062F\u064A\u062F\u0629");
    }
  }
  await tx.update(bomRuleSets).set({
    status: "published",
    publishedByStaffUserId: actorStaffUserId,
    publishedAt: now,
    updatedAt: now
  }).where(eq4(bomRuleSets.id, row.id));
  await tx.insert(auditEvents).values({
    eventType: BOM_RULE_SET_PUBLISHED_EVENT,
    entityType: "bom_rule_set",
    entityId: row.id,
    canonicalNumber: null,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: {
      status: "draft",
      lineageCode: lineage.lineageCode,
      scopeKey: lineage.scopeKey,
      version: row.version
    },
    afterJson: {
      status: "published",
      lineageCode: lineage.lineageCode,
      scopeKey: lineage.scopeKey,
      version: row.version,
      ruleCount: rules.length
    }
  });
  return { ruleSetId: row.id, version: row.version, lineageCode: lineage.lineageCode };
}
async function createNextBomRuleVersion(tx, sourceRuleSetId, actorStaffUserId, now = Date.now()) {
  requireActor(actorStaffUserId);
  const identity = await readRuleSetIdentity(tx, sourceRuleSetId);
  const lineage = await lockLineage(tx, identity.lineageId);
  const family = await lockRuleSetsForLineage(tx, lineage.id);
  const source = family.find((entry) => entry.id === sourceRuleSetId);
  if (!source || source.status !== "published") {
    throw new BomDomainError("CONFLICT", "\u0627\u0644\u0646\u0633\u062E\u0629 \u0627\u0644\u062A\u0627\u0644\u064A\u0629 \u062A\u064F\u0646\u0634\u0623 \u0645\u0646 \u0646\u0633\u062E\u0629 \u0645\u0646\u0634\u0648\u0631\u0629");
  }
  if (family.some((entry) => entry.status === "draft")) {
    throw new BomDomainError("CONFLICT", "\u062A\u0648\u062C\u062F \u0645\u0633\u0648\u062F\u0629 \u0645\u0641\u062A\u0648\u062D\u0629 \u0644\u0647\u0630\u0647 \u0627\u0644\u0642\u0648\u0627\u0639\u062F");
  }
  const nextVersion = Math.max(...family.map((entry) => entry.version)) + 1;
  let ruleSetId = 0;
  try {
    const inserted = await tx.insert(bomRuleSets).values({
      lineageId: source.lineageId,
      name: source.name,
      version: nextVersion,
      status: "draft",
      createdByStaffUserId: actorStaffUserId,
      publishedByStaffUserId: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now
    });
    ruleSetId = insertIdOf2(inserted);
  } catch (error) {
    await throwIfDuplicate(error, "\u062A\u0648\u062C\u062F \u0645\u0633\u0648\u062F\u0629 \u0645\u0641\u062A\u0648\u062D\u0629 \u0644\u0647\u0630\u0647 \u0627\u0644\u0642\u0648\u0627\u0639\u062F");
  }
  if (ruleSetId <= 0) throw new BomDomainError("CONFLICT", "\u062A\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u0646\u0633\u062E\u0629 \u0627\u0644\u0642\u0648\u0627\u0639\u062F");
  const rules = await loadRules(tx, source.id);
  for (const rule of rules) {
    await tx.insert(bomRules).values({
      ruleSetId,
      inventoryItemId: rule.inventoryItemId,
      sortOrder: rule.sortOrder,
      enabled: rule.enabled,
      kind: rule.kind,
      quantity: rule.quantity,
      dimensionKey: rule.dimensionKey,
      secondaryDimensionKey: rule.secondaryDimensionKey,
      selectionKey: rule.selectionKey,
      selectionValue: rule.selectionValue,
      appliesPer: rule.appliesPer,
      wasteNumerator: rule.wasteNumerator,
      wasteDenominator: rule.wasteDenominator,
      expectedUnit: rule.expectedUnit,
      createdAt: now
    });
  }
  return { ruleSetId, version: nextVersion };
}
async function lineageByScope(tx, scopeKey, locking) {
  const query = tx.select({
    id: bomLineages.id,
    lineageCode: bomLineages.lineageCode,
    scopeKind: bomLineages.scopeKind,
    productId: bomLineages.productId,
    scopeKey: bomLineages.scopeKey
  }).from(bomLineages).where(eq4(bomLineages.scopeKey, scopeKey));
  const [lineage] = locking ? await query.for("update").limit(1) : await query.limit(1);
  return lineage ?? null;
}
async function latestPublishedForScope(tx, scopeKey, locking) {
  const lineage = await lineageByScope(tx, scopeKey, locking);
  if (!lineage) return null;
  const ranked = tx.select({
    id: bomRuleSets.id,
    version: bomRuleSets.version,
    status: bomRuleSets.status
  }).from(bomRuleSets).where(
    and3(eq4(bomRuleSets.lineageId, lineage.id), eq4(bomRuleSets.status, "published"))
  ).orderBy(desc(bomRuleSets.version));
  const [version] = locking ? await ranked.for("update").limit(1) : await ranked.limit(1);
  if (!version || version.status !== "published") return null;
  return {
    id: version.id,
    version: version.version,
    lineageCode: lineage.lineageCode,
    scopeKey: lineage.scopeKey
  };
}
async function selectApplicablePublished(tx, productId2, locking) {
  const specific = await latestPublishedForScope(
    tx,
    bomLineageScope(productId2).scopeKey,
    locking
  );
  if (specific) return specific;
  const factory = await latestPublishedForScope(tx, FACTORY_SCOPE_KEY, locking);
  if (!factory) {
    throw new BomDomainError("CONFLICT", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0646\u0633\u062E\u0629 \u0645\u0646\u0634\u0648\u0631\u0629 \u0645\u0646 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F");
  }
  return factory;
}
var UNBOUND_APPROVED_BOM = "\u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0645\u0639\u062A\u0645\u062F \u0628\u0644\u0627 \u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u0645\u0648\u0627\u062F \u0645\u0631\u0628\u0648\u0637\u0629. \u0644\u0627 \u062A\u064F\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0646\u0634\u0648\u0631\u0629 \u0627\u0644\u062D\u0627\u0644\u064A\u0629 \u062A\u0644\u0642\u0627\u0626\u064A\u0627\u064B.";
var PRE_APPROVAL_STATUSES = /* @__PURE__ */ new Set(["draft", "coordinator_review", "admin_review"]);
var SNAPSHOT_AUDIT_MISMATCH = "\u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0645\u0648\u062C\u0648\u062F\u0629 \u0628\u0644\u0627 \u0633\u062C\u0644 \u062A\u062F\u0642\u064A\u0642 \u0645\u0637\u0627\u0628\u0642";
async function evaluateLockedRuleSet(tx, ruleSetId, config, locking = true) {
  let lockedSet;
  let lineage;
  if (locking) {
    try {
      const identity = await readRuleSetIdentity(tx, ruleSetId);
      lineage = await lockLineage(tx, identity.lineageId);
      lockedSet = await lockRuleSet(tx, ruleSetId);
    } catch (error) {
      if (error instanceof BomDomainError && error.code === "NOT_FOUND") {
        throw new BomDomainError("CONFLICT", "\u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u0645\u0631\u0628\u0648\u0637\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
      }
      throw error;
    }
  } else {
    const [row] = await tx.select({
      id: bomRuleSets.id,
      lineageId: bomRuleSets.lineageId,
      name: bomRuleSets.name,
      version: bomRuleSets.version,
      status: bomRuleSets.status
    }).from(bomRuleSets).where(eq4(bomRuleSets.id, ruleSetId)).limit(1);
    if (!row) throw new BomDomainError("CONFLICT", "\u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u0645\u0631\u0628\u0648\u0637\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
    const [found] = await tx.select({
      id: bomLineages.id,
      lineageCode: bomLineages.lineageCode,
      scopeKind: bomLineages.scopeKind,
      productId: bomLineages.productId,
      scopeKey: bomLineages.scopeKey
    }).from(bomLineages).where(eq4(bomLineages.id, row.lineageId)).limit(1);
    if (!found) throw new BomDomainError("CONFLICT", "\u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u0645\u0631\u0628\u0648\u0637\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
    lockedSet = row;
    lineage = found;
  }
  if (lockedSet.lineageId !== lineage.id || lockedSet.status !== "published") {
    throw new BomDomainError("CONFLICT", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0646\u0633\u062E\u0629 \u0645\u0646\u0634\u0648\u0631\u0629 \u0645\u0646 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F");
  }
  assertBoundLineageScope(lineage, config.productId);
  const rules = await loadRules(tx, lockedSet.id, locking);
  const units = await loadItemUnits(
    tx,
    rules.filter((rule) => rule.enabled).map((rule) => rule.inventoryItemId),
    locking
  );
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (units.get(rule.inventoryItemId) !== rule.expectedUnit) {
      throw new BomDomainError("CONFLICT", "\u0648\u062D\u062F\u0629 \u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0627\u062F\u0629 \u062A\u063A\u064A\u0631\u062A \u0648\u062A\u062D\u062A\u0627\u062C \u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u062C\u062F\u064A\u062F\u0629");
    }
  }
  return {
    ruleSetId: lockedSet.id,
    version: lockedSet.version,
    lineageCode: lineage.lineageCode,
    scopeKey: lineage.scopeKey,
    lines: evaluateBomRules(rules, config, units)
  };
}
async function readValidSnapshot(tx, orderId7) {
  const [existing] = await tx.select({
    id: bomSnapshots.id,
    canonicalNumber: bomSnapshots.canonicalNumber,
    ruleSetId: bomSnapshots.ruleSetId,
    lineageCode: bomSnapshots.lineageCode,
    ruleSetVersion: bomSnapshots.ruleSetVersion
  }).from(bomSnapshots).where(eq4(bomSnapshots.doorOrderId, orderId7)).limit(1);
  if (!existing) return { snapshot: null, valid: false };
  const [prior] = await tx.select({ afterJson: auditEvents.afterJson }).from(auditEvents).where(
    and3(
      eq4(auditEvents.entityType, "door_order"),
      eq4(auditEvents.entityId, orderId7),
      eq4(auditEvents.eventType, BOM_SNAPSHOT_CREATED_EVENT)
    )
  ).limit(1);
  return {
    snapshot: existing,
    valid: snapshotIdFromAudit(prior?.afterJson) === existing.id
  };
}
async function previewOrderBomReadiness(tx, orderId7) {
  if (!Number.isInteger(orderId7) || orderId7 <= 0) {
    throw new BomDomainError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  }
  const [order] = await tx.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    productId: doorOrders.productId,
    totalDoors: doorOrders.totalDoors,
    selections: doorOrders.selections,
    dimensions: doorOrders.dimensions,
    approvedBomRuleSetId: doorOrders.approvedBomRuleSetId
  }).from(doorOrders).where(eq4(doorOrders.id, orderId7)).limit(1);
  if (!order) throw new BomDomainError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (!order.canonicalNumber || order.commercialStatus == null) {
    return { ready: false, bound: false, message: "\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0639\u0644\u0649 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629" };
  }
  const bound = order.approvedBomRuleSetId != null;
  try {
    if (order.commercialStatus === "approved") {
      if (order.approvedBomRuleSetId != null) {
        const readiness2 = await evaluateLockedRuleSet(
          tx,
          order.approvedBomRuleSetId,
          readOrderConfiguration(order),
          false
        );
        return {
          ready: true,
          bound: true,
          ruleSetId: readiness2.ruleSetId,
          version: readiness2.version,
          lineageCode: readiness2.lineageCode,
          lineCount: readiness2.lines.length
        };
      }
      const found = await readValidSnapshot(tx, order.id);
      if (found.snapshot && found.valid) {
        const lines = await loadSnapshotLines(tx, found.snapshot.id);
        return {
          ready: true,
          bound: false,
          ruleSetId: found.snapshot.ruleSetId,
          version: found.snapshot.ruleSetVersion,
          lineageCode: found.snapshot.lineageCode,
          lineCount: lines.length
        };
      }
      if (found.snapshot) {
        return { ready: false, bound: false, message: SNAPSHOT_AUDIT_MISMATCH };
      }
      return { ready: false, bound: false, message: UNBOUND_APPROVED_BOM };
    }
    if (!PRE_APPROVAL_STATUSES.has(order.commercialStatus)) {
      return { ready: false, bound, message: "\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0639\u062A\u0645\u0627\u062F \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F" };
    }
    const readiness = await evaluateOrderBomReadiness(tx, order, false);
    return {
      ready: true,
      bound: false,
      ruleSetId: readiness.ruleSetId,
      version: readiness.version,
      lineageCode: readiness.lineageCode,
      lineCount: readiness.lines.length
    };
  } catch (error) {
    if (error instanceof BomDomainError) {
      return { ready: false, bound, message: error.message };
    }
    throw error;
  }
}
async function evaluateOrderBomReadiness(tx, order, locking = true) {
  const config = readOrderConfiguration(order);
  const choice = await selectApplicablePublished(tx, config.productId, locking);
  return evaluateLockedRuleSet(tx, choice.id, config, locking);
}
function snapshotIdFromAudit(afterJson) {
  if (!afterJson || typeof afterJson !== "object" || Array.isArray(afterJson)) return null;
  const snapshotId = Number(afterJson.snapshotId);
  return Number.isInteger(snapshotId) && snapshotId > 0 ? snapshotId : null;
}
async function loadSnapshotLines(tx, snapshotId) {
  const rows = await tx.select({
    id: bomSnapshotLines.id,
    lineNumber: bomSnapshotLines.lineNumber,
    ruleId: bomSnapshotLines.ruleId,
    inventoryItemId: bomSnapshotLines.inventoryItemId,
    requiredQty: bomSnapshotLines.requiredQty,
    unit: bomSnapshotLines.unit
  }).from(bomSnapshotLines).where(eq4(bomSnapshotLines.snapshotId, snapshotId)).orderBy(asc(bomSnapshotLines.lineNumber));
  return rows;
}
async function createOrderBomSnapshot(tx, orderId7, actorStaffUserId, now = Date.now()) {
  requireActor(actorStaffUserId);
  if (!Number.isInteger(orderId7) || orderId7 <= 0) {
    throw new BomDomainError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  }
  const [order] = await tx.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    productId: doorOrders.productId,
    totalDoors: doorOrders.totalDoors,
    selections: doorOrders.selections,
    dimensions: doorOrders.dimensions,
    approvedBomRuleSetId: doorOrders.approvedBomRuleSetId
  }).from(doorOrders).where(eq4(doorOrders.id, orderId7)).for("update").limit(1);
  if (!order) throw new BomDomainError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  const [existing] = await tx.select({
    id: bomSnapshots.id,
    canonicalNumber: bomSnapshots.canonicalNumber,
    ruleSetId: bomSnapshots.ruleSetId,
    lineageCode: bomSnapshots.lineageCode,
    ruleSetVersion: bomSnapshots.ruleSetVersion
  }).from(bomSnapshots).where(eq4(bomSnapshots.doorOrderId, order.id)).for("update").limit(1);
  if (existing) {
    const [prior] = await tx.select({
      id: auditEvents.id,
      afterJson: auditEvents.afterJson
    }).from(auditEvents).where(
      and3(
        eq4(auditEvents.entityType, "door_order"),
        eq4(auditEvents.entityId, order.id),
        eq4(auditEvents.eventType, BOM_SNAPSHOT_CREATED_EVENT)
      )
    ).for("update").limit(1);
    if (!prior || snapshotIdFromAudit(prior.afterJson) !== existing.id) {
      throw new BomDomainError("CONFLICT", "\u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0645\u0648\u062C\u0648\u062F\u0629 \u0628\u0644\u0627 \u0633\u062C\u0644 \u062A\u062F\u0642\u064A\u0642 \u0645\u0637\u0627\u0628\u0642");
    }
    return {
      created: false,
      snapshotId: existing.id,
      orderId: order.id,
      canonicalNumber: existing.canonicalNumber,
      ruleSetId: existing.ruleSetId,
      lineageCode: existing.lineageCode,
      ruleSetVersion: existing.ruleSetVersion,
      lines: await loadSnapshotLines(tx, existing.id)
    };
  }
  if (order.commercialStatus == null) {
    throw new BomDomainError("CONFLICT", "\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0639\u0644\u0649 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629");
  }
  if (order.commercialStatus !== "approved") {
    throw new BomDomainError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0646\u0634\u0627\u0621 \u0644\u0642\u0637\u0629 \u0645\u0648\u0627\u062F \u0625\u0644\u0627 \u0644\u0637\u0644\u0628 \u0645\u0639\u062A\u0645\u062F");
  }
  if (!order.canonicalNumber) {
    throw new BomDomainError("CONFLICT", "\u0627\u0644\u0637\u0644\u0628 \u0628\u0644\u0627 \u0631\u0642\u0645 \u0645\u0631\u062C\u0639\u064A");
  }
  if (order.materialState !== "pending_materials") {
    throw new BomDomainError("CONFLICT", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0644\u0627 \u062A\u0633\u0645\u062D \u0628\u0625\u0646\u0634\u0627\u0621 \u0644\u0642\u0637\u0629");
  }
  if (order.approvedBomRuleSetId == null) {
    throw new BomDomainError("CONFLICT", UNBOUND_APPROVED_BOM);
  }
  const config = readOrderConfiguration(order);
  const readiness = await evaluateLockedRuleSet(tx, order.approvedBomRuleSetId, config);
  const lockedSet = {
    id: readiness.ruleSetId,
    version: readiness.version
  };
  const lineage = { lineageCode: readiness.lineageCode, scopeKey: readiness.scopeKey };
  const computed = readiness.lines;
  let snapshotId = 0;
  try {
    const inserted = await tx.insert(bomSnapshots).values({
      doorOrderId: order.id,
      canonicalNumber: order.canonicalNumber,
      ruleSetId: lockedSet.id,
      lineageCode: lineage.lineageCode,
      ruleSetVersion: lockedSet.version,
      createdByStaffUserId: actorStaffUserId,
      createdAt: now
    });
    snapshotId = insertIdOf2(inserted);
  } catch (error) {
    if (!conflictFromDatabaseError(error)) throw error;
    const [won] = await tx.select({
      id: bomSnapshots.id,
      canonicalNumber: bomSnapshots.canonicalNumber,
      ruleSetId: bomSnapshots.ruleSetId,
      lineageCode: bomSnapshots.lineageCode,
      ruleSetVersion: bomSnapshots.ruleSetVersion
    }).from(bomSnapshots).where(eq4(bomSnapshots.doorOrderId, order.id)).for("update").limit(1);
    const [prior] = won ? await tx.select({ afterJson: auditEvents.afterJson }).from(auditEvents).where(
      and3(
        eq4(auditEvents.entityType, "door_order"),
        eq4(auditEvents.entityId, order.id),
        eq4(auditEvents.eventType, BOM_SNAPSHOT_CREATED_EVENT)
      )
    ).limit(1) : [];
    if (won && snapshotIdFromAudit(prior?.afterJson) === won.id) {
      return {
        created: false,
        snapshotId: won.id,
        orderId: order.id,
        canonicalNumber: won.canonicalNumber,
        ruleSetId: won.ruleSetId,
        lineageCode: won.lineageCode,
        ruleSetVersion: won.ruleSetVersion,
        lines: await loadSnapshotLines(tx, won.id)
      };
    }
    throw new BomDomainError("CONFLICT", "\u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0645\u0648\u062C\u0648\u062F\u0629 \u0628\u0644\u0627 \u0633\u062C\u0644 \u062A\u062F\u0642\u064A\u0642 \u0645\u0637\u0627\u0628\u0642");
  }
  if (snapshotId <= 0) throw new BomDomainError("CONFLICT", "\u062A\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F");
  const lines = [];
  for (let index2 = 0; index2 < computed.length; index2 += 1) {
    const line = computed[index2];
    const lineInsert = await tx.insert(bomSnapshotLines).values({
      snapshotId,
      lineNumber: index2 + 1,
      ruleId: line.ruleId,
      inventoryItemId: line.inventoryItemId,
      requiredQty: line.requiredQty,
      unit: line.unit,
      createdAt: now
    });
    const lineId = insertIdOf2(lineInsert);
    if (lineId <= 0) throw new BomDomainError("CONFLICT", "\u062A\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u0628\u0646\u0648\u062F \u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F");
    lines.push({
      id: lineId,
      lineNumber: index2 + 1,
      ruleId: line.ruleId,
      inventoryItemId: line.inventoryItemId,
      requiredQty: line.requiredQty,
      unit: line.unit
    });
  }
  await tx.insert(auditEvents).values({
    eventType: BOM_SNAPSHOT_CREATED_EVENT,
    entityType: "door_order",
    entityId: order.id,
    canonicalNumber: order.canonicalNumber,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: {
      snapshotId: null,
      commercialStatus: order.commercialStatus,
      materialState: order.materialState
    },
    afterJson: {
      snapshotId,
      ruleSetId: lockedSet.id,
      lineageCode: lineage.lineageCode,
      scopeKey: lineage.scopeKey,
      ruleSetVersion: lockedSet.version,
      lineCount: lines.length,
      commercialStatus: order.commercialStatus,
      materialState: order.materialState
    }
  });
  return {
    created: true,
    snapshotId,
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    ruleSetId: lockedSet.id,
    lineageCode: lineage.lineageCode,
    ruleSetVersion: lockedSet.version,
    lines
  };
}

// server/repeatable-transaction.ts
var REPEATABLE_READ_TRANSACTION = {
  isolationLevel: "repeatable read"
};
async function runRepeatableTransaction(work, retryDeadlock) {
  try {
    return await db.transaction(work, REPEATABLE_READ_TRANSACTION);
  } catch (error) {
    if (!retryDeadlock(error)) throw error;
  }
  return await db.transaction(work, REPEATABLE_READ_TRANSACTION);
}

// server/commercial-order-lifecycle.ts
import { and as and6, eq as eq7 } from "drizzle-orm";

// server/reservation.ts
import { and as and5, asc as asc2, eq as eq6, inArray, or, sql as sql2 } from "drizzle-orm";
import { drizzle as drizzle4 } from "drizzle-orm/mysql2";

// server/advance-payment.ts
import { and as and4, desc as desc2, eq as eq5 } from "drizzle-orm";
import { drizzle as drizzle3 } from "drizzle-orm/mysql2";
var ADVANCE_POLICY_LOCK = "sindian_advance_policy_publish";
var ADVANCE_POLICY_LOCK_TIMEOUT_SECONDS = 15;
var ADVANCE_POLICY_PUBLISHED_EVENT = "advance.policy.published";
var ACCEPTED_TOTAL_SET_EVENT = "order.accepted_total.set";
var PAYMENT_RECORDED_EVENT = "order.payment.recorded";
var CONFIRMED_PAYMENT_REQUIRES_APPROVAL = "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u062F\u0641\u0639\u0629 \u0645\u0624\u0643\u062F\u0629 \u0642\u0628\u0644 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u0627\u0644\u0646\u0647\u0627\u0626\u064A \u0644\u0644\u0637\u0644\u0628 \u0648\u0631\u0628\u0637 \u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F.";
var CONFIRMED_PAYMENT_REQUIRES_ACCEPTED_TOTAL = "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u062F\u0641\u0639\u0629 \u0645\u0624\u0643\u062F\u0629 \u0642\u0628\u0644 \u062A\u062D\u062F\u064A\u062F \u0625\u062C\u0645\u0627\u0644\u064A \u0642\u0628\u0648\u0644 \u062A\u0639\u0627\u0642\u062F\u064A \u0645\u0648\u062C\u0628.";
var CONFIRMED_PAYMENT_EXCEEDS_BALANCE = "\u0645\u0628\u0644\u063A \u0627\u0644\u062F\u0641\u0639\u0629 \u064A\u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u0631\u0635\u064A\u062F \u0627\u0644\u0645\u062A\u0628\u0642\u064A \u0645\u0646 \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u062A\u0639\u0627\u0642\u062F\u064A.";
var CONFIRMED_PAYMENT_SUM_UNVERIFIED = "\u062A\u0639\u0630\u0631 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u062F\u0641\u0639\u0627\u062A \u0627\u0644\u0645\u0624\u0643\u062F\u0629.";
var ACCEPTED_TOTAL_BELOW_PAYMENTS = "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0642\u0628\u0648\u0644 \u0623\u0642\u0644 \u0645\u0646 \u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u062F\u0641\u0639\u0627\u062A \u0627\u0644\u0645\u0624\u0643\u062F\u0629.";
var IDEMPOTENCY_KEY_INVALID = "\u0645\u0641\u062A\u0627\u062D \u0639\u062F\u0645 \u0627\u0644\u062A\u0643\u0631\u0627\u0631 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0628\u0635\u064A\u063A\u0629 UUID \u0635\u0627\u0644\u062D\u0629";
var IDEMPOTENCY_PAYLOAD_MISMATCH = "\u0645\u0641\u062A\u0627\u062D \u0639\u062F\u0645 \u0627\u0644\u062A\u0643\u0631\u0627\u0631 \u0645\u0633\u062A\u062E\u062F\u0645 \u0645\u0633\u0628\u0642\u0627\u064B \u0628\u0628\u064A\u0627\u0646\u0627\u062A \u0645\u062E\u062A\u0644\u0641\u0629";
var IDEMPOTENCY_WINNER_UNVERIFIED = "\u062A\u0639\u0630\u0631 \u062A\u062D\u062F\u064A\u062F \u0627\u0644\u062F\u0641\u0639\u0629 \u0627\u0644\u0645\u0637\u0627\u0628\u0642\u0629 \u0644\u0645\u0641\u062A\u0627\u062D \u0639\u062F\u0645 \u0627\u0644\u062A\u0643\u0631\u0627\u0631\u061B \u064A\u0644\u0632\u0645 \u062A\u0633\u0648\u064A\u0629 \u064A\u062F\u0648\u064A\u0629";
var IDEMPOTENCY_UNIQUE_INDEX = "order_payments_idempotency_key_uq";
var CANONICAL_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function assertCanonicalUuid(value) {
  if (typeof value !== "string" || !CANONICAL_UUID_PATTERN.test(value)) {
    throw new AdvancePaymentError("BAD_REQUEST", IDEMPOTENCY_KEY_INVALID);
  }
  return value;
}
var MAX_SIGNED_BIGINT = 9223372036854775807n;
var BPS_DIVISOR = 10000n;
var ACCEPTED_TOTAL_MATERIAL_STATES = /* @__PURE__ */ new Set(["not_started", "pending_materials"]);
var CLOSED_COMMERCIAL_STATUSES = /* @__PURE__ */ new Set(["rejected", "cancelled"]);
var AdvancePaymentError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AdvancePaymentError";
    this.code = code;
  }
};
function insertIdOf3(result) {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = Number(header?.insertId);
  return Number.isInteger(insertId) && insertId > 0 ? insertId : 0;
}
function databaseErrorParts(error) {
  const found = [];
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    found.push({
      errno: typeof record.errno === "number" ? record.errno : null,
      code: typeof record.code === "string" ? record.code : "",
      message: typeof record.message === "string" ? record.message : ""
    });
    if ("cause" in record) queue.push(record.cause);
  }
  return found;
}
function conflictFromAdvanceDatabaseError(error) {
  for (const part of databaseErrorParts(error)) {
    if (part.errno === 1062 || part.errno === 1205 || part.errno === 1213 || part.code === "ER_DUP_ENTRY" || part.code === "ER_LOCK_WAIT_TIMEOUT" || part.code === "ER_LOCK_DEADLOCK" || part.message.includes("Duplicate entry") || part.message.includes("Lock wait timeout") || part.message.includes("Deadlock found")) {
      return new AdvancePaymentError("CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0639\u0645\u0644\u064A\u0629 \u0627\u0644\u062F\u0641\u0639\u0629 \u0627\u0644\u0645\u0642\u062F\u0645\u0629");
    }
  }
  return null;
}
function rethrowAdvance(error) {
  if (error instanceof AdvancePaymentError) throw error;
  const conflict2 = conflictFromAdvanceDatabaseError(error);
  if (conflict2) {
    if (process.env.PAYMENT_REHEARSAL_DIAGNOSTICS === "1") conflict2.cause = error;
    throw conflict2;
  }
  throw error;
}
function requireActor2(actorStaffUserId) {
  if (!Number.isInteger(actorStaffUserId) || actorStaffUserId <= 0) {
    throw new AdvancePaymentError("CONFLICT", "\u0647\u0648\u064A\u0629 \u0627\u0644\u0645\u0648\u0638\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
  }
}
function minorToString(value) {
  return value.toString(10);
}
function parseExactMinor(value) {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) return null;
    return BigInt(value);
  }
  if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) return BigInt(value);
  return null;
}
function coercePositiveMinor(value) {
  if (typeof value === "number" && !Number.isInteger(value)) {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0627\u0644\u0645\u0628\u0644\u063A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0639\u062F\u062F\u0627\u064B \u0635\u062D\u064A\u062D\u0627\u064B \u0628\u0627\u0644\u0647\u0644\u0644\u0629");
  }
  const parsed = parseExactMinor(value);
  if (parsed == null || parsed <= 0n || parsed > MAX_SIGNED_BIGINT) {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0627\u0644\u0645\u0628\u0644\u063A \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0639\u062F\u062F\u0627\u064B \u0635\u062D\u064A\u062D\u0627\u064B \u0645\u0648\u062C\u0628\u0627\u064B \u0628\u0627\u0644\u0647\u0644\u0644\u0629");
  }
  return parsed;
}
function assertAdvanceBps(value) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 1e4) {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0646\u0633\u0628\u0629 \u0627\u0644\u062F\u0641\u0639\u0629 \u0627\u0644\u0645\u0642\u062F\u0645\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0628\u064A\u0646 0 \u0648 10000 \u0646\u0642\u0637\u0629 \u0623\u0633\u0627\u0633");
  }
  return value;
}
function requiredAdvanceMinor(acceptedTotalMinor, requiredAdvanceBps) {
  if (typeof acceptedTotalMinor !== "bigint") {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0642\u0628\u0648\u0644 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const bps = assertAdvanceBps(requiredAdvanceBps);
  if (acceptedTotalMinor < 0n || acceptedTotalMinor > MAX_SIGNED_BIGINT) {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0642\u0628\u0648\u0644 \u062E\u0627\u0631\u062C \u0627\u0644\u0646\u0637\u0627\u0642 \u0627\u0644\u0645\u0633\u0645\u0648\u062D");
  }
  const required = (acceptedTotalMinor * BigInt(bps) + BPS_DIVISOR - 1n) / BPS_DIVISOR;
  if (required > MAX_SIGNED_BIGINT) {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0627\u0644\u062F\u0641\u0639\u0629 \u0627\u0644\u0645\u0642\u062F\u0645\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u062A\u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u0646\u0637\u0627\u0642 \u0627\u0644\u0645\u0633\u0645\u0648\u062D");
  }
  return required;
}
function remainingAdvanceMinor(required, paid) {
  if (paid >= required) return 0n;
  return required - paid;
}
function normalizeReference(reference) {
  if (reference == null) return null;
  if (typeof reference !== "string") {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0645\u0631\u062C\u0639 \u0627\u0644\u062F\u0641\u0639\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const trimmed = reference.trim();
  if (!trimmed) return null;
  if (trimmed.length > 128) {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0645\u0631\u062C\u0639 \u0627\u0644\u062F\u0641\u0639\u0629 \u0623\u0637\u0648\u0644 \u0645\u0646 \u0627\u0644\u062D\u062F \u0627\u0644\u0645\u0633\u0645\u0648\u062D");
  }
  return trimmed;
}
function closedEligibility(reason, partial = {}) {
  return {
    eligible: false,
    reason,
    acceptedTotalMinor: partial.acceptedTotalMinor ?? null,
    currentAdvancePolicyId: partial.currentAdvancePolicyId ?? null,
    requiredAdvanceBps: partial.requiredAdvanceBps ?? null,
    requiredAdvanceMinor: null,
    totalPaidMinor: partial.totalPaidMinor ?? null,
    remainingAdvanceMinor: null,
    advanceSatisfied: false,
    fullyPaid: partial.fullyPaid ?? false
  };
}
async function lockOrder(tx, orderId7) {
  const [order] = await tx.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor
  }).from(doorOrders).where(eq5(doorOrders.id, orderId7)).for("update").limit(1);
  return order ?? null;
}
async function lockPaymentOrder(tx, orderId7) {
  const [order] = await tx.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor,
    approvedBomRuleSetId: doorOrders.approvedBomRuleSetId
  }).from(doorOrders).where(eq5(doorOrders.id, orderId7)).for("update").limit(1);
  return order ?? null;
}
function assertLifecycleOrder(order, blockedCommercial) {
  if (!order.canonicalNumber || order.commercialStatus == null) {
    throw new AdvancePaymentError("CONFLICT", "\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0639\u0644\u0649 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629");
  }
  if (blockedCommercial && CLOSED_COMMERCIAL_STATUSES.has(order.commercialStatus)) {
    throw new AdvancePaymentError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0646\u0641\u064A\u0630 \u0647\u0630\u0627 \u0627\u0644\u0625\u062C\u0631\u0627\u0621 \u0639\u0644\u0649 \u0637\u0644\u0628 \u0645\u0631\u0641\u0648\u0636 \u0623\u0648 \u0645\u0644\u063A\u0649");
  }
}
async function assertConfirmedPaymentAllowed(tx, order) {
  assertLifecycleOrder(order, true);
  const ruleSetId = order.approvedBomRuleSetId;
  if (order.commercialStatus !== "approved" || ruleSetId == null || !Number.isInteger(ruleSetId) || ruleSetId <= 0) {
    throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_REQUIRES_APPROVAL);
  }
  const [ruleSet] = await tx.select({ id: bomRuleSets.id }).from(bomRuleSets).where(eq5(bomRuleSets.id, ruleSetId)).limit(1);
  if (!ruleSet || ruleSet.id !== ruleSetId) {
    throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_REQUIRES_APPROVAL);
  }
}
async function acceptedTotalAuditMatches(tx, orderId7, acceptedTotalMinor) {
  const [prior] = await tx.select({
    id: auditEvents.id,
    afterJson: auditEvents.afterJson
  }).from(auditEvents).where(
    and4(
      eq5(auditEvents.entityType, "door_order"),
      eq5(auditEvents.entityId, orderId7),
      eq5(auditEvents.eventType, ACCEPTED_TOTAL_SET_EVENT)
    )
  ).for("update").limit(1);
  if (!prior) return false;
  const after = prior.afterJson;
  return after?.acceptedTotalMinor === minorToString(acceptedTotalMinor);
}
async function publishAdvancePolicyInTx(tx, actorStaffUserId, requiredAdvanceBps, now) {
  const [current] = await tx.select({
    id: advancePolicies.id,
    requiredAdvanceBps: advancePolicies.requiredAdvanceBps
  }).from(advancePolicies).where(eq5(advancePolicies.isCurrent, 1)).for("update").limit(1);
  if (current) {
    await tx.update(advancePolicies).set({ isCurrent: null, supersededAt: now }).where(eq5(advancePolicies.id, current.id));
  }
  const inserted = await tx.insert(advancePolicies).values({
    requiredAdvanceBps,
    publishedByStaffUserId: actorStaffUserId,
    publishedAt: now,
    supersededAt: null,
    isCurrent: 1
  });
  const policyId = insertIdOf3(inserted);
  if (policyId <= 0) throw new Error("advance policy id was not created");
  await tx.insert(auditEvents).values({
    eventType: ADVANCE_POLICY_PUBLISHED_EVENT,
    entityType: "advance_policy",
    entityId: policyId,
    canonicalNumber: null,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: current ? { policyId: current.id } : null,
    afterJson: {
      policyId,
      requiredAdvanceBps,
      previousPolicyId: current?.id ?? null
    }
  });
  return { policyId, requiredAdvanceBps, previousPolicyId: current?.id ?? null };
}
async function publishAdvancePolicy(actorStaffUserId, requiredAdvanceBpsInput, now = Date.now()) {
  requireActor2(actorStaffUserId);
  const requiredAdvanceBps = assertAdvanceBps(requiredAdvanceBpsInput);
  const conn = await pool.getConnection();
  let locked = false;
  try {
    const [rows] = await conn.query("SELECT GET_LOCK(?, ?) AS locked", [
      ADVANCE_POLICY_LOCK,
      ADVANCE_POLICY_LOCK_TIMEOUT_SECONDS
    ]);
    locked = Number(rows[0]?.locked) === 1;
    if (!locked) {
      throw new AdvancePaymentError("CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0646\u0634\u0631 \u0633\u064A\u0627\u0633\u0629 \u0627\u0644\u062F\u0641\u0639\u0629 \u0627\u0644\u0645\u0642\u062F\u0645\u0629");
    }
    const txDb = drizzle3(conn, { schema: schema_exports, mode: "default" });
    try {
      return await txDb.transaction(
        (tx) => publishAdvancePolicyInTx(tx, actorStaffUserId, requiredAdvanceBps, now)
      );
    } catch (error) {
      throw rethrowAdvance(error);
    }
  } finally {
    if (!locked) {
      conn.release();
    } else {
      try {
        const [rows] = await conn.query("SELECT RELEASE_LOCK(?) AS released", [ADVANCE_POLICY_LOCK]);
        const released = rows[0]?.released;
        if (Number(released) === 1) conn.release();
        else conn.destroy();
      } catch {
        conn.destroy();
      }
    }
  }
}
async function setOrderAcceptedTotal(actorStaffUserId, orderId7, acceptedTotalMinorInput, now = Date.now()) {
  requireActor2(actorStaffUserId);
  if (!Number.isInteger(orderId7) || orderId7 <= 0) {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const acceptedTotalMinor = coercePositiveMinor(acceptedTotalMinorInput);
  try {
    return await db.transaction(async (tx) => {
      const order = await lockOrder(tx, orderId7);
      if (!order) throw new AdvancePaymentError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      assertLifecycleOrder(order, true);
      if (!ACCEPTED_TOTAL_MATERIAL_STATES.has(order.materialState ?? "")) {
        throw new AdvancePaymentError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u062D\u062F\u064A\u062F \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0642\u0628\u0648\u0644 \u0628\u0639\u062F \u0628\u062F\u0621 \u062D\u062C\u0632 \u0627\u0644\u0645\u0648\u0627\u062F");
      }
      if (order.acceptedTotalMinor != null) {
        const current = parseExactMinor(order.acceptedTotalMinor);
        if (current == null || current !== acceptedTotalMinor) {
          throw new AdvancePaymentError("CONFLICT", "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0642\u0628\u0648\u0644 \u0645\u062D\u062F\u062F \u0645\u0633\u0628\u0642\u0627\u064B \u0648\u0644\u0627 \u064A\u062A\u063A\u064A\u0631");
        }
        const proven = await acceptedTotalAuditMatches(tx, order.id, acceptedTotalMinor);
        if (!proven) {
          throw new AdvancePaymentError("CONFLICT", "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0642\u0628\u0648\u0644 \u0628\u0644\u0627 \u0633\u062C\u0644 \u062A\u062F\u0642\u064A\u0642 \u0645\u0637\u0627\u0628\u0642");
        }
        return {
          applied: false,
          orderId: order.id,
          canonicalNumber: order.canonicalNumber,
          acceptedTotalMinor: minorToString(acceptedTotalMinor)
        };
      }
      const alreadyPaid = await readConfirmedPaidMinor(tx, order.id);
      if (acceptedTotalMinor < alreadyPaid) {
        throw new AdvancePaymentError("CONFLICT", ACCEPTED_TOTAL_BELOW_PAYMENTS);
      }
      await tx.update(doorOrders).set({ acceptedTotalMinor, updatedAt: now }).where(eq5(doorOrders.id, order.id));
      await tx.insert(auditEvents).values({
        eventType: ACCEPTED_TOTAL_SET_EVENT,
        entityType: "door_order",
        entityId: order.id,
        canonicalNumber: order.canonicalNumber,
        actorStaffUserId,
        occurredAt: now,
        beforeJson: { acceptedTotalMinor: null },
        afterJson: { acceptedTotalMinor: minorToString(acceptedTotalMinor) }
      });
      return {
        applied: true,
        orderId: order.id,
        canonicalNumber: order.canonicalNumber,
        acceptedTotalMinor: minorToString(acceptedTotalMinor)
      };
    });
  } catch (error) {
    rethrowAdvance(error);
  }
}
async function recordConfirmedPayment(actorStaffUserId, orderId7, amountMinorInput, referenceInput, idempotencyKeyInput, now = Date.now()) {
  requireActor2(actorStaffUserId);
  if (!Number.isInteger(orderId7) || orderId7 <= 0) {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const amountMinor = coercePositiveMinor(amountMinorInput);
  const reference = normalizeReference(referenceInput);
  const idempotencyKey3 = assertCanonicalUuid(idempotencyKeyInput);
  try {
    return await db.transaction(async (tx) => {
      const order = await lockPaymentOrder(tx, orderId7);
      if (!order) throw new AdvancePaymentError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      const [existing] = await tx.select({
        id: orderPayments.id,
        doorOrderId: orderPayments.doorOrderId,
        amountMinor: orderPayments.amountMinor,
        reference: orderPayments.reference,
        recordedByStaffUserId: orderPayments.recordedByStaffUserId
      }).from(orderPayments).where(eq5(orderPayments.idempotencyKey, idempotencyKey3)).for("update").limit(1);
      if (existing) {
        const matches = existing.doorOrderId === order.id && parseExactMinor(existing.amountMinor) === amountMinor && (existing.reference ?? null) === reference && existing.recordedByStaffUserId === actorStaffUserId;
        if (matches) {
          return {
            paymentId: existing.id,
            orderId: order.id,
            canonicalNumber: order.canonicalNumber,
            amountMinor: minorToString(amountMinor),
            replayed: true
          };
        }
        throw new AdvancePaymentError("CONFLICT", IDEMPOTENCY_PAYLOAD_MISMATCH);
      }
      await assertConfirmedPaymentAllowed(tx, order);
      const acceptedTotalMinor = requirePositiveAcceptedTotal(order.acceptedTotalMinor);
      const alreadyPaid = await readConfirmedPaidMinor(tx, order.id);
      if (alreadyPaid > acceptedTotalMinor || amountMinor > acceptedTotalMinor - alreadyPaid) {
        throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_EXCEEDS_BALANCE);
      }
      const inserted = await tx.insert(orderPayments).values({
        doorOrderId: order.id,
        amountMinor,
        reference,
        idempotencyKey: idempotencyKey3,
        recordedByStaffUserId: actorStaffUserId,
        receivedAt: now,
        createdAt: now
      });
      const paymentId = insertIdOf3(inserted);
      if (paymentId <= 0) throw new Error("order payment id was not created");
      await tx.insert(auditEvents).values({
        eventType: PAYMENT_RECORDED_EVENT,
        entityType: "door_order",
        entityId: order.id,
        canonicalNumber: order.canonicalNumber,
        actorStaffUserId,
        occurredAt: now,
        beforeJson: null,
        afterJson: {
          paymentId,
          amountMinor: minorToString(amountMinor),
          idempotencyKey: idempotencyKey3
        }
      });
      return {
        paymentId,
        orderId: order.id,
        canonicalNumber: order.canonicalNumber,
        amountMinor: minorToString(amountMinor),
        replayed: false
      };
    });
  } catch (error) {
    if (isIdempotencyUniqueViolation(error)) {
      const [winner] = await db.select({
        id: orderPayments.id,
        doorOrderId: orderPayments.doorOrderId,
        amountMinor: orderPayments.amountMinor,
        reference: orderPayments.reference,
        recordedByStaffUserId: orderPayments.recordedByStaffUserId,
        idempotencyKey: orderPayments.idempotencyKey
      }).from(orderPayments).where(eq5(orderPayments.idempotencyKey, idempotencyKey3)).limit(1);
      const winnerAmount = winner ? parseExactMinor(winner.amountMinor) : null;
      const matches = winner != null && winner.idempotencyKey === idempotencyKey3 && winner.doorOrderId === orderId7 && winnerAmount === amountMinor && (winner.reference ?? null) === reference && winner.recordedByStaffUserId === actorStaffUserId;
      if (!winner || !matches) {
        throw new AdvancePaymentError(
          "CONFLICT",
          winner ? IDEMPOTENCY_PAYLOAD_MISMATCH : IDEMPOTENCY_WINNER_UNVERIFIED
        );
      }
      const [order] = await db.select({ canonicalNumber: doorOrders.canonicalNumber }).from(doorOrders).where(eq5(doorOrders.id, orderId7)).limit(1);
      if (!order?.canonicalNumber) {
        throw new AdvancePaymentError("CONFLICT", IDEMPOTENCY_WINNER_UNVERIFIED);
      }
      return {
        paymentId: winner.id,
        orderId: orderId7,
        canonicalNumber: order.canonicalNumber,
        amountMinor: minorToString(amountMinor),
        replayed: true
      };
    }
    rethrowAdvance(error);
  }
}
function isIdempotencyUniqueViolation(error) {
  return databaseErrorParts(error).some((part) => {
    const duplicate = part.errno === 1062 || part.code === "ER_DUP_ENTRY";
    return duplicate && part.message.includes(IDEMPOTENCY_UNIQUE_INDEX);
  });
}
function requirePositiveAcceptedTotal(value) {
  const accepted = parseExactMinor(value);
  if (accepted == null || accepted <= 0n || accepted > MAX_SIGNED_BIGINT) {
    throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_REQUIRES_ACCEPTED_TOTAL);
  }
  return accepted;
}
async function readConfirmedPaidMinor(reader, orderId7) {
  const paid = await sumConfirmedPayments(reader, orderId7);
  if (paid == null) {
    throw new AdvancePaymentError("CONFLICT", CONFIRMED_PAYMENT_SUM_UNVERIFIED);
  }
  return paid;
}
async function sumConfirmedPayments(reader, orderId7) {
  const rows = await reader.select({ amountMinor: orderPayments.amountMinor }).from(orderPayments).where(eq5(orderPayments.doorOrderId, orderId7));
  let total = 0n;
  for (const row of rows) {
    const amount = parseExactMinor(row.amountMinor);
    if (amount == null || amount <= 0n) return null;
    total += amount;
    if (total > MAX_SIGNED_BIGINT) return null;
  }
  return total;
}
async function readAdvanceEligibility(reader, orderId7) {
  if (!Number.isInteger(orderId7) || orderId7 <= 0) {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const [order] = await reader.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor
  }).from(doorOrders).where(eq5(doorOrders.id, orderId7)).limit(1);
  if (!order) throw new AdvancePaymentError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (!order.canonicalNumber || order.commercialStatus == null) {
    return closedEligibility("not_lifecycle_managed");
  }
  const totalPaid = await sumConfirmedPayments(reader, order.id);
  if (totalPaid == null) return closedEligibility("overflow");
  const totalPaidMinor = minorToString(totalPaid);
  const [policy] = await reader.select({
    id: advancePolicies.id,
    requiredAdvanceBps: advancePolicies.requiredAdvanceBps
  }).from(advancePolicies).where(eq5(advancePolicies.isCurrent, 1)).limit(1);
  if (order.acceptedTotalMinor == null) {
    return closedEligibility("missing_accepted_total", {
      currentAdvancePolicyId: policy?.id ?? null,
      totalPaidMinor
    });
  }
  const accepted = parseExactMinor(order.acceptedTotalMinor);
  if (accepted == null || accepted <= 0n || accepted > MAX_SIGNED_BIGINT) {
    return closedEligibility("invalid_accepted_total", {
      currentAdvancePolicyId: policy?.id ?? null,
      totalPaidMinor
    });
  }
  const acceptedTotalMinor = minorToString(accepted);
  const fullyPaid = totalPaid >= accepted;
  if (!policy) {
    return closedEligibility("missing_advance_policy", {
      acceptedTotalMinor,
      totalPaidMinor,
      fullyPaid
    });
  }
  if (!Number.isInteger(policy.requiredAdvanceBps) || policy.requiredAdvanceBps < 0 || policy.requiredAdvanceBps > 1e4) {
    return closedEligibility("invalid_advance_policy", {
      acceptedTotalMinor,
      currentAdvancePolicyId: policy.id,
      totalPaidMinor,
      fullyPaid
    });
  }
  let required;
  try {
    required = requiredAdvanceMinor(accepted, policy.requiredAdvanceBps);
  } catch (error) {
    if (error instanceof AdvancePaymentError) {
      return closedEligibility("overflow", {
        acceptedTotalMinor,
        currentAdvancePolicyId: policy.id,
        requiredAdvanceBps: policy.requiredAdvanceBps,
        totalPaidMinor,
        fullyPaid
      });
    }
    throw error;
  }
  const remaining = remainingAdvanceMinor(required, totalPaid);
  return {
    eligible: true,
    reason: null,
    acceptedTotalMinor,
    currentAdvancePolicyId: policy.id,
    requiredAdvanceBps: policy.requiredAdvanceBps,
    requiredAdvanceMinor: minorToString(required),
    totalPaidMinor,
    remainingAdvanceMinor: minorToString(remaining),
    advanceSatisfied: totalPaid >= required,
    fullyPaid
  };
}
var PAYMENT_DESK_HISTORY_LIMIT = 100;
var PAYMENT_DESK_PAID_EXCEEDS_TOTAL = "\u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u062F\u0641\u0639\u0627\u062A \u0627\u0644\u0645\u0624\u0643\u062F\u0629 \u064A\u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u062A\u0639\u0627\u0642\u062F\u064A\u061B \u064A\u0644\u0632\u0645 \u062A\u062F\u0642\u064A\u0642 \u0627\u0644\u0633\u062C\u0644 \u0642\u0628\u0644 \u0623\u064A \u0625\u062C\u0631\u0627\u0621.";
var PAYMENT_DESK_FULLY_PAID = "\u062A\u0645 \u0633\u062F\u0627\u062F \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u062A\u0639\u0627\u0642\u062F\u064A \u0628\u0627\u0644\u0643\u0627\u0645\u0644.";
var ACCEPTED_TOTAL_ALREADY_SET = "\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0642\u0628\u0648\u0644 \u0645\u062D\u062F\u062F \u0645\u0633\u0628\u0642\u0627\u064B \u0648\u0644\u0627 \u064A\u062A\u063A\u064A\u0631";
var ACCEPTED_TOTAL_RESERVATION_STARTED = "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u062D\u062F\u064A\u062F \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0642\u0628\u0648\u0644 \u0628\u0639\u062F \u0628\u062F\u0621 \u062D\u062C\u0632 \u0627\u0644\u0645\u0648\u0627\u062F";
var CANONICAL_LOOKUP_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+){1,4}$/;
function normalizeCanonicalLookup(value) {
  if (typeof value !== "string") {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0645\u0631\u062C\u0639\u064A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const normalized = value.trim().toUpperCase();
  if (!normalized || normalized.length > 32 || !CANONICAL_LOOKUP_PATTERN.test(normalized)) {
    throw new AdvancePaymentError("BAD_REQUEST", "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0645\u0631\u062C\u0639\u064A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  return normalized;
}
async function readPaymentDesk(reader, canonicalNumberInput) {
  const canonicalNumber = normalizeCanonicalLookup(canonicalNumberInput);
  const [order] = await reader.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    customerName: doorOrders.customerName,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor,
    approvedBomRuleSetId: doorOrders.approvedBomRuleSetId
  }).from(doorOrders).where(eq5(doorOrders.canonicalNumber, canonicalNumber)).limit(1);
  if (!order || !order.canonicalNumber) {
    throw new AdvancePaymentError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  }
  const totalPaid = await sumConfirmedPayments(reader, order.id);
  const historyRows = await reader.select({
    id: orderPayments.id,
    amountMinor: orderPayments.amountMinor,
    reference: orderPayments.reference,
    receivedAt: orderPayments.receivedAt
  }).from(orderPayments).where(eq5(orderPayments.doorOrderId, order.id)).orderBy(desc2(orderPayments.receivedAt), desc2(orderPayments.id)).limit(PAYMENT_DESK_HISTORY_LIMIT + 1);
  const payments = historyRows.slice(0, PAYMENT_DESK_HISTORY_LIMIT).map((row) => {
    const amount = parseExactMinor(row.amountMinor);
    return {
      id: row.id,
      amountMinor: amount != null && amount > 0n && amount <= MAX_SIGNED_BIGINT ? minorToString(amount) : null,
      reference: row.reference ?? null,
      receivedAt: Number(row.receivedAt)
    };
  });
  const acceptedRaw = order.acceptedTotalMinor;
  const acceptedParsed = acceptedRaw == null ? null : parseExactMinor(acceptedRaw);
  const accepted = acceptedParsed != null && acceptedParsed > 0n && acceptedParsed <= MAX_SIGNED_BIGINT ? acceptedParsed : null;
  const paymentOrder = {
    id: order.id,
    canonicalNumber: order.canonicalNumber,
    commercialStatus: order.commercialStatus,
    materialState: order.materialState,
    acceptedTotalMinor: order.acceptedTotalMinor,
    approvedBomRuleSetId: order.approvedBomRuleSetId
  };
  let recordPaymentBlockReason = null;
  try {
    await assertConfirmedPaymentAllowed(reader, paymentOrder);
  } catch (error) {
    if (!(error instanceof AdvancePaymentError)) throw error;
    recordPaymentBlockReason = error.message;
  }
  if (recordPaymentBlockReason == null && accepted == null) {
    recordPaymentBlockReason = CONFIRMED_PAYMENT_REQUIRES_ACCEPTED_TOTAL;
  }
  if (recordPaymentBlockReason == null && totalPaid == null) {
    recordPaymentBlockReason = CONFIRMED_PAYMENT_SUM_UNVERIFIED;
  }
  if (recordPaymentBlockReason == null && accepted != null && totalPaid != null) {
    if (totalPaid > accepted) recordPaymentBlockReason = PAYMENT_DESK_PAID_EXCEEDS_TOTAL;
    else if (totalPaid === accepted) recordPaymentBlockReason = PAYMENT_DESK_FULLY_PAID;
  }
  let setAcceptedTotalBlockReason = null;
  try {
    assertLifecycleOrder(paymentOrder, true);
  } catch (error) {
    if (!(error instanceof AdvancePaymentError)) throw error;
    setAcceptedTotalBlockReason = error.message;
  }
  if (setAcceptedTotalBlockReason == null && acceptedRaw != null) {
    setAcceptedTotalBlockReason = ACCEPTED_TOTAL_ALREADY_SET;
  }
  if (setAcceptedTotalBlockReason == null && !ACCEPTED_TOTAL_MATERIAL_STATES.has(order.materialState ?? "")) {
    setAcceptedTotalBlockReason = ACCEPTED_TOTAL_RESERVATION_STARTED;
  }
  if (setAcceptedTotalBlockReason == null && totalPaid == null) {
    setAcceptedTotalBlockReason = CONFIRMED_PAYMENT_SUM_UNVERIFIED;
  }
  const financialDataVerified = accepted != null && totalPaid != null && totalPaid <= accepted;
  return {
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    customerName: order.customerName,
    commercialStatus: order.commercialStatus,
    materialState: order.materialState,
    acceptedTotalMinor: accepted != null ? minorToString(accepted) : null,
    totalPaidMinor: totalPaid != null ? minorToString(totalPaid) : null,
    remainingMinor: financialDataVerified ? minorToString(accepted - totalPaid) : null,
    financialDataVerified,
    payments,
    paymentsTruncated: historyRows.length > PAYMENT_DESK_HISTORY_LIMIT,
    canRecordPayment: recordPaymentBlockReason == null,
    recordPaymentBlockReason,
    canSetAcceptedTotal: setAcceptedTotalBlockReason == null,
    setAcceptedTotalBlockReason,
    minimumAcceptedTotalMinor: setAcceptedTotalBlockReason == null && totalPaid != null && totalPaid > 0n ? minorToString(totalPaid) : null
  };
}

// server/reservation.ts
var RESERVATION_ALLOCATOR_LOCK = "sindian_inventory_reservation_allocator";
var LOCK_TIMEOUT_SECONDS = 15;
var RESERVATION_ALLOCATED_EVENT = "order.reservation.allocated";
var RESERVATION_REALLOCATED_EVENT = "order.reservation.reallocated";
var RESERVATION_PRIORITY_EVENT = "order.reservation_priority.overridden";
var RESERVATION_CACHE_REPAIRED_EVENT = "inventory.reservation_cache.repaired";
var RESERVABLE_MATERIAL_STATES = /* @__PURE__ */ new Set([
  "pending_materials",
  "partially_reserved",
  "fully_reserved"
]);
var ReservationError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ReservationError";
    this.code = code;
  }
};
var RESERVABLE_MATERIAL_STATE_LIST = [
  "pending_materials",
  "partially_reserved",
  "fully_reserved"
];
function isReservableMaterialState(value) {
  return RESERVABLE_MATERIAL_STATES.has(value);
}
function databaseErrorParts2(error) {
  const found = [];
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    found.push({
      errno: typeof record.errno === "number" ? record.errno : null,
      code: typeof record.code === "string" ? record.code : "",
      sqlState: typeof record.sqlState === "string" ? record.sqlState : ""
    });
    if ("cause" in record) queue.push(record.cause);
  }
  return found;
}
function conflictFromReservationDatabaseError(error) {
  for (const part of databaseErrorParts2(error)) {
    if (part.errno === 1062 || part.errno === 1205 || part.errno === 1213 || part.errno === 1644 || part.errno === 3819 || part.sqlState === "45000" || part.code === "ER_DUP_ENTRY" || part.code === "ER_LOCK_WAIT_TIMEOUT" || part.code === "ER_LOCK_DEADLOCK" || part.code === "ER_SIGNAL_EXCEPTION" || part.code === "ER_CHECK_CONSTRAINT_VIOLATED") {
      return new ReservationError("CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u062D\u062C\u0632 \u0627\u0644\u0645\u062E\u0632\u0648\u0646");
    }
  }
  return null;
}
function rethrowReservation(error) {
  if (error instanceof ReservationError) throw error;
  if (error instanceof AdvancePaymentError) {
    throw new ReservationError("CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u062D\u062C\u0632 \u0627\u0644\u0645\u062E\u0632\u0648\u0646");
  }
  const conflict2 = conflictFromReservationDatabaseError(error);
  if (conflict2) throw conflict2;
  throw error;
}
function corruptOlder() {
  throw new ReservationError("CONFLICT", "\u062D\u0627\u0644\u0629 \u062D\u062C\u0632 \u0637\u0644\u0628 \u0623\u0642\u062F\u0645 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
}
function requireActor3(actorStaffUserId) {
  if (!Number.isInteger(actorStaffUserId) || actorStaffUserId <= 0) {
    throw new ReservationError("CONFLICT", "\u0647\u0648\u064A\u0629 \u0627\u0644\u0645\u0648\u0638\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
  }
}
function insertIdOf4(result) {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = Number(header?.insertId);
  return Number.isInteger(insertId) && insertId > 0 ? insertId : 0;
}
function legalAllocation(physicalFree, olderUnmet, unmet) {
  return Math.max(0, Math.min(unmet, physicalFree - olderUnmet));
}
function deriveMaterialState(lines) {
  if (lines.length === 0) return "pending_materials";
  const allFull = lines.every((line) => line.reservedQty === line.requiredQty);
  const allEmpty = lines.every((line) => line.reservedQty === 0);
  if (allFull) return "fully_reserved";
  if (allEmpty) return "pending_materials";
  return "partially_reserved";
}
async function withReservationAllocator(work) {
  const conn = await pool.getConnection();
  let locked = false;
  try {
    const [rows] = await conn.query("SELECT GET_LOCK(?, ?) AS locked", [
      RESERVATION_ALLOCATOR_LOCK,
      LOCK_TIMEOUT_SECONDS
    ]);
    locked = Number(rows[0]?.locked) === 1;
    if (!locked) throw new ReservationError("CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u062D\u062C\u0632 \u0627\u0644\u0645\u062E\u0632\u0648\u0646");
    const connDb = drizzle4(conn, { schema: schema_exports, mode: "default" });
    return await work(connDb);
  } catch (error) {
    throw rethrowReservation(error);
  } finally {
    if (!locked) {
      conn.release();
    } else {
      try {
        const [rows] = await conn.query("SELECT RELEASE_LOCK(?) AS released", [
          RESERVATION_ALLOCATOR_LOCK
        ]);
        if (Number(rows[0]?.released) === 1) conn.release();
        else conn.destroy();
      } catch {
        conn.destroy();
      }
    }
  }
}
async function paidMinor(reader, orderId7) {
  const rows = await reader.select({ amountMinor: orderPayments.amountMinor }).from(orderPayments).where(eq6(orderPayments.doorOrderId, orderId7));
  let total = 0n;
  for (const row of rows) {
    const amount = typeof row.amountMinor === "bigint" ? row.amountMinor : null;
    if (amount == null || amount <= 0n) {
      throw new ReservationError("CONFLICT", "\u062F\u0641\u0639\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
    }
    total += amount;
  }
  return total;
}
async function policyBps(reader, policyId) {
  const [policy] = await reader.select({
    id: advancePolicies.id,
    requiredAdvanceBps: advancePolicies.requiredAdvanceBps
  }).from(advancePolicies).where(eq6(advancePolicies.id, policyId)).limit(1);
  if (!policy) return null;
  if (!Number.isInteger(policy.requiredAdvanceBps) || policy.requiredAdvanceBps < 0 || policy.requiredAdvanceBps > 1e4) {
    return null;
  }
  return policy.requiredAdvanceBps;
}
async function currentPolicy(reader) {
  const [policy] = await reader.select({
    id: advancePolicies.id,
    requiredAdvanceBps: advancePolicies.requiredAdvanceBps
  }).from(advancePolicies).where(eq6(advancePolicies.isCurrent, 1)).limit(1);
  if (!policy) return null;
  if (!Number.isInteger(policy.requiredAdvanceBps) || policy.requiredAdvanceBps < 0 || policy.requiredAdvanceBps > 1e4) {
    return null;
  }
  return { id: policy.id, bps: policy.requiredAdvanceBps };
}
function advanceMet(accepted, bps, paid) {
  return paid >= requiredAdvanceMinor(accepted, bps);
}
async function orderAdvanceMet(reader, order, current) {
  if (order.acceptedTotalMinor == null || order.acceptedTotalMinor <= 0n) {
    return { met: false, policyId: null };
  }
  const policyId = order.reservationAdvancePolicyId ?? current?.id ?? null;
  if (policyId == null) return { met: false, policyId: null };
  const bps = order.reservationAdvancePolicyId != null ? await policyBps(reader, order.reservationAdvancePolicyId) : current?.bps ?? null;
  if (bps == null) return { met: false, policyId };
  const paid = await paidMinor(reader, order.id);
  return { met: advanceMet(order.acceptedTotalMinor, bps, paid), policyId };
}
function snapshotAuditMatches(afterJson, snapshotId) {
  const after = afterJson;
  return after?.snapshotId === snapshotId;
}
async function loadLinesForItems(tx, itemIds) {
  if (itemIds.length === 0) return [];
  return tx.select({
    id: reservationLines.id,
    doorOrderId: reservationLines.doorOrderId,
    bomSnapshotLineId: reservationLines.bomSnapshotLineId,
    inventoryItemId: reservationLines.inventoryItemId,
    reservedQty: reservationLines.reservedQty,
    status: reservationLines.status
  }).from(reservationLines).where(inArray(reservationLines.inventoryItemId, itemIds));
}
async function reserveOrder(actorStaffUserId, orderId7, now = Date.now()) {
  requireActor3(actorStaffUserId);
  if (!Number.isInteger(orderId7) || orderId7 <= 0) {
    throw new ReservationError("BAD_REQUEST", "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  return withReservationAllocator(
    (connDb) => connDb.transaction((tx) => reserveOrderInTx(tx, actorStaffUserId, orderId7, now))
  );
}
async function reserveOrderInTx(tx, actorStaffUserId, orderId7, now) {
  const [order] = await tx.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    priorityAt: doorOrders.priorityAt,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor,
    reservationAdvancePolicyId: doorOrders.reservationAdvancePolicyId
  }).from(doorOrders).where(eq6(doorOrders.id, orderId7)).for("update").limit(1);
  if (!order) throw new ReservationError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (!order.canonicalNumber || order.commercialStatus == null) {
    throw new ReservationError("CONFLICT", "\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0639\u0644\u0649 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629");
  }
  if (order.commercialStatus !== "approved") {
    throw new ReservationError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u062C\u0632 \u0627\u0644\u0645\u0648\u0627\u062F \u0625\u0644\u0627 \u0644\u0637\u0644\u0628 \u0645\u0639\u062A\u0645\u062F");
  }
  if (!RESERVABLE_MATERIAL_STATES.has(order.materialState)) {
    throw new ReservationError("CONFLICT", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0644\u0627 \u062A\u0633\u0645\u062D \u0628\u0627\u0644\u062D\u062C\u0632");
  }
  if (order.priorityAt == null) {
    throw new ReservationError("CONFLICT", "\u0627\u0644\u0637\u0644\u0628 \u0628\u0644\u0627 \u0623\u0648\u0644\u0648\u064A\u0629 \u062D\u062C\u0632");
  }
  const priorityAt = order.priorityAt;
  const [snapshot] = await tx.select({ id: bomSnapshots.id }).from(bomSnapshots).where(eq6(bomSnapshots.doorOrderId, order.id)).for("update").limit(1);
  if (!snapshot) throw new ReservationError("CONFLICT", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0644\u0642\u0637\u0629 \u0645\u0648\u0627\u062F \u0644\u0644\u0637\u0644\u0628");
  const [audit] = await tx.select({ afterJson: auditEvents.afterJson }).from(auditEvents).where(
    and5(
      eq6(auditEvents.entityType, "door_order"),
      eq6(auditEvents.entityId, order.id),
      eq6(auditEvents.eventType, BOM_SNAPSHOT_CREATED_EVENT)
    )
  ).limit(1);
  if (!audit || !snapshotAuditMatches(audit.afterJson, snapshot.id)) {
    throw new ReservationError("CONFLICT", "\u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0628\u0644\u0627 \u0633\u062C\u0644 \u062A\u062F\u0642\u064A\u0642 \u0645\u0637\u0627\u0628\u0642");
  }
  const lines = await tx.select({
    id: bomSnapshotLines.id,
    lineNumber: bomSnapshotLines.lineNumber,
    inventoryItemId: bomSnapshotLines.inventoryItemId,
    requiredQty: bomSnapshotLines.requiredQty,
    unit: bomSnapshotLines.unit
  }).from(bomSnapshotLines).where(eq6(bomSnapshotLines.snapshotId, snapshot.id)).orderBy(asc2(bomSnapshotLines.lineNumber), asc2(bomSnapshotLines.id));
  if (lines.length === 0) throw new ReservationError("CONFLICT", "\u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0628\u0644\u0627 \u0645\u062A\u0637\u0644\u0628\u0627\u062A");
  for (const line of lines) {
    if (!Number.isInteger(line.requiredQty) || line.requiredQty <= 0) {
      throw new ReservationError("CONFLICT", "\u0643\u0645\u064A\u0629 \u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
    }
  }
  const itemIds = [...new Set(lines.map((line) => line.inventoryItemId))].sort((a, b) => a - b);
  const items = /* @__PURE__ */ new Map();
  for (const itemId of itemIds) {
    const [item] = await tx.select({
      id: inventoryItems.id,
      unit: inventoryItems.unit,
      currentQty: inventoryItems.currentQty,
      reservedQty: inventoryItems.reservedQty
    }).from(inventoryItems).where(eq6(inventoryItems.id, itemId)).for("update").limit(1);
    if (!item) throw new ReservationError("CONFLICT", "\u0645\u0627\u062F\u0629 \u0627\u0644\u0644\u0642\u0637\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0648\u0646");
    items.set(itemId, item);
  }
  for (const line of lines) {
    if (items.get(line.inventoryItemId)?.unit !== line.unit) {
      throw new ReservationError("CONFLICT", "\u0648\u062D\u062F\u0629 \u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0644\u0627 \u062A\u0637\u0627\u0628\u0642 \u0648\u062D\u062F\u0629 \u0627\u0644\u0645\u062E\u0632\u0648\u0646");
    }
  }
  const current = await currentPolicy(tx);
  const decision = await orderAdvanceMet(tx, order, current);
  if (!decision.met || decision.policyId == null) {
    throw new ReservationError("CONFLICT", "\u0627\u0644\u062F\u0641\u0639\u0629 \u0627\u0644\u0645\u0642\u062F\u0645\u0629 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u0629");
  }
  const existingLines = await loadLinesForItems(tx, itemIds);
  const active = existingLines.filter((line) => line.status === "active");
  for (const itemId of itemIds) {
    const cache = items.get(itemId).reservedQty;
    const sum = active.filter((line) => line.inventoryItemId === itemId).reduce((total, line) => total + line.reservedQty, 0);
    if (cache !== sum) throw new ReservationError("CONFLICT", "\u0630\u0627\u0643\u0631\u0629 \u0627\u0644\u062D\u062C\u0632 \u0644\u0627 \u062A\u0637\u0627\u0628\u0642 \u0633\u0637\u0648\u0631 \u0627\u0644\u062D\u062C\u0632");
  }
  const olderUnmet = await olderUnmetByItem(
    tx,
    { id: order.id, priorityAt },
    itemIds,
    items,
    current
  );
  const reservedByLine = /* @__PURE__ */ new Map();
  for (const line of existingLines) {
    const prior = reservedByLine.get(line.bomSnapshotLineId);
    if (prior) throw new ReservationError("CONFLICT", "\u0633\u062C\u0644 \u0627\u0644\u062D\u062C\u0632 \u0645\u0643\u0631\u0631 \u0644\u0646\u0641\u0633 \u0628\u0646\u062F \u0627\u0644\u0644\u0642\u0637\u0629");
    reservedByLine.set(line.bomSnapshotLineId, line);
  }
  const beforeReserved = /* @__PURE__ */ new Map();
  for (const line of lines) {
    const existing = reservedByLine.get(line.id);
    beforeReserved.set(line.id, existing?.status === "active" ? existing.reservedQty : 0);
  }
  const deltas = [];
  let allocated = 0;
  for (const line of lines) {
    const before = beforeReserved.get(line.id) ?? 0;
    const unmet = line.requiredQty - before;
    const item = items.get(line.inventoryItemId);
    const physicalFree = item.currentQty - item.reservedQty;
    const grant = legalAllocation(physicalFree, olderUnmet.get(line.inventoryItemId) ?? 0, Math.max(unmet, 0));
    if (grant <= 0) continue;
    const after = before + grant;
    if (after > line.requiredQty || after <= 0) {
      throw new ReservationError("CONFLICT", "\u0627\u0644\u062D\u062C\u0632 \u064A\u062A\u062C\u0627\u0648\u0632 \u0627\u062D\u062A\u064A\u0627\u062C \u0627\u0644\u0644\u0642\u0637\u0629");
    }
    const existing = reservedByLine.get(line.id);
    if (existing && existing.doorOrderId !== order.id) {
      throw new ReservationError("CONFLICT", "\u0628\u0646\u062F \u0627\u0644\u0644\u0642\u0637\u0629 \u0645\u0631\u062A\u0628\u0637 \u0628\u062D\u062C\u0632 \u0637\u0644\u0628 \u0622\u062E\u0631");
    }
    if (existing?.status === "consumed") {
      throw new ReservationError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0639\u0627\u062F\u0629 \u062A\u0641\u0639\u064A\u0644 \u062D\u062C\u0632 \u0645\u0633\u062A\u0647\u0644\u0643");
    }
    if (existing?.status === "active" || existing?.status === "cancelled") {
      await tx.update(reservationLines).set({ reservedQty: after, updatedAt: now, status: "active" }).where(eq6(reservationLines.id, existing.id));
    } else if (!existing) {
      const inserted = await tx.insert(reservationLines).values({
        doorOrderId: order.id,
        bomSnapshotLineId: line.id,
        inventoryItemId: line.inventoryItemId,
        reservedQty: after,
        status: "active",
        createdByStaffUserId: actorStaffUserId,
        createdAt: now,
        updatedAt: now
      });
      if (insertIdOf4(inserted) <= 0) throw new Error("reservation line id was not created");
    } else {
      throw new ReservationError("CONFLICT", "\u062D\u0627\u0644\u0629 \u0633\u0637\u0631 \u0627\u0644\u062D\u062C\u0632 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
    }
    item.reservedQty += grant;
    await tx.update(inventoryItems).set({ reservedQty: item.reservedQty, updatedAt: now }).where(eq6(inventoryItems.id, item.id));
    allocated += grant;
    deltas.push({ line, before, after });
  }
  const reservedNow = new Map(beforeReserved);
  for (const delta of deltas) reservedNow.set(delta.line.id, delta.after);
  const summary = lines.map((line) => ({
    requiredQty: line.requiredQty,
    reservedQty: reservedNow.get(line.id) ?? 0
  }));
  const materialState = deriveMaterialState(summary);
  let policyId = order.reservationAdvancePolicyId;
  if (allocated > 0 && policyId == null) {
    policyId = decision.policyId;
    await tx.update(doorOrders).set({ reservationAdvancePolicyId: policyId, materialState, updatedAt: now }).where(eq6(doorOrders.id, order.id));
  } else if (materialState !== order.materialState) {
    await tx.update(doorOrders).set({ materialState, updatedAt: now }).where(eq6(doorOrders.id, order.id));
  }
  const changed = allocated > 0 || materialState !== order.materialState;
  if (changed) {
    await tx.insert(auditEvents).values({
      eventType: RESERVATION_ALLOCATED_EVENT,
      entityType: "door_order",
      entityId: order.id,
      canonicalNumber: order.canonicalNumber,
      actorStaffUserId,
      occurredAt: now,
      beforeJson: {
        snapshotId: snapshot.id,
        reservationAdvancePolicyId: order.reservationAdvancePolicyId,
        materialState: order.materialState,
        lines: deltas.map((delta) => ({
          snapshotLineId: delta.line.id,
          inventoryItemId: delta.line.inventoryItemId,
          reservedQty: delta.before
        }))
      },
      afterJson: {
        snapshotId: snapshot.id,
        reservationAdvancePolicyId: policyId,
        materialState,
        lines: deltas.map((delta) => ({
          snapshotLineId: delta.line.id,
          inventoryItemId: delta.line.inventoryItemId,
          reservedQty: delta.after
        }))
      }
    });
  }
  return {
    applied: changed,
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    materialState,
    reservationAdvancePolicyId: policyId,
    lines: lines.map((line) => {
      const reservedQty = reservedNow.get(line.id) ?? 0;
      return {
        snapshotLineId: line.id,
        inventoryItemId: line.inventoryItemId,
        requiredQty: line.requiredQty,
        reservedQty,
        shortageQty: line.requiredQty - reservedQty,
        unit: line.unit
      };
    })
  };
}
async function olderUnmetByItem(tx, target, itemIds, items, current) {
  const unmet = /* @__PURE__ */ new Map();
  const itemIdSet = new Set(itemIds);
  const older = await tx.select({
    id: doorOrders.id,
    priorityAt: doorOrders.priorityAt,
    materialState: doorOrders.materialState,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor,
    reservationAdvancePolicyId: doorOrders.reservationAdvancePolicyId,
    canonicalNumber: doorOrders.canonicalNumber
  }).from(doorOrders).where(
    and5(
      eq6(doorOrders.commercialStatus, "approved"),
      sql2`${doorOrders.canonicalNumber} IS NOT NULL`,
      sql2`${doorOrders.priorityAt} IS NOT NULL`,
      inArray(doorOrders.materialState, [...RESERVABLE_MATERIAL_STATE_LIST]),
      or(
        sql2`${doorOrders.priorityAt} < ${target.priorityAt}`,
        and5(
          eq6(doorOrders.priorityAt, target.priorityAt),
          sql2`${doorOrders.id} < ${target.id}`
        )
      )
    )
  );
  if (older.length === 0) return unmet;
  const orderIds = older.map((row) => row.id);
  const snapshots = await tx.select({ id: bomSnapshots.id, doorOrderId: bomSnapshots.doorOrderId }).from(bomSnapshots).where(inArray(bomSnapshots.doorOrderId, orderIds));
  const snapshotsByOrder = /* @__PURE__ */ new Map();
  for (const row of snapshots) {
    const list = snapshotsByOrder.get(row.doorOrderId) ?? [];
    list.push(row.id);
    snapshotsByOrder.set(row.doorOrderId, list);
  }
  const snapshotIds = snapshots.map((row) => row.id);
  const requirements = snapshotIds.length ? await tx.select({
    id: bomSnapshotLines.id,
    snapshotId: bomSnapshotLines.snapshotId,
    inventoryItemId: bomSnapshotLines.inventoryItemId,
    requiredQty: bomSnapshotLines.requiredQty,
    unit: bomSnapshotLines.unit
  }).from(bomSnapshotLines).where(inArray(bomSnapshotLines.snapshotId, snapshotIds)) : [];
  const linesBySnapshot = /* @__PURE__ */ new Map();
  for (const line of requirements) {
    const list = linesBySnapshot.get(line.snapshotId) ?? [];
    list.push(line);
    linesBySnapshot.set(line.snapshotId, list);
  }
  const history = await tx.select({
    id: reservationLines.id,
    doorOrderId: reservationLines.doorOrderId,
    bomSnapshotLineId: reservationLines.bomSnapshotLineId,
    inventoryItemId: reservationLines.inventoryItemId,
    reservedQty: reservationLines.reservedQty,
    status: reservationLines.status
  }).from(reservationLines).where(inArray(reservationLines.doorOrderId, orderIds));
  const historyByOrder = /* @__PURE__ */ new Map();
  for (const row of history) {
    const list = historyByOrder.get(row.doorOrderId) ?? [];
    list.push(row);
    historyByOrder.set(row.doorOrderId, list);
  }
  const policyCache = /* @__PURE__ */ new Map();
  for (const candidate of older) {
    const gaps = await olderProtectedGaps(
      tx,
      candidate,
      itemIdSet,
      items,
      current,
      snapshotsByOrder.get(candidate.id) ?? [],
      linesBySnapshot,
      historyByOrder.get(candidate.id) ?? [],
      policyCache
    );
    if (!gaps) continue;
    for (const [itemId, qty] of gaps) {
      unmet.set(itemId, (unmet.get(itemId) ?? 0) + qty);
    }
  }
  return unmet;
}
async function olderProtectedGaps(tx, candidate, itemIds, items, current, snapshotIds, linesBySnapshot, history, policyCache) {
  if (candidate.priorityAt == null || !isReservableMaterialState(candidate.materialState)) {
    corruptOlder();
  }
  if (snapshotIds.length > 1) corruptOlder();
  const snapshotId = snapshotIds[0] ?? null;
  if (snapshotId == null) {
    if (candidate.materialState !== "pending_materials" || history.length > 0 || candidate.reservationAdvancePolicyId != null) {
      corruptOlder();
    }
    return null;
  }
  const [proof] = await tx.select({ afterJson: auditEvents.afterJson }).from(auditEvents).where(
    and5(
      eq6(auditEvents.entityType, "door_order"),
      eq6(auditEvents.entityId, candidate.id),
      eq6(auditEvents.eventType, BOM_SNAPSHOT_CREATED_EVENT)
    )
  ).limit(1);
  if (!proof || !snapshotAuditMatches(proof.afterJson, snapshotId)) corruptOlder();
  const snapshotLines = linesBySnapshot.get(snapshotId) ?? [];
  const lineById = new Map(snapshotLines.map((line) => [line.id, line]));
  const seenHistory = /* @__PURE__ */ new Set();
  const activeByLine = /* @__PURE__ */ new Map();
  for (const row of history) {
    if (seenHistory.has(row.bomSnapshotLineId)) corruptOlder();
    seenHistory.add(row.bomSnapshotLineId);
    const requirement = lineById.get(row.bomSnapshotLineId);
    if (!requirement || requirement.inventoryItemId !== row.inventoryItemId) corruptOlder();
    if (row.status === "consumed" || row.status !== "active" && row.status !== "cancelled") {
      corruptOlder();
    }
    if (!Number.isInteger(row.reservedQty) || row.reservedQty < 0) corruptOlder();
    if (row.status === "cancelled" && row.reservedQty !== 0) corruptOlder();
    if (row.status === "active") {
      if (row.reservedQty <= 0 || row.reservedQty > requirement.requiredQty) corruptOlder();
      activeByLine.set(row.bomSnapshotLineId, row.reservedQty);
    }
  }
  const relevant = snapshotLines.filter((line) => itemIds.has(line.inventoryItemId));
  for (const line of relevant) {
    if (!Number.isInteger(line.requiredQty) || line.requiredQty <= 0) corruptOlder();
    const item = items.get(line.inventoryItemId);
    if (!item || item.unit !== line.unit) corruptOlder();
    const reserved = activeByLine.get(line.id) ?? 0;
    if (reserved > line.requiredQty) corruptOlder();
  }
  if (relevant.length === 0) return null;
  if (candidate.acceptedTotalMinor == null) {
    if (history.length > 0 || candidate.reservationAdvancePolicyId != null || candidate.materialState !== "pending_materials") {
      corruptOlder();
    }
    return null;
  }
  if (candidate.acceptedTotalMinor <= 0n) corruptOlder();
  let bps;
  if (candidate.reservationAdvancePolicyId != null) {
    const policyId = candidate.reservationAdvancePolicyId;
    if (!policyCache.has(policyId)) policyCache.set(policyId, await policyBps(tx, policyId));
    bps = policyCache.get(policyId) ?? null;
    if (bps == null) corruptOlder();
  } else if (current == null) {
    corruptOlder();
  } else {
    bps = current.bps;
  }
  if (bps == null) corruptOlder();
  const paid = await paidMinor(tx, candidate.id);
  let met = false;
  try {
    met = advanceMet(candidate.acceptedTotalMinor, bps, paid);
  } catch (error) {
    if (error instanceof AdvancePaymentError) corruptOlder();
    throw error;
  }
  if (!met) return null;
  const gaps = /* @__PURE__ */ new Map();
  for (const line of relevant) {
    const reserved = activeByLine.get(line.id) ?? 0;
    const gap = line.requiredQty - reserved;
    if (gap > 0) gaps.set(line.inventoryItemId, (gaps.get(line.inventoryItemId) ?? 0) + gap);
  }
  return gaps;
}
async function reservationStatus(orderId7) {
  if (!Number.isInteger(orderId7) || orderId7 <= 0) {
    throw new ReservationError("BAD_REQUEST", "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const [order] = await db.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    reservationAdvancePolicyId: doorOrders.reservationAdvancePolicyId
  }).from(doorOrders).where(eq6(doorOrders.id, orderId7)).limit(1);
  if (!order) throw new ReservationError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (order.commercialStatus == null || !order.canonicalNumber) {
    throw new ReservationError("CONFLICT", "\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0639\u0644\u0649 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629");
  }
  if (!isReservableMaterialState(order.materialState)) {
    throw new ReservationError("CONFLICT", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0644\u0627 \u062A\u0633\u0645\u062D \u0628\u0627\u0644\u062D\u062C\u0632");
  }
  const [snapshot] = await db.select({ id: bomSnapshots.id }).from(bomSnapshots).where(eq6(bomSnapshots.doorOrderId, order.id)).limit(1);
  if (!snapshot) throw new ReservationError("CONFLICT", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0644\u0642\u0637\u0629 \u0645\u0648\u0627\u062F \u0644\u0644\u0637\u0644\u0628");
  const lines = await db.select({
    id: bomSnapshotLines.id,
    inventoryItemId: bomSnapshotLines.inventoryItemId,
    requiredQty: bomSnapshotLines.requiredQty,
    unit: bomSnapshotLines.unit
  }).from(bomSnapshotLines).where(eq6(bomSnapshotLines.snapshotId, snapshot.id)).orderBy(asc2(bomSnapshotLines.lineNumber), asc2(bomSnapshotLines.id));
  const active = lines.length ? await db.select({
    bomSnapshotLineId: reservationLines.bomSnapshotLineId,
    reservedQty: reservationLines.reservedQty
  }).from(reservationLines).where(
    and5(
      eq6(reservationLines.doorOrderId, order.id),
      eq6(reservationLines.status, "active")
    )
  ) : [];
  const byLine = new Map(active.map((row) => [row.bomSnapshotLineId, row.reservedQty]));
  return {
    applied: false,
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    materialState: order.materialState,
    reservationAdvancePolicyId: order.reservationAdvancePolicyId,
    lines: lines.map((line) => {
      const reservedQty = byLine.get(line.id) ?? 0;
      return {
        snapshotLineId: line.id,
        inventoryItemId: line.inventoryItemId,
        requiredQty: line.requiredQty,
        reservedQty,
        shortageQty: line.requiredQty - reservedQty,
        unit: line.unit
      };
    })
  };
}
async function overrideReservationPriority(actorStaffUserId, orderId7, priorityAt, now = Date.now()) {
  requireActor3(actorStaffUserId);
  if (!Number.isInteger(orderId7) || orderId7 <= 0) {
    throw new ReservationError("BAD_REQUEST", "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  if (!Number.isInteger(priorityAt) || priorityAt <= 0) {
    throw new ReservationError("BAD_REQUEST", "\u0623\u0648\u0644\u0648\u064A\u0629 \u0627\u0644\u062D\u062C\u0632 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
  }
  return withReservationAllocator(
    (connDb) => connDb.transaction(async (tx) => {
      const [order] = await tx.select({
        id: doorOrders.id,
        canonicalNumber: doorOrders.canonicalNumber,
        commercialStatus: doorOrders.commercialStatus,
        materialState: doorOrders.materialState,
        priorityAt: doorOrders.priorityAt,
        reservationAdvancePolicyId: doorOrders.reservationAdvancePolicyId
      }).from(doorOrders).where(eq6(doorOrders.id, orderId7)).for("update").limit(1);
      if (!order) throw new ReservationError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      if (order.commercialStatus !== "approved" || order.materialState !== "pending_materials") {
        throw new ReservationError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0623\u0648\u0644\u0648\u064A\u0629 \u0628\u0639\u062F \u0628\u062F\u0621 \u0627\u0644\u062D\u062C\u0632");
      }
      if (order.reservationAdvancePolicyId != null) {
        throw new ReservationError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0623\u0648\u0644\u0648\u064A\u0629 \u0628\u0639\u062F \u0627\u0644\u062A\u0632\u0627\u0645 \u0627\u0644\u062D\u062C\u0632");
      }
      const [history] = await tx.select({ id: reservationLines.id }).from(reservationLines).where(eq6(reservationLines.doorOrderId, order.id)).limit(1);
      if (history) throw new ReservationError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0627\u0644\u0623\u0648\u0644\u0648\u064A\u0629 \u0628\u0639\u062F \u0648\u062C\u0648\u062F \u0633\u062C\u0644 \u062D\u062C\u0632");
      if (order.priorityAt === priorityAt) {
        return { orderId: order.id, priorityAt };
      }
      await tx.update(doorOrders).set({ priorityAt, updatedAt: now }).where(eq6(doorOrders.id, order.id));
      await tx.insert(auditEvents).values({
        eventType: RESERVATION_PRIORITY_EVENT,
        entityType: "door_order",
        entityId: order.id,
        canonicalNumber: order.canonicalNumber,
        actorStaffUserId,
        occurredAt: now,
        beforeJson: { priorityAt: order.priorityAt },
        afterJson: { priorityAt }
      });
      return { orderId: order.id, priorityAt };
    })
  );
}
async function reconcileReservationsAfterStocktake(tx, actorStaffUserId, counted, now) {
  const countedItemIds = [...counted.keys()];
  const finalReservedByItem = /* @__PURE__ */ new Map();
  for (const itemId of countedItemIds) finalReservedByItem.set(itemId, 0);
  if (countedItemIds.length === 0) return { finalReservedByItem };
  const items = await tx.select({
    id: inventoryItems.id,
    currentQty: inventoryItems.currentQty,
    reservedQty: inventoryItems.reservedQty
  }).from(inventoryItems).where(inArray(inventoryItems.id, countedItemIds));
  const active = await tx.select({
    id: reservationLines.id,
    doorOrderId: reservationLines.doorOrderId,
    bomSnapshotLineId: reservationLines.bomSnapshotLineId,
    inventoryItemId: reservationLines.inventoryItemId,
    reservedQty: reservationLines.reservedQty,
    status: reservationLines.status
  }).from(reservationLines).where(
    and5(
      inArray(reservationLines.inventoryItemId, countedItemIds),
      eq6(reservationLines.status, "active")
    )
  );
  if (active.length === 0) {
    for (const item of items) {
      const beforeReserved = item.reservedQty ?? 0;
      if (beforeReserved !== 0) await auditReservationCacheRepair(tx, actorStaffUserId, item, 0, counted, now);
    }
    return { finalReservedByItem };
  }
  const orderIds = [...new Set(active.map((line) => line.doorOrderId))];
  const orders = await tx.select({
    id: doorOrders.id,
    priorityAt: doorOrders.priorityAt,
    canonicalNumber: doorOrders.canonicalNumber,
    materialState: doorOrders.materialState
  }).from(doorOrders).where(inArray(doorOrders.id, orderIds));
  const orderById = new Map(orders.map((order) => [order.id, order]));
  const lineMeta = await tx.select({
    id: bomSnapshotLines.id,
    lineNumber: bomSnapshotLines.lineNumber,
    snapshotId: bomSnapshotLines.snapshotId,
    requiredQty: bomSnapshotLines.requiredQty
  }).from(bomSnapshotLines).where(inArray(bomSnapshotLines.id, active.map((line) => line.bomSnapshotLineId)));
  const metaById = new Map(lineMeta.map((line) => [line.id, line]));
  const byItem = /* @__PURE__ */ new Map();
  for (const line of active) {
    if (!orderById.has(line.doorOrderId) || !metaById.has(line.bomSnapshotLineId)) {
      throw new ReservationError("CONFLICT", "\u0633\u0637\u0631 \u062D\u062C\u0632 \u0628\u0644\u0627 \u0637\u0644\u0628 \u0623\u0648 \u0628\u0646\u062F \u0644\u0642\u0637\u0629");
    }
    const list = byItem.get(line.inventoryItemId) ?? [];
    list.push(line);
    byItem.set(line.inventoryItemId, list);
  }
  const deltasByOrder = /* @__PURE__ */ new Map();
  const mutatedItems = /* @__PURE__ */ new Set();
  for (const item of items) {
    const rows = (byItem.get(item.id) ?? []).slice().sort((left, right) => {
      const leftPriority = orderById.get(left.doorOrderId)?.priorityAt ?? Number.MAX_SAFE_INTEGER;
      const rightPriority = orderById.get(right.doorOrderId)?.priorityAt ?? Number.MAX_SAFE_INTEGER;
      if (leftPriority !== rightPriority) return leftPriority - rightPriority;
      if (left.doorOrderId !== right.doorOrderId) return left.doorOrderId - right.doorOrderId;
      const leftLine = metaById.get(left.bomSnapshotLineId)?.lineNumber ?? 0;
      const rightLine = metaById.get(right.bomSnapshotLineId)?.lineNumber ?? 0;
      if (leftLine !== rightLine) return leftLine - rightLine;
      return left.bomSnapshotLineId - right.bomSnapshotLineId;
    });
    let remaining = counted.get(item.id) ?? item.currentQty;
    let activeSum = 0;
    for (const line of rows) {
      const keep = Math.max(0, Math.min(line.reservedQty, remaining));
      remaining -= keep;
      if (keep !== line.reservedQty) {
        const beforeReservedQty = line.reservedQty;
        const beforeStatus = line.status;
        const afterStatus = keep === 0 ? "cancelled" : "active";
        await tx.update(reservationLines).set({ reservedQty: keep, status: afterStatus, updatedAt: now }).where(eq6(reservationLines.id, line.id));
        const delta = {
          orderId: line.doorOrderId,
          inventoryItemId: line.inventoryItemId,
          bomSnapshotLineId: line.bomSnapshotLineId,
          reservationLineId: line.id,
          beforeReservedQty,
          afterReservedQty: keep,
          beforeStatus,
          afterStatus
        };
        const list = deltasByOrder.get(line.doorOrderId) ?? [];
        list.push(delta);
        deltasByOrder.set(line.doorOrderId, list);
        mutatedItems.add(item.id);
      }
      if (keep > 0) activeSum += keep;
    }
    finalReservedByItem.set(item.id, activeSum);
    if (!mutatedItems.has(item.id) && (item.reservedQty ?? 0) !== activeSum) {
      await auditReservationCacheRepair(tx, actorStaffUserId, item, activeSum, counted, now);
    }
  }
  for (const [orderId7, deltas] of deltasByOrder) {
    const order = orderById.get(orderId7);
    if (!order || deltas.length === 0) continue;
    const beforeState = order.materialState;
    const nextState = await recomputeOrderMaterialState(tx, orderId7);
    if (nextState !== beforeState) {
      await tx.update(doorOrders).set({ materialState: nextState, updatedAt: now }).where(eq6(doorOrders.id, orderId7));
    }
    const lines = deltas.map((delta) => ({
      inventoryItemId: delta.inventoryItemId,
      bomSnapshotLineId: delta.bomSnapshotLineId,
      reservationLineId: delta.reservationLineId,
      beforeReservedQty: delta.beforeReservedQty,
      afterReservedQty: delta.afterReservedQty,
      beforeStatus: delta.beforeStatus,
      afterStatus: delta.afterStatus
    }));
    await tx.insert(auditEvents).values({
      eventType: RESERVATION_REALLOCATED_EVENT,
      entityType: "door_order",
      entityId: orderId7,
      canonicalNumber: order.canonicalNumber,
      actorStaffUserId,
      occurredAt: now,
      beforeJson: { reason: "stocktake", materialState: beforeState },
      afterJson: { reason: "stocktake", materialState: nextState, lines }
    });
  }
  return { finalReservedByItem };
}
async function auditReservationCacheRepair(tx, actorStaffUserId, item, afterReservedQty, counted, now) {
  await tx.insert(auditEvents).values({
    eventType: RESERVATION_CACHE_REPAIRED_EVENT,
    entityType: "inventory_item",
    entityId: item.id,
    canonicalNumber: null,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: {
      reason: "stocktake",
      inventoryItemId: item.id,
      reservedQty: item.reservedQty ?? 0,
      currentQty: item.currentQty
    },
    afterJson: {
      reason: "stocktake",
      inventoryItemId: item.id,
      reservedQty: afterReservedQty,
      currentQty: counted.get(item.id) ?? item.currentQty
    }
  });
}
async function recomputeOrderMaterialState(tx, orderId7) {
  const [snapshot] = await tx.select({ id: bomSnapshots.id }).from(bomSnapshots).where(eq6(bomSnapshots.doorOrderId, orderId7)).limit(1);
  if (!snapshot) return "pending_materials";
  const lines = await tx.select({
    id: bomSnapshotLines.id,
    requiredQty: bomSnapshotLines.requiredQty
  }).from(bomSnapshotLines).where(eq6(bomSnapshotLines.snapshotId, snapshot.id));
  const active = await tx.select({
    bomSnapshotLineId: reservationLines.bomSnapshotLineId,
    reservedQty: reservationLines.reservedQty
  }).from(reservationLines).where(and5(eq6(reservationLines.doorOrderId, orderId7), eq6(reservationLines.status, "active")));
  const byLine = new Map(active.map((line) => [line.bomSnapshotLineId, line.reservedQty]));
  return deriveMaterialState(
    lines.map((line) => ({
      requiredQty: line.requiredQty,
      reservedQty: byLine.get(line.id) ?? 0
    }))
  );
}
async function orderHasReservationHistory(tx, orderId7) {
  const [row] = await tx.select({ id: reservationLines.id }).from(reservationLines).where(eq6(reservationLines.doorOrderId, orderId7)).limit(1);
  return Boolean(row);
}

// server/commercial-order-lifecycle.ts
var COMMERCIAL_STATUSES = [
  "draft",
  "coordinator_review",
  "admin_review",
  "approved",
  "rejected",
  "cancelled"
];
var MATERIAL_STATES = [
  "not_started",
  "pending_materials",
  "partially_reserved",
  "fully_reserved",
  "released"
];
var BLOCKED_CANCEL_MATERIAL_STATES = [
  "partially_reserved",
  "fully_reserved",
  "released"
];
var TRANSITIONS = {
  submit_for_coordinator_review: {
    from: "draft",
    to: "coordinator_review",
    eventType: "order.commercial.submitted_for_coordinator_review"
  },
  submit_for_admin_review: {
    from: "coordinator_review",
    to: "admin_review",
    eventType: "order.commercial.submitted_for_admin_review"
  },
  approve: {
    from: "admin_review",
    to: "approved",
    eventType: "order.commercial.approved"
  },
  reject: {
    from: "admin_review",
    to: "rejected",
    eventType: "order.commercial.rejected"
  },
  cancel: {
    from: "approved",
    to: "cancelled",
    eventType: "order.commercial.cancelled"
  }
};
var CommercialOrderError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CommercialOrderError";
    this.code = code;
  }
};
function commercialConflictFromDatabaseError(error) {
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    const errno = typeof record.errno === "number" ? record.errno : null;
    const code = typeof record.code === "string" ? record.code : "";
    const sqlState = typeof record.sqlState === "string" ? record.sqlState : "";
    const message = typeof record.message === "string" ? record.message : "";
    if (message.includes("Approved BOM rule set is immutable")) {
      return new CommercialOrderError("CONFLICT", "\u0646\u0633\u062E\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u0629 \u062B\u0627\u0628\u062A\u0629");
    }
    if (errno === 1062 || errno === 1205 || errno === 1213 || errno === 1451 || errno === 1452 || errno === 1644 || errno === 3819 || sqlState === "45000" || code === "ER_DUP_ENTRY" || code === "ER_LOCK_WAIT_TIMEOUT" || code === "ER_LOCK_DEADLOCK" || code === "ER_SIGNAL_EXCEPTION" || code === "ER_NO_REFERENCED_ROW_2" || code === "ER_ROW_IS_REFERENCED_2" || code === "ER_CHECK_CONSTRAINT_VIOLATED" || message.includes("Deadlock found") || message.includes("Lock wait timeout")) {
      return new CommercialOrderError("CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u062A\u062D\u062F\u064A\u062B \u0627\u0644\u0637\u0644\u0628");
    }
    if ("cause" in record) queue.push(record.cause);
  }
  return null;
}
function isCommercialStatus(value) {
  return COMMERCIAL_STATUSES.some((status) => status === value);
}
function isMaterialState(value) {
  return MATERIAL_STATES.some((state) => state === value);
}
function nextMaterialState(command, current) {
  if (command === "approve") return "pending_materials";
  if (command === "cancel" && current === "pending_materials") return "not_started";
  return current;
}
async function applyCommercialCommand(tx, command, orderId7, actorStaffUserId, now = Date.now()) {
  if (!Number.isInteger(actorStaffUserId) || actorStaffUserId <= 0) {
    throw new CommercialOrderError("CONFLICT", "\u0647\u0648\u064A\u0629 \u0627\u0644\u0645\u0648\u0638\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
  }
  const transition = TRANSITIONS[command];
  const [order] = await tx.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    priorityAt: doorOrders.priorityAt,
    reservationAdvancePolicyId: doorOrders.reservationAdvancePolicyId,
    productId: doorOrders.productId,
    totalDoors: doorOrders.totalDoors,
    selections: doorOrders.selections,
    dimensions: doorOrders.dimensions,
    approvedBomRuleSetId: doorOrders.approvedBomRuleSetId
  }).from(doorOrders).where(eq7(doorOrders.id, orderId7)).for("update").limit(1);
  if (!order) {
    throw new CommercialOrderError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  }
  if (!isCommercialStatus(order.commercialStatus)) {
    throw new CommercialOrderError(
      "CONFLICT",
      "\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0639\u0644\u0649 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629"
    );
  }
  if (!isMaterialState(order.materialState)) {
    throw new CommercialOrderError("CONFLICT", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641\u0629");
  }
  if (order.commercialStatus === transition.to) {
    const [prior] = await tx.select({ id: auditEvents.id }).from(auditEvents).where(
      and6(
        eq7(auditEvents.entityType, "door_order"),
        eq7(auditEvents.entityId, order.id),
        eq7(auditEvents.eventType, transition.eventType)
      )
    ).for("update").limit(1);
    if (!prior) {
      throw new CommercialOrderError(
        "CONFLICT",
        "\u062D\u0627\u0644\u0629 \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629 \u0628\u0644\u0627 \u0633\u062C\u0644 \u062A\u062F\u0642\u064A\u0642 \u0645\u0637\u0627\u0628\u0642"
      );
    }
    return {
      applied: false,
      orderId: order.id,
      canonicalNumber: order.canonicalNumber,
      commercialStatus: order.commercialStatus,
      materialState: order.materialState
    };
  }
  if (order.commercialStatus !== transition.from) {
    throw new CommercialOrderError("CONFLICT", "\u0627\u0646\u062A\u0642\u0627\u0644 \u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629 \u063A\u064A\u0631 \u0645\u0633\u0645\u0648\u062D");
  }
  if (command === "approve" && order.materialState !== "not_started") {
    throw new CommercialOrderError(
      "CONFLICT",
      "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u0637\u0644\u0628 \u0625\u0644\u0627 \u0625\u0630\u0627 \u0643\u0627\u0646\u062A \u0627\u0644\u0645\u0648\u0627\u062F \u0644\u0645 \u062A\u0628\u062F\u0623"
    );
  }
  if (command === "cancel") {
    if (BLOCKED_CANCEL_MATERIAL_STATES.some((state) => state === order.materialState) || order.reservationAdvancePolicyId != null || await orderHasReservationHistory(tx, order.id)) {
      throw new CommercialOrderError(
        "CONFLICT",
        "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0637\u0644\u0628 \u0628\u0639\u062F \u0628\u062F\u0621 \u062D\u062C\u0632 \u0627\u0644\u0645\u0648\u0627\u062F"
      );
    }
  }
  let approvedBomRuleSetId;
  if (command === "approve") {
    try {
      const readiness = await evaluateOrderBomReadiness(tx, {
        productId: order.productId,
        totalDoors: order.totalDoors,
        selections: order.selections,
        dimensions: order.dimensions
      });
      approvedBomRuleSetId = readiness.ruleSetId;
    } catch (error) {
      if (error instanceof BomDomainError) {
        throw new CommercialOrderError("CONFLICT", error.message);
      }
      throw error;
    }
  }
  const before = {
    commercialStatus: order.commercialStatus,
    materialState: order.materialState
  };
  const after = {
    commercialStatus: transition.to,
    materialState: nextMaterialState(command, order.materialState),
    ...approvedBomRuleSetId !== void 0 ? { approvedBomRuleSetId } : {}
  };
  await tx.update(doorOrders).set({
    commercialStatus: after.commercialStatus,
    materialState: after.materialState,
    ...approvedBomRuleSetId !== void 0 ? { approvedBomRuleSetId } : {},
    ...command === "approve" ? { priorityAt: order.priorityAt ?? now } : {},
    updatedAt: now
  }).where(eq7(doorOrders.id, order.id));
  await tx.insert(auditEvents).values({
    eventType: transition.eventType,
    entityType: "door_order",
    entityId: order.id,
    canonicalNumber: order.canonicalNumber,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: before,
    afterJson: after
  });
  return {
    applied: true,
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    commercialStatus: after.commercialStatus,
    materialState: after.materialState
  };
}
var LEGACY_STATUS_BLOCKED_ON_LIFECYCLE = /* @__PURE__ */ new Set([
  "confirmed",
  "cancelled"
]);
async function applyLegacyDoorStatus(tx, orderId7, status, now = Date.now()) {
  const [order] = await tx.select({
    id: doorOrders.id,
    commercialStatus: doorOrders.commercialStatus
  }).from(doorOrders).where(eq7(doorOrders.id, orderId7)).for("update").limit(1);
  if (!order) return { found: false, invoiceAllowed: false };
  if (order.commercialStatus != null && LEGACY_STATUS_BLOCKED_ON_LIFECYCLE.has(status)) {
    throw new CommercialOrderError(
      "CONFLICT",
      status === "confirmed" ? "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0623\u0643\u064A\u062F \u0637\u0644\u0628 \u062A\u062C\u0627\u0631\u064A \u062E\u0627\u0631\u062C \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F" : "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0644\u063A\u0627\u0621 \u0627\u0644\u0637\u0644\u0628 \u0645\u0646 \u0645\u0633\u0627\u0631 \u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u0642\u062F\u064A\u0645"
    );
  }
  await tx.update(doorOrders).set({ status, updatedAt: now }).where(eq7(doorOrders.id, order.id));
  return {
    found: true,
    invoiceAllowed: order.commercialStatus == null && status === "confirmed"
  };
}
async function historyExists(tx, table, where) {
  const [row] = await tx.select({ id: table.id }).from(table).where(where).limit(1);
  return Boolean(row);
}
async function deleteDoorOrderIfEligible(tx, orderId7) {
  const [order] = await tx.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState
  }).from(doorOrders).where(eq7(doorOrders.id, orderId7)).for("update").limit(1);
  if (!order) return { deleted: false };
  if (order.commercialStatus != null) {
    if (order.commercialStatus !== "draft" || order.materialState !== "not_started") {
      throw new CommercialOrderError(
        "CONFLICT",
        "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u0637\u0644\u0628 \u062F\u062E\u0644 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629"
      );
    }
    const blocked = [
      await historyExists(
        tx,
        auditEvents,
        and6(
          eq7(auditEvents.entityType, "door_order"),
          eq7(auditEvents.entityId, order.id)
        )
      ),
      await historyExists(
        tx,
        taxInvoices,
        and6(
          eq7(taxInvoices.sourceType, "door_order"),
          eq7(taxInvoices.sourceId, order.id)
        )
      ),
      await historyExists(
        tx,
        workOrders,
        and6(eq7(workOrders.orderId, order.id))
      ),
      await historyExists(
        tx,
        materialReleases,
        eq7(materialReleases.doorOrderId, order.id)
      ),
      await historyExists(
        tx,
        qcInspections,
        and6(
          eq7(qcInspections.orderSource, "door_order"),
          eq7(qcInspections.sourceId, order.id)
        )
      )
    ];
    if (order.canonicalNumber) {
      blocked.push(
        await historyExists(
          tx,
          distributorPayments,
          and6(eq7(distributorPayments.orderNumber, order.canonicalNumber))
        ),
        await historyExists(
          tx,
          packingOrders,
          and6(eq7(packingOrders.orderNumber, order.canonicalNumber))
        ),
        await historyExists(
          tx,
          complaints,
          and6(eq7(complaints.orderNumber, order.canonicalNumber))
        )
      );
    }
    if (blocked.some(Boolean)) {
      throw new CommercialOrderError(
        "CONFLICT",
        "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u0645\u0633\u0648\u062F\u0629 \u0644\u0647\u0627 \u0633\u062C\u0644 \u0623\u0639\u0645\u0627\u0644"
      );
    }
  }
  await tx.delete(doorOrders).where(eq7(doorOrders.id, order.id));
  return { deleted: true };
}

// server/suppliers.router.ts
import { TRPCError as TRPCError2 } from "@trpc/server";
import { z as z2 } from "zod/v4";
import bcrypt2 from "bcryptjs";
import { nanoid as nanoid2 } from "nanoid";
import { eq as eq8, and as and7 } from "drizzle-orm";
var SUPPLIER_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
  maxAge: 7 * 24 * 60 * 60 * 1e3,
  path: "/"
};
var suppliersRouter = router({
  // ── تسجيل مورد جديد ─────────────────────────────────────────────────────
  register: publicProcedure.input(
    z2.object({
      companyName: z2.string().min(2, "\u0627\u0633\u0645 \u0627\u0644\u0634\u0631\u0643\u0629 \u0645\u0637\u0644\u0648\u0628"),
      contactName: z2.string().min(2, "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u0624\u0648\u0644 \u0645\u0637\u0644\u0648\u0628"),
      email: z2.string().email("\u0628\u0631\u064A\u062F \u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u063A\u064A\u0631 \u0635\u062D\u064A\u062D"),
      phone: z2.string().min(9, "\u0631\u0642\u0645 \u0627\u0644\u062C\u0648\u0627\u0644 \u0645\u0637\u0644\u0648\u0628"),
      password: z2.string().min(8, "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 8 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644"),
      city: z2.string().optional(),
      address: z2.string().optional(),
      website: z2.string().optional(),
      categories: z2.array(z2.string()).optional()
    })
  ).mutation(async ({ input }) => {
    const existing = await db.query.suppliers.findFirst({
      where: eq8(schema_exports.suppliers.email, input.email)
    });
    if (existing)
      throw new TRPCError2({
        code: "CONFLICT",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u0645\u0633\u062C\u0644 \u0645\u0633\u0628\u0642\u0627\u064B"
      });
    const passwordHash = await bcrypt2.hash(input.password, 10);
    const now = Date.now();
    const [result] = await db.insert(schema_exports.suppliers).values({
      companyName: input.companyName,
      contactName: input.contactName,
      email: input.email,
      phone: input.phone,
      passwordHash,
      city: input.city || null,
      address: input.address || null,
      website: input.website || null,
      categories: input.categories || [],
      status: "pending",
      createdAt: now,
      updatedAt: now
    });
    const supplierId = result.insertId;
    notifyOwnerAboutNewSupplier(
      input.companyName,
      input.contactName,
      input.email
    );
    return {
      success: true,
      supplierId,
      message: "\u062A\u0645 \u0627\u0644\u062A\u0633\u062C\u064A\u0644 \u0628\u0646\u062C\u0627\u062D. \u0633\u064A\u062A\u0645 \u0645\u0631\u0627\u062C\u0639\u0629 \u0637\u0644\u0628\u0643 \u0648\u062A\u0641\u0639\u064A\u0644 \u062D\u0633\u0627\u0628\u0643 \u0642\u0631\u064A\u0628\u0627\u064B."
    };
  }),
  // ── تسجيل الدخول ────────────────────────────────────────────────────────
  login: publicProcedure.input(
    z2.object({
      email: z2.string().email(),
      password: z2.string().min(1)
    })
  ).mutation(async ({ input, ctx }) => {
    const supplier = await db.query.suppliers.findFirst({
      where: eq8(schema_exports.suppliers.email, input.email)
    });
    if (!supplier)
      throw new TRPCError2({
        code: "UNAUTHORIZED",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"
      });
    if (supplier.status === "suspended")
      throw new TRPCError2({
        code: "FORBIDDEN",
        message: "\u062A\u0645 \u062A\u0639\u0644\u064A\u0642 \u062D\u0633\u0627\u0628\u0643. \u062A\u0648\u0627\u0635\u0644 \u0645\u0639 \u0627\u0644\u0625\u062F\u0627\u0631\u0629."
      });
    if (supplier.status === "pending")
      throw new TRPCError2({
        code: "FORBIDDEN",
        message: "\u062D\u0633\u0627\u0628\u0643 \u0642\u064A\u062F \u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629. \u0633\u064A\u062A\u0645 \u0625\u0634\u0639\u0627\u0631\u0643 \u0639\u0646\u062F \u0627\u0644\u062A\u0641\u0639\u064A\u0644."
      });
    const valid = await bcrypt2.compare(input.password, supplier.passwordHash);
    if (!valid)
      throw new TRPCError2({
        code: "UNAUTHORIZED",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"
      });
    const token = nanoid2(64);
    const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1e3;
    await db.insert(schema_exports.supplierSessions).values({
      supplierId: supplier.id,
      token,
      expiresAt,
      createdAt: Date.now()
    });
    const { passwordHash: _, ...safeSupplier } = supplier;
    ctx.res.cookie("supplierSession", token, SUPPLIER_COOKIE_OPTIONS);
    return { supplier: safeSupplier };
  }),
  // ── تسجيل الخروج ────────────────────────────────────────────────────────
  logout: supplierProcedure.mutation(async ({ ctx }) => {
    const token = ctx.supplierToken;
    ctx.res.clearCookie("supplierSession", { path: "/" });
    await db.delete(schema_exports.supplierSessions).where(eq8(schema_exports.supplierSessions.token, token));
    return { success: true };
  }),
  // ── الملف الشخصي ────────────────────────────────────────────────────────
  me: supplierProcedure.query(async ({ ctx }) => {
    const { passwordHash: _, ...safe } = ctx.supplier;
    return safe;
  }),
  // ── تحديث الملف الشخصي ──────────────────────────────────────────────────
  updateProfile: supplierProcedure.input(
    z2.object({
      contactName: z2.string().min(2).optional(),
      phone: z2.string().min(9).optional(),
      city: z2.string().optional(),
      address: z2.string().optional(),
      website: z2.string().optional(),
      categories: z2.array(z2.string()).optional()
    })
  ).mutation(async ({ ctx, input }) => {
    const supplier = ctx.supplier;
    await db.update(schema_exports.suppliers).set({ ...input, updatedAt: Date.now() }).where(eq8(schema_exports.suppliers.id, supplier.id));
    return { success: true };
  }),
  // ── قائمة الموردين (للإدارة فقط) ───────────────────────────────────────
  list: adminProcedure.input(
    z2.object({
      status: z2.enum(["pending", "active", "suspended"]).optional()
    }).optional()
  ).query(async ({ input }) => {
    const suppliers2 = await db.query.suppliers.findMany({
      orderBy: (s, { desc: desc30 }) => [desc30(s.createdAt)],
      where: input?.status ? eq8(schema_exports.suppliers.status, input.status) : void 0
    });
    return suppliers2.map(({ passwordHash: _, ...s }) => s);
  }),
  // ── تفعيل/تعليق مورد (للإدارة فقط) ───────────────────────────────────────
  updateStatus: adminProcedure.input(
    z2.object({
      id: z2.number(),
      status: z2.enum(["pending", "active", "suspended"]),
      adminNotes: z2.string().optional()
    })
  ).mutation(async ({ input }) => {
    await db.update(schema_exports.suppliers).set({
      status: input.status,
      adminNotes: input.adminNotes || null,
      updatedAt: Date.now()
    }).where(eq8(schema_exports.suppliers.id, input.id));
    return { success: true };
  }),
  // ── الدعوات المرسلة للمورد ──────────────────────────────────────────────
  myInvitations: supplierProcedure.query(async ({ ctx }) => {
    const supplier = ctx.supplier;
    const invitations = await db.query.rfqInvitations.findMany({
      where: eq8(schema_exports.rfqInvitations.supplierId, supplier.id),
      orderBy: (inv, { desc: desc30 }) => [desc30(inv.sentAt)]
    });
    const result = await Promise.all(
      invitations.map(async (inv) => {
        const rfq = await db.query.rfqs.findFirst({
          where: eq8(schema_exports.rfqs.id, inv.rfqId)
        });
        return { ...inv, rfq };
      })
    );
    return result;
  }),
  // ── عروض الأسعار المقدمة من المورد ─────────────────────────────────────
  myQuotes: supplierProcedure.query(async ({ ctx }) => {
    const supplier = ctx.supplier;
    const quotes = await db.query.supplierQuotes.findMany({
      where: eq8(schema_exports.supplierQuotes.supplierId, supplier.id),
      orderBy: (q, { desc: desc30 }) => [desc30(q.createdAt)]
    });
    const result = await Promise.all(
      quotes.map(async (q) => {
        const rfq = await db.query.rfqs.findFirst({
          where: eq8(schema_exports.rfqs.id, q.rfqId)
        });
        return { ...q, rfq };
      })
    );
    return result;
  }),
  // ── أوامر الشراء الخاصة بالمورد ─────────────────────────────────────────
  myPurchaseOrders: supplierProcedure.query(async ({ ctx }) => {
    const supplier = ctx.supplier;
    return db.query.purchaseOrders.findMany({
      where: eq8(schema_exports.purchaseOrders.supplierId, supplier.id),
      orderBy: (po, { desc: desc30 }) => [desc30(po.createdAt)]
    });
  }),
  // ── تأكيد أمر الشراء من المورد ──────────────────────────────────────────
  confirmPurchaseOrder: supplierProcedure.input(z2.object({ poId: z2.number() })).mutation(async ({ ctx, input }) => {
    const supplier = ctx.supplier;
    const po = await db.query.purchaseOrders.findFirst({
      where: and7(
        eq8(schema_exports.purchaseOrders.id, input.poId),
        eq8(schema_exports.purchaseOrders.supplierId, supplier.id)
      )
    });
    if (!po) throw new TRPCError2({ code: "NOT_FOUND" });
    await db.update(schema_exports.purchaseOrders).set({
      status: "confirmed",
      confirmedAt: Date.now(),
      updatedAt: Date.now()
    }).where(eq8(schema_exports.purchaseOrders.id, input.poId));
    return { success: true };
  })
});
async function notifyOwnerAboutNewSupplier(company, contact, email) {
  const apiUrl = process.env.BUILT_IN_FORGE_API_URL;
  const apiKey = process.env.BUILT_IN_FORGE_API_KEY;
  const ownerOpenId = process.env.OWNER_OPEN_ID;
  if (!apiUrl || !apiKey || !ownerOpenId) return;
  try {
    await fetch(`${apiUrl}/v1/notification/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        open_id: ownerOpenId,
        title: `\u{1F3ED} \u0645\u0648\u0631\u062F \u062C\u062F\u064A\u062F \u064A\u0637\u0644\u0628 \u0627\u0644\u062A\u0633\u062C\u064A\u0644 \u2014 ${company}`,
        content: `\u0627\u0644\u0634\u0631\u0643\u0629: ${company}
\u0627\u0644\u0645\u0633\u0624\u0648\u0644: ${contact}
\u0627\u0644\u0628\u0631\u064A\u062F: ${email}

\u064A\u0631\u062C\u0649 \u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u0637\u0644\u0628 \u0648\u062A\u0641\u0639\u064A\u0644 \u0627\u0644\u062D\u0633\u0627\u0628 \u0645\u0646 \u0644\u0648\u062D\u0629 \u0627\u0644\u062A\u062D\u0643\u0645.`
      })
    });
  } catch {
  }
}

// server/rfq.router.ts
import { TRPCError as TRPCError3 } from "@trpc/server";
import { z as z3 } from "zod/v4";
import { eq as eq9, and as and8, inArray as inArray2 } from "drizzle-orm";

// server/llm.ts
async function invokeLLM(options) {
  const apiUrl = process.env.BUILT_IN_FORGE_API_URL;
  const apiKey = process.env.BUILT_IN_FORGE_API_KEY;
  if (!apiUrl || !apiKey) {
    throw new Error("LLM API credentials not configured");
  }
  const response = await fetch(`${apiUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: options.messages,
      response_format: options.response_format || { type: "text" },
      temperature: options.temperature ?? 0.3
    })
  });
  if (!response.ok) {
    const err = await response.text();
    throw new Error(`LLM API error: ${response.status} \u2014 ${err}`);
  }
  return response.json();
}

// server/rfq.router.ts
var rfqItemSchema = z3.object({
  name: z3.string().min(1),
  description: z3.string().optional(),
  qty: z3.number().min(0.01),
  unit: z3.string().default("\u0642\u0637\u0639\u0629"),
  specs: z3.string().optional()
});
var lineItemSchema = z3.object({
  itemIndex: z3.number(),
  unitPrice: z3.number().min(0),
  totalPrice: z3.number().min(0),
  notes: z3.string().optional()
});
var rfqRouter = router({
  // ── إنشاء RFQ جديد ──────────────────────────────────────────────────────
  create: adminProcedure.input(
    z3.object({
      title: z3.string().min(3),
      description: z3.string().optional(),
      items: z3.array(rfqItemSchema).min(1),
      deliveryLocation: z3.string().optional(),
      deliveryDays: z3.number().optional(),
      paymentTerms: z3.string().optional(),
      warrantyMonths: z3.number().optional(),
      submissionDeadline: z3.number()
      // UTC ms
    })
  ).mutation(async ({ input }) => {
    const now = Date.now();
    const count = await db.query.rfqs.findMany();
    const rfqNumber = `RFQ-${(/* @__PURE__ */ new Date()).getFullYear()}-${String(count.length + 1).padStart(3, "0")}`;
    const [result] = await db.insert(schema_exports.rfqs).values({
      rfqNumber,
      title: input.title,
      description: input.description || null,
      items: input.items,
      deliveryLocation: input.deliveryLocation || null,
      deliveryDays: input.deliveryDays || null,
      paymentTerms: input.paymentTerms || null,
      warrantyMonths: input.warrantyMonths || null,
      submissionDeadline: input.submissionDeadline,
      status: "draft",
      createdAt: now,
      updatedAt: now
    });
    return { id: result.insertId, rfqNumber };
  }),
  // ── قائمة الـ RFQs ───────────────────────────────────────────────────────
  list: adminProcedure.input(
    z3.object({
      status: z3.enum([
        "draft",
        "published",
        "closed",
        "evaluated",
        "awarded",
        "cancelled"
      ]).optional()
    }).optional()
  ).query(async ({ input }) => {
    const rfqs2 = await db.query.rfqs.findMany({
      orderBy: (r, { desc: desc30 }) => [desc30(r.createdAt)],
      where: input?.status ? eq9(schema_exports.rfqs.status, input.status) : void 0
    });
    const result = await Promise.all(
      rfqs2.map(async (rfq) => {
        const quotes = await db.query.supplierQuotes.findMany({
          where: eq9(schema_exports.supplierQuotes.rfqId, rfq.id)
        });
        const invitations = await db.query.rfqInvitations.findMany({
          where: eq9(schema_exports.rfqInvitations.rfqId, rfq.id)
        });
        return {
          ...rfq,
          quotesCount: quotes.length,
          invitationsCount: invitations.length
        };
      })
    );
    return result;
  }),
  // ── تفاصيل RFQ واحد ──────────────────────────────────────────────────────
  getById: adminProcedure.input(z3.object({ id: z3.number() })).query(async ({ input }) => {
    const rfq = await db.query.rfqs.findFirst({
      where: eq9(schema_exports.rfqs.id, input.id)
    });
    if (!rfq) throw new TRPCError3({ code: "NOT_FOUND" });
    const invitations = await db.query.rfqInvitations.findMany({
      where: eq9(schema_exports.rfqInvitations.rfqId, input.id)
    });
    const quotes = await db.query.supplierQuotes.findMany({
      where: eq9(schema_exports.supplierQuotes.rfqId, input.id),
      orderBy: (q, { asc: asc7 }) => [asc7(q.totalPrice)]
    });
    const supplierIdsSet = /* @__PURE__ */ new Set([
      ...invitations.map((i) => i.supplierId),
      ...quotes.map((q) => q.supplierId)
    ]);
    const supplierIds = Array.from(supplierIdsSet);
    const suppliers2 = supplierIds.length > 0 ? await db.query.suppliers.findMany({
      where: inArray2(schema_exports.suppliers.id, supplierIds)
    }) : [];
    const safeSuppliers = suppliers2.map(({ passwordHash: _, ...s }) => s);
    return { rfq, invitations, quotes, suppliers: safeSuppliers };
  }),
  // ── تحديث RFQ ────────────────────────────────────────────────────────────
  update: adminProcedure.input(
    z3.object({
      id: z3.number(),
      title: z3.string().min(3).optional(),
      description: z3.string().optional(),
      items: z3.array(rfqItemSchema).optional(),
      deliveryLocation: z3.string().optional(),
      deliveryDays: z3.number().optional(),
      paymentTerms: z3.string().optional(),
      warrantyMonths: z3.number().optional(),
      submissionDeadline: z3.number().optional()
    })
  ).mutation(async ({ input }) => {
    const { id, ...data } = input;
    await db.update(schema_exports.rfqs).set({ ...data, updatedAt: Date.now() }).where(eq9(schema_exports.rfqs.id, id));
    return { success: true };
  }),
  // ── إرسال الدعوات للموردين ───────────────────────────────────────────────
  sendInvitations: adminProcedure.input(
    z3.object({
      rfqId: z3.number(),
      supplierIds: z3.array(z3.number()).min(1)
    })
  ).mutation(async ({ input }) => {
    const rfq = await db.query.rfqs.findFirst({
      where: eq9(schema_exports.rfqs.id, input.rfqId)
    });
    if (!rfq) throw new TRPCError3({ code: "NOT_FOUND" });
    const now = Date.now();
    const results = [];
    for (const supplierId of input.supplierIds) {
      const existing = await db.query.rfqInvitations.findFirst({
        where: and8(
          eq9(schema_exports.rfqInvitations.rfqId, input.rfqId),
          eq9(schema_exports.rfqInvitations.supplierId, supplierId)
        )
      });
      if (existing) continue;
      const [inv] = await db.insert(schema_exports.rfqInvitations).values({
        rfqId: input.rfqId,
        supplierId,
        status: "sent",
        sentAt: now
      });
      const supplier = await db.query.suppliers.findFirst({
        where: eq9(schema_exports.suppliers.id, supplierId)
      });
      if (supplier) {
        notifySupplier(supplier, rfq);
      }
      results.push(inv.insertId);
    }
    await db.update(schema_exports.rfqs).set({ status: "published", updatedAt: now }).where(eq9(schema_exports.rfqs.id, input.rfqId));
    return { success: true, invitationsSent: results.length };
  }),
  // ── تقديم عرض سعر (من المورد) ───────────────────────────────────────────
  submitQuote: supplierProcedure.input(
    z3.object({
      rfqId: z3.number(),
      totalPrice: z3.number().min(0),
      lineItems: z3.array(lineItemSchema),
      deliveryDays: z3.number().optional(),
      paymentTerms: z3.string().optional(),
      warrantyMonths: z3.number().optional(),
      validUntil: z3.number().optional(),
      notes: z3.string().optional(),
      technicalNotes: z3.string().optional()
    })
  ).mutation(async ({ input, ctx }) => {
    const supplierId = ctx.supplier.id;
    const rfq = await db.query.rfqs.findFirst({
      where: eq9(schema_exports.rfqs.id, input.rfqId)
    });
    if (!rfq) throw new TRPCError3({ code: "NOT_FOUND" });
    if (rfq.status === "cancelled")
      throw new TRPCError3({ code: "BAD_REQUEST", message: "\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0645\u0644\u063A\u064A" });
    if (rfq.submissionDeadline < Date.now())
      throw new TRPCError3({
        code: "BAD_REQUEST",
        message: "\u0627\u0646\u062A\u0647\u0649 \u0645\u0648\u0639\u062F \u062A\u0642\u062F\u064A\u0645 \u0627\u0644\u0639\u0631\u0648\u0636"
      });
    const now = Date.now();
    const count = await db.query.supplierQuotes.findMany({
      where: eq9(schema_exports.supplierQuotes.rfqId, input.rfqId)
    });
    const quoteNumber = `Q-${rfq.rfqNumber}-${String(count.length + 1).padStart(2, "0")}`;
    const existingQuote = await db.query.supplierQuotes.findFirst({
      where: and8(
        eq9(schema_exports.supplierQuotes.rfqId, input.rfqId),
        eq9(schema_exports.supplierQuotes.supplierId, supplierId)
      )
    });
    if (existingQuote) {
      await db.update(schema_exports.supplierQuotes).set({
        totalPrice: input.totalPrice,
        lineItems: input.lineItems,
        deliveryDays: input.deliveryDays || null,
        paymentTerms: input.paymentTerms || null,
        warrantyMonths: input.warrantyMonths || null,
        validUntil: input.validUntil || null,
        notes: input.notes || null,
        technicalNotes: input.technicalNotes || null,
        updatedAt: now
      }).where(eq9(schema_exports.supplierQuotes.id, existingQuote.id));
      await db.update(schema_exports.rfqInvitations).set({ status: "submitted", respondedAt: now }).where(
        and8(
          eq9(schema_exports.rfqInvitations.rfqId, input.rfqId),
          eq9(schema_exports.rfqInvitations.supplierId, supplierId)
        )
      );
      return { success: true, quoteId: existingQuote.id, updated: true };
    }
    const [result] = await db.insert(schema_exports.supplierQuotes).values({
      rfqId: input.rfqId,
      supplierId,
      quoteNumber,
      totalPrice: input.totalPrice,
      lineItems: input.lineItems,
      deliveryDays: input.deliveryDays || null,
      paymentTerms: input.paymentTerms || null,
      warrantyMonths: input.warrantyMonths || null,
      validUntil: input.validUntil || null,
      notes: input.notes || null,
      technicalNotes: input.technicalNotes || null,
      status: "submitted",
      createdAt: now,
      updatedAt: now
    });
    await db.update(schema_exports.rfqInvitations).set({ status: "submitted", respondedAt: now }).where(
      and8(
        eq9(schema_exports.rfqInvitations.rfqId, input.rfqId),
        eq9(schema_exports.rfqInvitations.supplierId, supplierId)
      )
    );
    const supplierRow = await db.query.suppliers.findFirst({
      where: eq9(schema_exports.suppliers.id, supplierId)
    });
    if (supplierRow) {
      await db.update(schema_exports.suppliers).set({
        totalQuotes: (supplierRow.totalQuotes || 0) + 1,
        updatedAt: now
      }).where(eq9(schema_exports.suppliers.id, supplierId));
    }
    notifyAdminAboutNewQuote(rfq.rfqNumber, rfq.title, input.totalPrice);
    return {
      success: true,
      quoteId: result.insertId,
      updated: false
    };
  }),
  // ── تقييم العروض بالذكاء الاصطناعي ─────────────────────────────────────
  evaluateWithAI: adminProcedure.input(z3.object({ rfqId: z3.number() })).mutation(async ({ input }) => {
    const rfq = await db.query.rfqs.findFirst({
      where: eq9(schema_exports.rfqs.id, input.rfqId)
    });
    if (!rfq) throw new TRPCError3({ code: "NOT_FOUND" });
    const quotes = await db.query.supplierQuotes.findMany({
      where: eq9(schema_exports.supplierQuotes.rfqId, input.rfqId),
      orderBy: (q, { asc: asc7 }) => [asc7(q.totalPrice)]
    });
    if (quotes.length === 0)
      throw new TRPCError3({
        code: "BAD_REQUEST",
        message: "\u0644\u0627 \u062A\u0648\u062C\u062F \u0639\u0631\u0648\u0636 \u0644\u062A\u0642\u064A\u064A\u0645\u0647\u0627"
      });
    const supplierIds = quotes.map((q) => q.supplierId);
    const suppliers2 = await db.query.suppliers.findMany({
      where: inArray2(schema_exports.suppliers.id, supplierIds)
    });
    const quotesData = quotes.map((q) => {
      const supplier = suppliers2.find((s) => s.id === q.supplierId);
      return {
        quoteId: q.id,
        supplierName: supplier?.companyName || "\u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641",
        totalPrice: q.totalPrice,
        deliveryDays: q.deliveryDays,
        paymentTerms: q.paymentTerms,
        warrantyMonths: q.warrantyMonths,
        rating: supplier?.rating || 0,
        wonQuotes: supplier?.wonQuotes || 0,
        totalQuotes: supplier?.totalQuotes || 0,
        notes: q.notes
      };
    });
    const minPrice = Math.min(...quotes.map((q) => q.totalPrice));
    const maxPrice = Math.max(...quotes.map((q) => q.totalPrice));
    const minDelivery = Math.min(
      ...quotes.filter((q) => q.deliveryDays).map((q) => q.deliveryDays)
    );
    const prompt = `\u0623\u0646\u062A \u062E\u0628\u064A\u0631 \u0645\u0634\u062A\u0631\u064A\u0627\u062A \u0645\u062A\u062E\u0635\u0635. \u0642\u064A\u0651\u0645 \u0639\u0631\u0648\u0636 \u0627\u0644\u0623\u0633\u0639\u0627\u0631 \u0627\u0644\u062A\u0627\u0644\u064A\u0629 \u0644\u0637\u0644\u0628 "${rfq.title}" \u0648\u0623\u0639\u0637\u0650 \u062A\u0648\u0635\u064A\u0629 \u0648\u0627\u0636\u062D\u0629.

\u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0627\u0644\u0637\u0644\u0628:
- \u0627\u0644\u0639\u0646\u0648\u0627\u0646: ${rfq.title}
- \u0627\u0644\u0645\u062F\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629: ${rfq.deliveryDays ? rfq.deliveryDays + " \u064A\u0648\u0645" : "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F"}
- \u0634\u0631\u0648\u0637 \u0627\u0644\u062F\u0641\u0639 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629: ${rfq.paymentTerms || "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F"}
- \u0627\u0644\u0636\u0645\u0627\u0646 \u0627\u0644\u0645\u0637\u0644\u0648\u0628: ${rfq.warrantyMonths ? rfq.warrantyMonths + " \u0634\u0647\u0631" : "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F"}

\u0627\u0644\u0639\u0631\u0648\u0636 \u0627\u0644\u0645\u0642\u062F\u0645\u0629:
${quotesData.map(
      (q, i) => `
${i + 1}. ${q.supplierName}
   - \u0627\u0644\u0633\u0639\u0631 \u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A: ${q.totalPrice.toLocaleString()} \u0631.\u0633
   - \u0645\u062F\u0629 \u0627\u0644\u062A\u0648\u0631\u064A\u062F: ${q.deliveryDays ? q.deliveryDays + " \u064A\u0648\u0645" : "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F"}
   - \u0634\u0631\u0648\u0637 \u0627\u0644\u062F\u0641\u0639: ${q.paymentTerms || "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F"}
   - \u0627\u0644\u0636\u0645\u0627\u0646: ${q.warrantyMonths ? q.warrantyMonths + " \u0634\u0647\u0631" : "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F"}
   - \u062A\u0642\u064A\u064A\u0645 \u0627\u0644\u0645\u0648\u0631\u062F: ${q.rating}/5 (${q.wonQuotes}/${q.totalQuotes} \u0637\u0644\u0628\u0627\u062A \u0646\u0627\u062C\u062D\u0629)
`
    ).join("")}

\u0642\u064A\u0651\u0645 \u0643\u0644 \u0639\u0631\u0636 \u0639\u0644\u0649 \u0645\u0642\u064A\u0627\u0633 0-100 \u0628\u0646\u0627\u0621\u064B \u0639\u0644\u0649:
1. \u0627\u0644\u0633\u0639\u0631 (30%): \u0623\u0641\u0636\u0644 \u0633\u0639\u0631 = ${minPrice.toLocaleString()} \u0631.\u0633
2. \u0645\u062F\u0629 \u0627\u0644\u062A\u0648\u0631\u064A\u062F (25%): \u0623\u0633\u0631\u0639 \u062A\u0648\u0631\u064A\u062F = ${minDelivery} \u064A\u0648\u0645
3. \u0634\u0631\u0648\u0637 \u0627\u0644\u062F\u0641\u0639 (15%): \u0643\u0644\u0645\u0627 \u0643\u0627\u0646\u062A \u0623\u0637\u0648\u0644 \u0643\u0644\u0645\u0627 \u0643\u0627\u0646\u062A \u0623\u0641\u0636\u0644
4. \u0627\u0644\u0636\u0645\u0627\u0646 (10%): \u0643\u0644\u0645\u0627 \u0643\u0627\u0646 \u0623\u0637\u0648\u0644 \u0643\u0644\u0645\u0627 \u0643\u0627\u0646 \u0623\u0641\u0636\u0644
5. \u0633\u062C\u0644 \u0627\u0644\u0645\u0648\u0631\u062F (20%): \u0627\u0644\u062A\u0642\u064A\u064A\u0645 \u0648\u0627\u0644\u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0646\u0627\u062C\u062D\u0629

\u0623\u0639\u062F \u0627\u0644\u0646\u062A\u064A\u062C\u0629 \u0628\u062A\u0646\u0633\u064A\u0642 JSON \u0641\u0642\u0637 \u0628\u062F\u0648\u0646 \u0623\u064A \u0646\u0635 \u0625\u0636\u0627\u0641\u064A:
{
  "scores": [
    {
      "quoteId": <\u0631\u0642\u0645>,
      "totalScore": <0-100>,
      "breakdown": {
        "price": <0-30>,
        "delivery": <0-25>,
        "payment": <0-15>,
        "warranty": <0-10>,
        "history": <0-20>
      },
      "strengths": ["\u0646\u0642\u0637\u0629 \u0642\u0648\u0629 1", "\u0646\u0642\u0637\u0629 \u0642\u0648\u0629 2"],
      "weaknesses": ["\u0646\u0642\u0637\u0629 \u0636\u0639\u0641 1"],
      "recommendation": "\u062A\u0639\u0644\u064A\u0642 \u0645\u062E\u062A\u0635\u0631"
    }
  ],
  "winner": {
    "quoteId": <\u0631\u0642\u0645>,
    "reason": "\u0633\u0628\u0628 \u0627\u0644\u0627\u062E\u062A\u064A\u0627\u0631 \u0628\u0627\u0644\u0639\u0631\u0628\u064A\u0629 (3-4 \u062C\u0645\u0644)"
  },
  "summary": "\u0645\u0644\u062E\u0635 \u0639\u0627\u0645 \u0644\u0644\u062A\u0642\u064A\u064A\u0645 \u0628\u0627\u0644\u0639\u0631\u0628\u064A\u0629 (2-3 \u062C\u0645\u0644)"
}`;
    let evaluation;
    try {
      const response = await invokeLLM({
        messages: [
          {
            role: "system",
            content: "\u0623\u0646\u062A \u062E\u0628\u064A\u0631 \u0645\u0634\u062A\u0631\u064A\u0627\u062A. \u0623\u062C\u0628 \u0628\u0640 JSON \u0641\u0642\u0637 \u0628\u062F\u0648\u0646 markdown \u0623\u0648 \u0646\u0635 \u0625\u0636\u0627\u0641\u064A."
          },
          { role: "user", content: prompt }
        ],
        response_format: { type: "json_object" }
      });
      const content = response.choices[0]?.message?.content || "{}";
      evaluation = JSON.parse(content);
    } catch (e) {
      evaluation = generateFallbackEvaluation(quotesData, minPrice, maxPrice);
    }
    const now = Date.now();
    for (const score of evaluation.scores || []) {
      await db.update(schema_exports.supplierQuotes).set({
        aiScore: score.totalScore,
        aiScoreBreakdown: score.breakdown,
        aiRecommendation: score.recommendation,
        updatedAt: now
      }).where(eq9(schema_exports.supplierQuotes.id, score.quoteId));
    }
    await db.update(schema_exports.rfqs).set({ status: "evaluated", aiEvaluation: evaluation, updatedAt: now }).where(eq9(schema_exports.rfqs.id, input.rfqId));
    return { success: true, evaluation };
  }),
  // ── ترسية العقد على مورد ─────────────────────────────────────────────────
  award: adminProcedure.input(
    z3.object({
      rfqId: z3.number(),
      quoteId: z3.number(),
      awardNotes: z3.string().optional()
    })
  ).mutation(async ({ input }) => {
    const quote = await db.query.supplierQuotes.findFirst({
      where: eq9(schema_exports.supplierQuotes.id, input.quoteId)
    });
    if (!quote) throw new TRPCError3({ code: "NOT_FOUND" });
    const now = Date.now();
    await db.update(schema_exports.rfqs).set({
      status: "awarded",
      awardedSupplierId: quote.supplierId,
      awardedAt: now,
      awardNotes: input.awardNotes || null,
      updatedAt: now
    }).where(eq9(schema_exports.rfqs.id, input.rfqId));
    const allQuotes = await db.query.supplierQuotes.findMany({
      where: eq9(schema_exports.supplierQuotes.rfqId, input.rfqId)
    });
    for (const q of allQuotes) {
      await db.update(schema_exports.supplierQuotes).set({
        status: q.id === input.quoteId ? "awarded" : "rejected",
        updatedAt: now
      }).where(eq9(schema_exports.supplierQuotes.id, q.id));
    }
    const supplier = await db.query.suppliers.findFirst({
      where: eq9(schema_exports.suppliers.id, quote.supplierId)
    });
    if (supplier) {
      await db.update(schema_exports.suppliers).set({ wonQuotes: (supplier.wonQuotes || 0) + 1, updatedAt: now }).where(eq9(schema_exports.suppliers.id, quote.supplierId));
    }
    const rfq = await db.query.rfqs.findFirst({
      where: eq9(schema_exports.rfqs.id, input.rfqId)
    });
    const poCount = await db.query.purchaseOrders.findMany();
    const poNumber = `PO-${(/* @__PURE__ */ new Date()).getFullYear()}-${String(poCount.length + 1).padStart(3, "0")}`;
    const [poResult] = await db.insert(schema_exports.purchaseOrders).values({
      poNumber,
      rfqId: input.rfqId,
      supplierId: quote.supplierId,
      quoteId: input.quoteId,
      title: rfq?.title || "\u0623\u0645\u0631 \u0634\u0631\u0627\u0621",
      items: rfq?.items || [],
      totalPrice: quote.totalPrice,
      currency: quote.currency || "SAR",
      deliveryDays: quote.deliveryDays || null,
      paymentTerms: quote.paymentTerms || null,
      deliveryLocation: rfq?.deliveryLocation || null,
      status: "issued",
      issuedAt: now,
      createdAt: now,
      updatedAt: now
    });
    return { success: true, poId: poResult.insertId, poNumber };
  }),
  // ── قائمة أوامر الشراء ───────────────────────────────────────────────────
  listPurchaseOrders: adminProcedure.input(
    z3.object({
      status: z3.enum([
        "issued",
        "confirmed",
        "in_progress",
        "delivered",
        "invoiced",
        "paid",
        "cancelled"
      ]).optional()
    }).optional()
  ).query(async ({ input }) => {
    const pos = await db.query.purchaseOrders.findMany({
      orderBy: (po, { desc: desc30 }) => [desc30(po.createdAt)],
      where: input?.status ? eq9(schema_exports.purchaseOrders.status, input.status) : void 0
    });
    const result = await Promise.all(
      pos.map(async (po) => {
        const supplier = await db.query.suppliers.findFirst({
          where: eq9(schema_exports.suppliers.id, po.supplierId)
        });
        return {
          ...po,
          supplier: supplier ? {
            id: supplier.id,
            companyName: supplier.companyName,
            contactName: supplier.contactName,
            phone: supplier.phone
          } : null
        };
      })
    );
    return result;
  }),
  // ── تحديث حالة أمر الشراء ───────────────────────────────────────────────
  updatePOStatus: adminProcedure.input(
    z3.object({
      id: z3.number(),
      status: z3.enum([
        "issued",
        "confirmed",
        "in_progress",
        "delivered",
        "invoiced",
        "paid",
        "cancelled"
      ]),
      notes: z3.string().optional()
    })
  ).mutation(async ({ input }) => {
    const update = { status: input.status, updatedAt: Date.now() };
    if (input.status === "confirmed") update.confirmedAt = Date.now();
    if (input.status === "delivered") update.deliveredAt = Date.now();
    if (input.notes) update.notes = input.notes;
    await db.update(schema_exports.purchaseOrders).set(update).where(eq9(schema_exports.purchaseOrders.id, input.id));
    return { success: true };
  }),
  // ── تحديث حالة عرض السعر يدوياً ─────────────────────────────────────────
  updateQuoteStatus: adminProcedure.input(
    z3.object({
      id: z3.number(),
      status: z3.enum([
        "submitted",
        "under_review",
        "shortlisted",
        "awarded",
        "rejected"
      ]),
      adminNotes: z3.string().optional(),
      adminScore: z3.number().optional()
    })
  ).mutation(async ({ input }) => {
    await db.update(schema_exports.supplierQuotes).set({
      status: input.status,
      adminNotes: input.adminNotes || null,
      adminScore: input.adminScore || null,
      updatedAt: Date.now()
    }).where(eq9(schema_exports.supplierQuotes.id, input.id));
    return { success: true };
  }),
  // ── تحديث حالة الدعوة (قبول/رفض من المورد) ─────────────────────────────
  respondToInvitation: supplierProcedure.input(
    z3.object({
      invitationId: z3.number(),
      response: z3.enum(["accepted", "declined"]),
      declineReason: z3.string().optional()
    })
  ).mutation(async ({ input, ctx }) => {
    const supplierId = ctx.supplier.id;
    await db.update(schema_exports.rfqInvitations).set({
      status: input.response,
      respondedAt: Date.now(),
      declineReason: input.declineReason || null,
      viewedAt: Date.now()
    }).where(
      and8(
        eq9(schema_exports.rfqInvitations.id, input.invitationId),
        eq9(schema_exports.rfqInvitations.supplierId, supplierId)
      )
    );
    return { success: true };
  }),
  // ── تحديث حالة الدعوة إلى "viewed" ─────────────────────────────────────
  markInvitationViewed: supplierProcedure.input(
    z3.object({
      invitationId: z3.number()
    })
  ).mutation(async ({ input, ctx }) => {
    const supplierId = ctx.supplier.id;
    await db.update(schema_exports.rfqInvitations).set({ status: "viewed", viewedAt: Date.now() }).where(
      and8(
        eq9(schema_exports.rfqInvitations.id, input.invitationId),
        eq9(schema_exports.rfqInvitations.supplierId, supplierId),
        eq9(schema_exports.rfqInvitations.status, "sent")
      )
    );
    return { success: true };
  })
});
async function notifySupplier(supplier, rfq) {
  const apiUrl = process.env.BUILT_IN_FORGE_API_URL;
  const apiKey = process.env.BUILT_IN_FORGE_API_KEY;
  if (!apiUrl || !apiKey) return;
  try {
    await fetch(`${apiUrl}/v1/notification/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        open_id: supplier.email,
        // fallback
        title: `\u{1F4CB} \u062F\u0639\u0648\u0629 \u0644\u062A\u0642\u062F\u064A\u0645 \u0639\u0631\u0636 \u0633\u0639\u0631 \u2014 ${rfq.rfqNumber}`,
        content: `\u062A\u0645\u062A \u062F\u0639\u0648\u062A\u0643 \u0644\u062A\u0642\u062F\u064A\u0645 \u0639\u0631\u0636 \u0633\u0639\u0631 \u0644\u0640: ${rfq.title}
\u0627\u0644\u0645\u0648\u0639\u062F \u0627\u0644\u0646\u0647\u0627\u0626\u064A: ${new Date(rfq.submissionDeadline).toLocaleDateString("ar-SA")}

\u064A\u0631\u062C\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0644\u0639\u0631\u0636 \u0627\u0644\u062A\u0641\u0627\u0635\u064A\u0644 \u0648\u062A\u0642\u062F\u064A\u0645 \u0639\u0631\u0636\u0643.`
      })
    });
  } catch {
  }
}
async function notifyAdminAboutNewQuote(rfqNumber, rfqTitle, price) {
  const apiUrl = process.env.BUILT_IN_FORGE_API_URL;
  const apiKey = process.env.BUILT_IN_FORGE_API_KEY;
  const ownerOpenId = process.env.OWNER_OPEN_ID;
  if (!apiUrl || !apiKey || !ownerOpenId) return;
  try {
    await fetch(`${apiUrl}/v1/notification/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        open_id: ownerOpenId,
        title: `\u{1F4B0} \u0639\u0631\u0636 \u0633\u0639\u0631 \u062C\u062F\u064A\u062F \u2014 ${rfqNumber}`,
        content: `\u062A\u0645 \u0627\u0633\u062A\u0644\u0627\u0645 \u0639\u0631\u0636 \u0633\u0639\u0631 \u062C\u062F\u064A\u062F \u0644\u0640: ${rfqTitle}
\u0627\u0644\u0633\u0639\u0631: ${price.toLocaleString()} \u0631.\u0633

\u064A\u0645\u0643\u0646\u0643 \u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u0639\u0631\u0648\u0636 \u0648\u0645\u0642\u0627\u0631\u0646\u062A\u0647\u0627 \u0645\u0646 \u0644\u0648\u062D\u0629 \u0627\u0644\u062A\u062D\u0643\u0645.`
      })
    });
  } catch {
  }
}
function generateFallbackEvaluation(quotesData, minPrice, maxPrice) {
  const priceRange = maxPrice - minPrice || 1;
  const scores = quotesData.map((q) => {
    const priceScore = 30 * (1 - (q.totalPrice - minPrice) / priceRange);
    const deliveryScore = q.deliveryDays ? Math.max(0, 25 - q.deliveryDays / 10) : 12;
    const paymentScore = q.paymentTerms ? 10 : 5;
    const warrantyScore = q.warrantyMonths ? Math.min(10, q.warrantyMonths) : 5;
    const historyScore = Math.min(
      20,
      q.rating / 5 * 15 + q.wonQuotes / Math.max(1, q.totalQuotes) * 5
    );
    const totalScore = Math.round(
      priceScore + deliveryScore + paymentScore + warrantyScore + historyScore
    );
    return {
      quoteId: q.quoteId,
      totalScore,
      breakdown: {
        price: Math.round(priceScore),
        delivery: Math.round(deliveryScore),
        payment: Math.round(paymentScore),
        warranty: Math.round(warrantyScore),
        history: Math.round(historyScore)
      },
      strengths: q.totalPrice === minPrice ? ["\u0623\u0641\u0636\u0644 \u0633\u0639\u0631"] : [],
      weaknesses: q.totalPrice === maxPrice ? ["\u0623\u0639\u0644\u0649 \u0633\u0639\u0631"] : [],
      recommendation: `\u0627\u0644\u0633\u0639\u0631: ${q.totalPrice.toLocaleString()} \u0631.\u0633`
    };
  });
  const winner = scores.reduce((a, b) => a.totalScore > b.totalScore ? a : b);
  return {
    scores,
    winner: {
      quoteId: winner.quoteId,
      reason: "\u0623\u0641\u0636\u0644 \u0646\u0642\u0627\u0637 \u0625\u062C\u0645\u0627\u0644\u064A\u0629 \u0628\u0646\u0627\u0621\u064B \u0639\u0644\u0649 \u0627\u0644\u0633\u0639\u0631 \u0648\u0627\u0644\u062A\u0648\u0631\u064A\u062F \u0648\u0627\u0644\u0633\u062C\u0644."
    },
    summary: "\u062A\u0645 \u0627\u0644\u062A\u0642\u064A\u064A\u0645 \u0628\u0646\u0627\u0621\u064B \u0639\u0644\u0649 \u0645\u0639\u0627\u064A\u064A\u0631 \u0627\u0644\u0633\u0639\u0631 \u0648\u0645\u062F\u0629 \u0627\u0644\u062A\u0648\u0631\u064A\u062F \u0648\u0634\u0631\u0648\u0637 \u0627\u0644\u062F\u0641\u0639 \u0648\u0627\u0644\u0636\u0645\u0627\u0646 \u0648\u0633\u062C\u0644 \u0627\u0644\u0645\u0648\u0631\u062F."
  };
}

// server/comments.router.ts
import { TRPCError as TRPCError4 } from "@trpc/server";
import { z as z4 } from "zod/v4";
import { eq as eq10, and as and9, desc as desc3 } from "drizzle-orm";
async function notifyAdminAboutComment(rfqNumber, authorName, content) {
  try {
    const ownerOpenId = process.env.OWNER_OPEN_ID;
    if (!ownerOpenId) return;
    const apiUrl = process.env.BUILT_IN_FORGE_API_URL;
    const apiKey = process.env.BUILT_IN_FORGE_API_KEY;
    if (!apiUrl || !apiKey) return;
    await fetch(`${apiUrl}/v1/notification/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        open_id: ownerOpenId,
        title: `\u{1F4AC} \u062A\u0639\u0644\u064A\u0642 \u062C\u062F\u064A\u062F \u0639\u0644\u0649 ${rfqNumber}`,
        content: `\u0645\u0646: ${authorName}
${content.slice(0, 200)}`
      })
    });
  } catch {
  }
}
var commentsRouter = router({
  // ── جلب تعليقات RFQ ────────────────────────────────────────────────────────
  listByRfq: publicProcedure.input(
    z4.object({
      rfqId: z4.number(),
      viewerType: z4.enum(["admin", "supplier"]).default("supplier"),
      supplierId: z4.number().optional(),
      // إذا كان المورد يطلب viewerType=admin، يجب أن يقدم supplierToken صحيح
      supplierToken: z4.string().optional()
    })
  ).query(async ({ input }) => {
    let effectiveViewerType = input.viewerType;
    if (input.viewerType === "admin" && input.supplierId && input.supplierToken) {
      effectiveViewerType = "supplier";
    }
    const comments = await db.query.rfqComments.findMany({
      where: eq10(schema_exports.rfqComments.rfqId, input.rfqId),
      orderBy: [desc3(schema_exports.rfqComments.createdAt)]
    });
    const filtered = effectiveViewerType === "supplier" ? comments.filter((c) => c.isInternal === 0) : comments;
    const topLevel = filtered.filter((c) => !c.parentId);
    const replies = filtered.filter((c) => c.parentId);
    return topLevel.map((comment) => ({
      ...comment,
      replies: replies.filter((r) => r.parentId === comment.id)
    }));
  }),
  // ── إضافة تعليق من الإدارة (حماية بـ adminProcedure) ───────────────────────
  addByAdmin: adminProcedure.input(
    z4.object({
      rfqId: z4.number(),
      content: z4.string().min(1).max(2e3),
      isInternal: z4.boolean().default(false),
      parentId: z4.number().optional()
    })
  ).mutation(async ({ input }) => {
    const rfq = await db.query.rfqs.findFirst({
      where: eq10(schema_exports.rfqs.id, input.rfqId)
    });
    if (!rfq)
      throw new TRPCError4({
        code: "NOT_FOUND",
        message: "\u0637\u0644\u0628 \u0627\u0644\u062A\u0633\u0639\u064A\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F"
      });
    const now = Date.now();
    const [result] = await db.insert(schema_exports.rfqComments).values({
      rfqId: input.rfqId,
      authorType: "admin",
      authorId: 0,
      authorName: "\u0627\u0644\u0625\u062F\u0627\u0631\u0629",
      content: input.content.trim(),
      isInternal: input.isInternal ? 1 : 0,
      parentId: input.parentId || null,
      createdAt: now,
      updatedAt: now
    });
    return { id: result.insertId, success: true };
  }),
  // ── إضافة تعليق من المورد ──────────────────────────────────────────────────
  addBySupplier: supplierProcedure.input(
    z4.object({
      rfqId: z4.number(),
      content: z4.string().min(1).max(2e3),
      parentId: z4.number().optional()
    })
  ).mutation(async ({ input, ctx }) => {
    const supplierId = ctx.supplier.id;
    const invitation = await db.query.rfqInvitations.findFirst({
      where: and9(
        eq10(schema_exports.rfqInvitations.rfqId, input.rfqId),
        eq10(schema_exports.rfqInvitations.supplierId, supplierId)
      )
    });
    if (!invitation) {
      throw new TRPCError4({
        code: "FORBIDDEN",
        message: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D \u0644\u0643 \u0628\u0627\u0644\u062A\u0639\u0644\u064A\u0642 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628"
      });
    }
    const supplier = await db.query.suppliers.findFirst({
      where: eq10(schema_exports.suppliers.id, supplierId)
    });
    if (!supplier || supplier.status !== "active") {
      throw new TRPCError4({ code: "FORBIDDEN", message: "\u062D\u0633\u0627\u0628\u0643 \u063A\u064A\u0631 \u0645\u0641\u0639\u0651\u0644" });
    }
    const rfq = await db.query.rfqs.findFirst({
      where: eq10(schema_exports.rfqs.id, input.rfqId)
    });
    const now = Date.now();
    const [result] = await db.insert(schema_exports.rfqComments).values({
      rfqId: input.rfqId,
      authorType: "supplier",
      authorId: supplierId,
      authorName: supplier.companyName,
      content: input.content.trim(),
      isInternal: 0,
      parentId: input.parentId || null,
      createdAt: now,
      updatedAt: now
    });
    if (rfq) {
      notifyAdminAboutComment(
        rfq.rfqNumber,
        supplier.companyName,
        input.content
      );
    }
    return { id: result.insertId, success: true };
  }),
  // ── حذف تعليق (الإدارة فقط) ────────────────────────────────────────────────
  delete: adminProcedure.input(z4.object({ commentId: z4.number() })).mutation(async ({ input }) => {
    const comment = await db.query.rfqComments.findFirst({
      where: eq10(schema_exports.rfqComments.id, input.commentId)
    });
    if (!comment)
      throw new TRPCError4({
        code: "NOT_FOUND",
        message: "\u0627\u0644\u062A\u0639\u0644\u064A\u0642 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F"
      });
    await db.delete(schema_exports.rfqComments).where(eq10(schema_exports.rfqComments.parentId, input.commentId));
    await db.delete(schema_exports.rfqComments).where(eq10(schema_exports.rfqComments.id, input.commentId));
    return { success: true };
  }),
  // ── عدد التعليقات من الموردين ──────────────────────────────────────────────
  countSupplierComments: publicProcedure.input(z4.object({ rfqId: z4.number() })).query(async ({ input }) => {
    const comments = await db.query.rfqComments.findMany({
      where: and9(
        eq10(schema_exports.rfqComments.rfqId, input.rfqId),
        eq10(schema_exports.rfqComments.authorType, "supplier")
      )
    });
    return { count: comments.length };
  })
});

// server/productOptions.router.ts
import { TRPCError as TRPCError5 } from "@trpc/server";
import { z as z5 } from "zod/v4";
import { and as and10, eq as eq11, desc as desc4, like, isNull as isNull2 } from "drizzle-orm";
import * as XLSX from "xlsx";
function generateOrderNumber() {
  const year = (/* @__PURE__ */ new Date()).getFullYear();
  const rand = Math.floor(Math.random() * 9e3) + 1e3;
  return `SND-${year}-D${rand}`;
}
function fuzzyMatch(input, options) {
  if (!input || !options.length) return null;
  const norm = (s) => s.trim().toLowerCase().replace(/\s+/g, "");
  const normInput = norm(input);
  let match = options.find(
    (o) => norm(o.label) === normInput || o.labelEn && norm(o.labelEn) === normInput
  );
  if (match) return match;
  match = options.find(
    (o) => normInput.includes(norm(o.label)) || norm(o.label).includes(normInput) || o.labelEn && (normInput.includes(norm(o.labelEn)) || norm(o.labelEn).includes(normInput))
  );
  if (match) return match;
  match = options.find((o) => norm(o.id) === normInput);
  return match || null;
}
async function fetchParsedOptions() {
  const defaults = {
    materials: [
      { id: "wpc", label: "WPC", enabled: true },
      { id: "wood", label: "\u062E\u0634\u0628", enabled: true },
      { id: "iron", label: "\u062D\u062F\u064A\u062F", enabled: true },
      { id: "aluminum", label: "\u0623\u0644\u0645\u0646\u064A\u0648\u0645", enabled: true },
      { id: "glass", label: "\u0632\u062C\u0627\u062C", enabled: true }
    ],
    colors: [
      { id: "white", label: "\u0623\u0628\u064A\u0636", hex: "#F5F5F0", enabled: true },
      { id: "beige", label: "\u0628\u064A\u062C", hex: "#E8DFD0", enabled: true },
      { id: "dark_walnut", label: "\u062C\u0648\u0632 \u062F\u0627\u0643\u0646", hex: "#3D2B1F", enabled: true },
      { id: "charcoal", label: "\u0641\u062D\u0645\u064A", hex: "#2D2D2D", enabled: true },
      { id: "grey", label: "\u0631\u0645\u0627\u062F\u064A", hex: "#8E8E8E", enabled: true }
    ],
    shapes: [],
    dimGroups: [],
    allSections: []
  };
  const optionsRow = await db.query.productOptions.findFirst({
    orderBy: [desc4(schema_exports.productOptions.updatedAt)]
  });
  if (!optionsRow) return defaults;
  try {
    const sections = JSON.parse(optionsRow.sectionsJson);
    const enabledSections = sections.filter((s) => s.enabled);
    const doorTypeSection = enabledSections.find((s) => s.id === "door_type");
    const colorSection = enabledSections.find((s) => s.id === "door_color");
    const shapeSection = enabledSections.find((s) => s.id === "door_shape");
    const dimSection = enabledSections.find((s) => s.id === "dimensions");
    const materials = doorTypeSection ? doorTypeSection.groups.find((g) => g.id === "material")?.values.filter((v) => v.enabled) ?? defaults.materials : defaults.materials;
    const colors = colorSection ? colorSection.groups.find((g) => g.id === "color_choice")?.values.filter((v) => v.enabled) ?? defaults.colors : defaults.colors;
    const shapes = shapeSection ? shapeSection.groups.find((g) => g.id === "style")?.values.filter((v) => v.enabled) ?? [] : [];
    const dimGroups = dimSection ? dimSection.groups.filter((g) => g.enabled) : [];
    return {
      materials,
      colors,
      shapes,
      dimGroups,
      allSections: enabledSections
    };
  } catch {
    return defaults;
  }
}
function buildOptionsSummary(opts) {
  const lines = [];
  lines.push(
    `\u0645\u0648\u0627\u062F \u0627\u0644\u0628\u0627\u0628 \u0627\u0644\u0645\u062A\u0627\u062D\u0629: [${opts.materials.map((m) => m.label).join(", ")}]`
  );
  lines.push(
    `\u0623\u0644\u0648\u0627\u0646 \u0627\u0644\u0628\u0627\u0628 \u0627\u0644\u0645\u062A\u0627\u062D\u0629: [${opts.colors.filter((c) => c.id !== "custom").map((c) => c.label).join(", ")}]`
  );
  if (opts.shapes.length) {
    lines.push(
      `\u0623\u0634\u0643\u0627\u0644 \u0627\u0644\u0628\u0627\u0628 \u0627\u0644\u0645\u062A\u0627\u062D\u0629: [${opts.shapes.map((s) => s.label).join(", ")}]`
    );
  }
  if (opts.dimGroups.length) {
    const standardGroup = opts.dimGroups.find((g) => g.id === "standard_sizes");
    if (standardGroup?.values.length) {
      lines.push(
        `\u0627\u0644\u0645\u0642\u0627\u0633\u0627\u062A \u0627\u0644\u0642\u064A\u0627\u0633\u064A\u0629: [${standardGroup.values.filter((v) => v.enabled).map((v) => v.label).join(", ")}]`
      );
    }
    const customGroup = opts.dimGroups.find((g) => g.id === "custom_dimensions");
    if (customGroup) {
      lines.push(
        `\u0646\u0637\u0627\u0642 \u0627\u0644\u0639\u0631\u0636: ${customGroup.min ?? 50} - ${customGroup.max ?? 200} \u0633\u0645`
      );
    }
  } else {
    lines.push("\u0646\u0637\u0627\u0642 \u0627\u0644\u0639\u0631\u0636: 50 - 200 \u0633\u0645");
    lines.push("\u0646\u0637\u0627\u0642 \u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639: 150 - 300 \u0633\u0645");
  }
  return lines.join("\n");
}
var productOptionsRouter = router({
  // جلب الخيارات الحالية (يُستخدم في نموذج الموزع)
  get: publicProcedure.query(async () => {
    const row = await db.query.productOptions.findFirst({
      orderBy: [desc4(schema_exports.productOptions.updatedAt)]
    });
    if (!row) return null;
    try {
      const sections = JSON.parse(row.sectionsJson);
      if (Array.isArray(sections)) {
        for (const sec of sections) {
          if (sec.id === "door_shape" && Array.isArray(sec.groups)) {
            for (const grp of sec.groups) {
              if (grp.id === "style") {
                grp.type = "checkbox_cards";
              }
            }
          }
        }
      }
      return sections;
    } catch {
      return null;
    }
  }),
  // حفظ الخيارات (يُستخدم من لوحة الإدارة عند التعديل)
  save: adminProcedure.input(
    z5.object({
      sectionsJson: z5.string().min(1),
      updatedBy: z5.string().default("admin")
    })
  ).mutation(async ({ input }) => {
    const now = Date.now();
    try {
      JSON.parse(input.sectionsJson);
    } catch {
      throw new TRPCError5({
        code: "BAD_REQUEST",
        message: "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062E\u064A\u0627\u0631\u0627\u062A \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"
      });
    }
    const existing = await db.query.productOptions.findFirst();
    if (existing) {
      await db.update(schema_exports.productOptions).set({
        sectionsJson: input.sectionsJson,
        updatedAt: now,
        updatedBy: input.updatedBy
      }).where(eq11(schema_exports.productOptions.id, existing.id));
    } else {
      await db.insert(schema_exports.productOptions).values({
        sectionsJson: input.sectionsJson,
        updatedAt: now,
        updatedBy: input.updatedBy
      });
    }
    return { success: true };
  })
});
var distributorOrdersRouter = router({
  // إنشاء طلب يدوي
  create: distributorProcedure.input(
    z5.object({
      orderType: z5.enum(["purchase_order", "rfq", "sample_request"]).default("purchase_order"),
      items: z5.array(
        z5.object({
          doorType: z5.string(),
          doorTypeEn: z5.string().optional(),
          woodType: z5.string().optional(),
          woodTypeEn: z5.string().optional(),
          color: z5.string().optional(),
          colorEn: z5.string().optional(),
          colorHex: z5.string().optional(),
          width: z5.number(),
          height: z5.number(),
          thickness: z5.number().optional(),
          quantity: z5.number().min(1),
          unitPrice: z5.number().default(0),
          notes: z5.string().optional(),
          selections: z5.record(z5.string(), z5.string()).optional()
        })
      ),
      totalAmount: z5.number().default(0),
      notes: z5.string().optional(),
      source: z5.enum(["manual", "excel_upload", "api"]).default("manual"),
      excelFileName: z5.string().optional()
    })
  ).mutation(async ({ input, ctx }) => {
    const now = Date.now();
    const orderNumber = generateOrderNumber();
    const [result] = await db.insert(schema_exports.distributorOrders).values({
      orderNumber,
      distributorId: String(ctx.distributor.id),
      distributorName: ctx.distributor.name,
      distributorCompany: ctx.distributor.company ?? null,
      orderType: input.orderType,
      items: JSON.stringify(input.items),
      totalAmount: input.totalAmount,
      status: "pending",
      paymentStatus: "unpaid",
      notes: input.notes,
      source: input.source,
      excelFileName: input.excelFileName,
      createdAt: now,
      updatedAt: now
    });
    const orderId7 = result.insertId;
    try {
      const ownerOpenId = process.env.OWNER_OPEN_ID;
      const apiUrl = process.env.BUILT_IN_FORGE_API_URL;
      const apiKey = process.env.BUILT_IN_FORGE_API_KEY;
      if (ownerOpenId && apiUrl && apiKey) {
        const typeLabel = input.orderType === "purchase_order" ? "\u0623\u0645\u0631 \u0634\u0631\u0627\u0621" : input.orderType === "rfq" ? "\u0637\u0644\u0628 \u062A\u0633\u0639\u064A\u0631" : "\u0637\u0644\u0628 \u0639\u064A\u0646\u0627\u062A";
        await fetch(`${apiUrl}/v1/notification/send`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            open_id: ownerOpenId,
            title: `\u{1F4E6} ${typeLabel} \u062C\u062F\u064A\u062F \u0645\u0646 \u0645\u0648\u0632\u0639 \u2014 ${orderNumber}`,
            content: `\u0627\u0644\u0645\u0648\u0632\u0639: ${ctx.distributor.name} (${ctx.distributor.company || ""})
\u0639\u062F\u062F \u0627\u0644\u0628\u0646\u0648\u062F: ${input.items.length}
\u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A: ${input.totalAmount.toLocaleString()} \u0631.\u0633
\u0627\u0644\u0645\u0635\u062F\u0631: ${input.source === "excel_upload" ? "\u0631\u0641\u0639 Excel" : "\u064A\u062F\u0648\u064A"}`
          })
        });
      }
    } catch {
    }
    return { id: orderId7, orderNumber, success: true };
  }),
  // جلب طلبات الموزع (للإدارة)
  list: adminProcedure.input(
    z5.object({
      distributorId: z5.string().optional(),
      status: z5.string().optional()
    }).optional()
  ).query(async ({ input }) => {
    const orders = await db.query.distributorOrders.findMany({
      orderBy: [desc4(schema_exports.distributorOrders.createdAt)],
      where: input?.distributorId ? eq11(schema_exports.distributorOrders.distributorId, input.distributorId) : void 0
    });
    return orders.map((o) => ({
      ...o,
      items: (() => {
        try {
          return JSON.parse(o.items);
        } catch {
          return [];
        }
      })()
    }));
  }),
  // تحديث حالة الطلب
  updateStatus: adminProcedure.input(
    z5.object({
      id: z5.number(),
      status: z5.enum([
        "draft",
        "pending",
        "confirmed",
        "manufacturing",
        "shipped",
        "delivered",
        "cancelled"
      ])
    })
  ).mutation(async ({ input }) => {
    const order = await db.query.distributorOrders.findFirst({
      where: eq11(schema_exports.distributorOrders.id, input.id)
    });
    if (!order) throw new TRPCError5({ code: "NOT_FOUND", message: "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
    await db.update(schema_exports.distributorOrders).set({ status: input.status, updatedAt: Date.now() }).where(eq11(schema_exports.distributorOrders.id, input.id));
    if (input.status === "confirmed") {
      let itemsList = [];
      try {
        itemsList = typeof order.items === "string" ? JSON.parse(order.items) : order.items;
      } catch {
        itemsList = [];
      }
      const dist = await db.query.distributors.findFirst({
        where: eq11(schema_exports.distributors.id, Number(order.distributorId))
      });
      for (const it of itemsList) {
        const selectionsObj = it.selections || {};
        const subSelectionsObj = it.subSelections || {};
        await db.insert(schema_exports.doorOrders).values({
          customerName: order.distributorCompany || order.distributorName,
          customerPhone: dist?.phone || order.distributorId,
          customerEmail: dist?.email || null,
          productId: it.doorType || "interior",
          productName: it.doorTypeEn || it.doorType || "Door",
          selections: selectionsObj,
          subSelections: subSelectionsObj,
          dimensions: {
            width: it.width || 90,
            height: it.height || 210,
            thickness: it.thickness || 4
          },
          basePrice: Math.round(it.unitPrice || 0),
          totalPrice: Math.round((it.unitPrice || 0) * (it.quantity || 1)),
          status: "confirmed",
          workflowStage: "po_review",
          priority: "normal",
          totalDoors: it.quantity || 1,
          paymentStatus: order.paymentStatus === "paid" ? "paid" : order.paymentStatus === "partial" ? "partial" : "unpaid",
          notes: `DIST_ORDER_ID:${order.id} - ${it.notes || ""}`,
          createdAt: Date.now(),
          updatedAt: Date.now()
        });
      }
    }
    if (input.status === "cancelled") {
      await db.update(schema_exports.doorOrders).set({ status: "cancelled", updatedAt: Date.now() }).where(
        and10(
          like(schema_exports.doorOrders.notes, `DIST_ORDER_ID:${order.id}%`),
          isNull2(schema_exports.doorOrders.commercialStatus)
        )
      );
    }
    return { success: true };
  }),
  updatePaymentStatus: adminProcedure.input(
    z5.object({
      orderId: z5.number(),
      paymentStatus: z5.enum(["unpaid", "partial", "paid"])
    })
  ).mutation(async ({ input }) => {
    await db.update(schema_exports.distributorOrders).set({ paymentStatus: input.paymentStatus, updatedAt: Date.now() }).where(eq11(schema_exports.distributorOrders.id, input.orderId));
    return { success: true };
  }),
  delete: adminProcedure.input(z5.object({ id: z5.number().int() })).mutation(async ({ input }) => {
    const order = await db.query.distributorOrders.findFirst({
      where: eq11(schema_exports.distributorOrders.id, input.id)
    });
    if (!order) {
      throw new TRPCError5({ code: "NOT_FOUND", message: "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
    }
    await db.delete(schema_exports.distributorOrders).where(eq11(schema_exports.distributorOrders.id, input.id));
    return { success: true };
  }),
  // ── رفع وتحليل ملف Excel ──────────────────────────────────────────────────
  parseExcel: publicProcedure.input(
    z5.object({
      base64: z5.string(),
      fileName: z5.string(),
      distributorId: z5.string(),
      distributorName: z5.string(),
      distributorCompany: z5.string().optional(),
      orderType: z5.enum(["purchase_order", "rfq", "sample_request"]).default("purchase_order")
    })
  ).mutation(async ({ input }) => {
    let workbook;
    try {
      const buffer = Buffer.from(input.base64, "base64");
      workbook = XLSX.read(buffer, { type: "buffer" });
    } catch {
      throw new TRPCError5({
        code: "BAD_REQUEST",
        message: "\u062A\u0639\u0630\u0651\u0631 \u0642\u0631\u0627\u0621\u0629 \u0627\u0644\u0645\u0644\u0641. \u062A\u0623\u0643\u062F \u0623\u0646\u0647 \u0645\u0644\u0641 Excel \u0635\u062D\u064A\u062D (.xlsx, .xls, .csv)"
      });
    }
    const sheetName = workbook.SheetNames[0];
    if (!sheetName)
      throw new TRPCError5({ code: "BAD_REQUEST", message: "\u0627\u0644\u0645\u0644\u0641 \u0641\u0627\u0631\u063A" });
    const sheet = workbook.Sheets[sheetName];
    const rawData = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: ""
    });
    if (rawData.length < 2) {
      throw new TRPCError5({
        code: "BAD_REQUEST",
        message: "\u0627\u0644\u0645\u0644\u0641 \u0644\u0627 \u064A\u062D\u062A\u0648\u064A \u0639\u0644\u0649 \u0628\u064A\u0627\u0646\u0627\u062A \u0643\u0627\u0641\u064A\u0629"
      });
    }
    const headers = rawData[0];
    const rows = rawData.slice(1).filter((r) => r.some((c) => c !== ""));
    const csvText = [
      headers.join(" | "),
      ...rows.map((r) => r.join(" | "))
    ].join("\n");
    const opts = await fetchParsedOptions();
    const optionsSummary = buildOptionsSummary(opts);
    const customDimGroup = opts.dimGroups.find(
      (g) => g.id === "custom_dimensions"
    );
    const widthMin = customDimGroup?.min ?? 50;
    const widthMax = customDimGroup?.max ?? 200;
    const heightMin = 150;
    const heightMax = 300;
    let parsedItems = [];
    let aiError = null;
    try {
      const systemPrompt = `\u0623\u0646\u062A \u0645\u0633\u0627\u0639\u062F \u0645\u062A\u062E\u0635\u0635 \u0641\u064A \u0627\u0633\u062A\u062E\u0631\u0627\u062C \u0628\u064A\u0627\u0646\u0627\u062A \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0623\u0628\u0648\u0627\u0628 \u0645\u0646 \u0645\u0644\u0641\u0627\u062A Excel.
\u0645\u0647\u0645\u062A\u0643: \u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0648\u0625\u0631\u062C\u0627\u0639 \u0645\u0635\u0641\u0648\u0641\u0629 JSON \u0645\u0646 \u0627\u0644\u0628\u0646\u0648\u062F.

\u062E\u064A\u0627\u0631\u0627\u062A \u0627\u0644\u0645\u0646\u062A\u062C \u0627\u0644\u0645\u062A\u0627\u062D\u0629 \u0641\u064A \u0627\u0644\u0646\u0638\u0627\u0645:
${optionsSummary}

\u062A\u0639\u0644\u064A\u0645\u0627\u062A \u0627\u0644\u0645\u0637\u0627\u0628\u0642\u0629:
- \u0644\u062D\u0642\u0644 "woodType" (\u0645\u0627\u062F\u0629 \u0627\u0644\u0628\u0627\u0628): \u0637\u0627\u0628\u0642 \u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u062F\u062E\u0644\u0629 \u0645\u0639 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u0645\u062A\u0627\u062D\u0629 \u0623\u0639\u0644\u0627\u0647. \u0625\u0630\u0627 \u0643\u0627\u0646\u062A \u0627\u0644\u0642\u064A\u0645\u0629 \u0642\u0631\u064A\u0628\u0629 \u0645\u0646 \u0623\u062D\u062F \u0627\u0644\u062E\u064A\u0627\u0631\u0627\u062A (\u0645\u062B\u0644\u0627\u064B "\u062E\u0634\u0628 \u0637\u0628\u064A\u0639\u064A" \u2192 "\u062E\u0634\u0628")\u060C \u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u062E\u064A\u0627\u0631 \u0627\u0644\u0645\u062A\u0627\u062D. \u0625\u0630\u0627 \u0644\u0645 \u062A\u062C\u062F \u062A\u0637\u0627\u0628\u0642\u0627\u064B\u060C \u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0642\u064A\u0645\u0629 \u0643\u0645\u0627 \u0647\u064A \u0648\u0636\u0639 valid=false.
- \u0644\u062D\u0642\u0644 "color" (\u0627\u0644\u0644\u0648\u0646): \u0637\u0627\u0628\u0642 \u0645\u0639 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0623\u0644\u0648\u0627\u0646 \u0627\u0644\u0645\u062A\u0627\u062D\u0629. \u0625\u0630\u0627 \u0643\u0627\u0646\u062A \u0627\u0644\u0642\u064A\u0645\u0629 \u0642\u0631\u064A\u0628\u0629 (\u0645\u062B\u0644\u0627\u064B "\u0628\u0646\u064A \u062F\u0627\u0643\u0646" \u2192 "\u062C\u0648\u0632 \u062F\u0627\u0643\u0646")\u060C \u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u062E\u064A\u0627\u0631 \u0627\u0644\u0645\u062A\u0627\u062D.
- \u0644\u062D\u0642\u0644 "doorType" (\u0646\u0648\u0639 \u0627\u0644\u0628\u0627\u0628): \u0627\u0633\u062A\u062E\u062F\u0645 \u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0627\u0644\u0645\u0644\u0641 \u0643\u0645\u0627 \u0647\u064A.
- \u0627\u0644\u0639\u0631\u0636 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0628\u064A\u0646 ${widthMin} \u0648${widthMax} \u0633\u0645.
- \u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0628\u064A\u0646 ${heightMin} \u0648${heightMax} \u0633\u0645.
- \u0627\u0644\u0633\u0645\u0627\u0643\u0629 \u0628\u064A\u0646 3 \u06488 \u0633\u0645 (\u0627\u0641\u062A\u0631\u0627\u0636\u064A: 4).
- \u0627\u0644\u0643\u0645\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0631\u0642\u0645\u0627\u064B \u0645\u0648\u062C\u0628\u0627\u064B.
- \u0625\u0630\u0627 \u0643\u0627\u0646\u062A \u0627\u0644\u0642\u064A\u0645\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0623\u0648 \u063A\u064A\u0631 \u0648\u0627\u0636\u062D\u0629\u060C \u0636\u0639 null.
- \u0623\u0631\u062C\u0639 \u0641\u0642\u0637 JSON \u0628\u062F\u0648\u0646 \u0623\u064A \u0646\u0635 \u0625\u0636\u0627\u0641\u064A.`;
      const userPrompt = `\u0628\u064A\u0627\u0646\u0627\u062A Excel:
${csvText}

\u0623\u0631\u062C\u0639 \u0645\u0635\u0641\u0648\u0641\u0629 JSON \u0628\u0647\u0630\u0627 \u0627\u0644\u0634\u0643\u0644:
[{
  "doorType": "\u0646\u0648\u0639 \u0627\u0644\u0628\u0627\u0628",
  "woodType": "\u0645\u0627\u062F\u0629 \u0627\u0644\u0628\u0627\u0628 (\u0645\u0646 \u0627\u0644\u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u062A\u0627\u062D\u0629)",
  "color": "\u0627\u0644\u0644\u0648\u0646 (\u0645\u0646 \u0627\u0644\u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u062A\u0627\u062D\u0629)",
  "width": 90,
  "height": 210,
  "thickness": 4,
  "quantity": 1,
  "unitPrice": 0,
  "notes": "\u0645\u0644\u0627\u062D\u0638\u0627\u062A",
  "valid": true,
  "error": null,
  "selections": {}
}]`;
      const response = await invokeLLM({
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "excel_items",
            strict: true,
            schema: {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      doorType: { type: "string" },
                      woodType: { type: ["string", "null"] },
                      color: { type: ["string", "null"] },
                      width: { type: "number" },
                      height: { type: "number" },
                      thickness: { type: "number" },
                      quantity: { type: "number" },
                      unitPrice: { type: "number" },
                      notes: { type: ["string", "null"] },
                      valid: { type: "boolean" },
                      error: { type: ["string", "null"] },
                      selections: {
                        type: "object",
                        additionalProperties: { type: "string" }
                      }
                    },
                    required: [
                      "doorType",
                      "width",
                      "height",
                      "thickness",
                      "quantity",
                      "unitPrice",
                      "valid",
                      "error",
                      "selections"
                    ],
                    additionalProperties: false
                  }
                }
              },
              required: ["items"],
              additionalProperties: false
            }
          }
        }
      });
      const content = response.choices?.[0]?.message?.content;
      if (content) {
        const parsed = JSON.parse(content);
        parsedItems = (parsed.items || []).map((item, idx) => {
          const matchedMaterial = item.woodType ? fuzzyMatch(item.woodType, opts.materials) : null;
          const matchedColor = item.color ? fuzzyMatch(item.color, opts.colors) : null;
          const widthOk = item.width >= widthMin && item.width <= widthMax;
          const heightOk = item.height >= heightMin && item.height <= heightMax;
          const qtyOk = item.quantity > 0;
          const materialOk = !item.woodType || matchedMaterial !== null;
          const colorOk = !item.color || matchedColor !== null;
          let errorMsg = item.error;
          if (!widthOk)
            errorMsg = `\u0627\u0644\u0639\u0631\u0636 ${item.width} \u0633\u0645 \u062E\u0627\u0631\u062C \u0627\u0644\u0646\u0637\u0627\u0642 (${widthMin}-${widthMax})`;
          else if (!heightOk)
            errorMsg = `\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639 ${item.height} \u0633\u0645 \u062E\u0627\u0631\u062C \u0627\u0644\u0646\u0637\u0627\u0642 (${heightMin}-${heightMax})`;
          else if (!qtyOk) errorMsg = "\u0627\u0644\u0643\u0645\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631";
          else if (!materialOk)
            errorMsg = `\u0645\u0627\u062F\u0629 \u0627\u0644\u0628\u0627\u0628 "${item.woodType}" \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u0629. \u0627\u0644\u062E\u064A\u0627\u0631\u0627\u062A: ${opts.materials.map((m) => m.label).join(", ")}`;
          else if (!colorOk)
            errorMsg = `\u0627\u0644\u0644\u0648\u0646 "${item.color}" \u063A\u064A\u0631 \u0645\u062A\u0627\u062D. \u0627\u0644\u062E\u064A\u0627\u0631\u0627\u062A: ${opts.colors.filter((c) => c.id !== "custom").map((c) => c.label).join(", ")}`;
          const isValid = item.valid && widthOk && heightOk && qtyOk && materialOk && colorOk;
          return {
            id: `excel-${idx}-${Date.now()}`,
            doorType: item.doorType || "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F",
            woodType: matchedMaterial ? matchedMaterial.label : item.woodType || "",
            woodTypeId: matchedMaterial?.id || null,
            color: matchedColor ? matchedColor.label : item.color || "",
            colorId: matchedColor?.id || null,
            colorHex: matchedColor?.hex || "#C8A96E",
            width: item.width,
            height: item.height,
            thickness: item.thickness || 4,
            quantity: item.quantity,
            unitPrice: item.unitPrice || 0,
            notes: item.notes || "",
            selections: item.selections || {},
            valid: isValid,
            error: isValid ? null : errorMsg,
            // بيانات المطابقة للعرض في الواجهة
            matchInfo: {
              materialMatched: matchedMaterial !== null,
              colorMatched: matchedColor !== null,
              originalMaterial: item.woodType,
              originalColor: item.color
            }
          };
        });
      }
    } catch (err) {
      aiError = "\u062A\u0639\u0630\u0651\u0631 \u062A\u062D\u0644\u064A\u0644 \u0627\u0644\u0645\u0644\u0641 \u0628\u0627\u0644\u0630\u0643\u0627\u0621 \u0627\u0644\u0627\u0635\u0637\u0646\u0627\u0639\u064A. \u064A\u0631\u062C\u0649 \u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u064A\u062F\u0648\u064A\u0627\u064B.";
      parsedItems = rows.slice(0, 100).map((row, idx) => {
        const get = (i) => String(row[i] || "").trim();
        const num = (i, def = 0) => parseFloat(get(i)) || def;
        const rawMaterial = get(1);
        const rawColor = get(2);
        const matchedMaterial = rawMaterial ? fuzzyMatch(rawMaterial, opts.materials) : null;
        const matchedColor = rawColor ? fuzzyMatch(rawColor, opts.colors) : null;
        return {
          id: `excel-${idx}-${Date.now()}`,
          doorType: get(0) || "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F",
          woodType: matchedMaterial ? matchedMaterial.label : rawMaterial,
          woodTypeId: matchedMaterial?.id || null,
          color: matchedColor ? matchedColor.label : rawColor,
          colorId: matchedColor?.id || null,
          colorHex: matchedColor?.hex || "#C8A96E",
          width: num(3, 90),
          height: num(4, 210),
          thickness: num(5, 4),
          quantity: Math.max(1, num(6, 1)),
          unitPrice: num(7, 0),
          notes: get(8) || "",
          selections: {},
          valid: true,
          error: null,
          matchInfo: {
            materialMatched: matchedMaterial !== null,
            colorMatched: matchedColor !== null,
            originalMaterial: rawMaterial,
            originalColor: rawColor
          }
        };
      });
    }
    return {
      items: parsedItems,
      totalRows: rows.length,
      validCount: parsedItems.filter((i) => i.valid).length,
      errorCount: parsedItems.filter((i) => !i.valid).length,
      aiError,
      fileName: input.fileName,
      // إرجاع الخيارات المتاحة للواجهة لاستخدامها في نموذج التعديل
      availableOptions: {
        materials: opts.materials.map((m) => ({ id: m.id, label: m.label })),
        colors: opts.colors.map((c) => ({
          id: c.id,
          label: c.label,
          hex: c.hex
        })),
        shapes: opts.shapes.map((s) => ({ id: s.id, label: s.label }))
      }
    };
  }),
  // ── توليد قالب Excel ديناميكي ─────────────────────────────────────────────
  generateTemplate: publicProcedure.mutation(async () => {
    const opts = await fetchParsedOptions();
    const materials = opts.materials.map((m) => m.label);
    const colors = opts.colors.filter((c) => c.id !== "custom").map((c) => c.label);
    const shapes = opts.shapes.map((s) => s.label);
    const customDimGroup = opts.dimGroups.find(
      (g) => g.id === "custom_dimensions"
    );
    const standardGroup = opts.dimGroups.find((g) => g.id === "standard_sizes");
    const widthMin = customDimGroup?.min ?? 50;
    const widthMax = customDimGroup?.max ?? 200;
    const standardSizes = standardGroup?.values.filter((v) => v.enabled).map((v) => v.label) ?? ["90\xD7210 \u0633\u0645", "100\xD7210 \u0633\u0645", "80\xD7200 \u0633\u0645"];
    const wb = XLSX.utils.book_new();
    const mainData = [
      // رأس الجدول
      [
        "\u0646\u0648\u0639 \u0627\u0644\u0628\u0627\u0628 *",
        "\u0645\u0627\u062F\u0629 \u0627\u0644\u0628\u0627\u0628",
        "\u0627\u0644\u0644\u0648\u0646",
        "\u0627\u0644\u0639\u0631\u0636 (\u0633\u0645) *",
        "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639 (\u0633\u0645) *",
        "\u0627\u0644\u0633\u0645\u0627\u0643\u0629 (\u0633\u0645)",
        "\u0627\u0644\u0643\u0645\u064A\u0629 *",
        "\u0633\u0639\u0631 \u0627\u0644\u0648\u062D\u062F\u0629",
        "\u0645\u0644\u0627\u062D\u0638\u0627\u062A"
      ],
      // صفوف مثال
      [
        materials[0] ?? "WPC",
        materials[0] ?? "WPC",
        colors[0] ?? "\u0623\u0628\u064A\u0636",
        90,
        210,
        4,
        5,
        0,
        "\u0645\u062B\u0627\u0644: \u0645\u0634\u0631\u0648\u0639 \u0641\u064A\u0644\u0627 \u0627\u0644\u0631\u064A\u0627\u0636"
      ],
      [
        materials[1] ?? "\u062E\u0634\u0628",
        materials[1] ?? "\u062E\u0634\u0628",
        colors[1] ?? "\u062C\u0648\u0632 \u062F\u0627\u0643\u0646",
        100,
        210,
        4,
        2,
        0,
        ""
      ],
      ["", "", "", "", "", "", "", "", ""],
      ["", "", "", "", "", "", "", "", ""],
      ["", "", "", "", "", "", "", "", ""],
      ["", "", "", "", "", "", "", "", ""],
      ["", "", "", "", "", "", "", "", ""]
    ];
    const ws = XLSX.utils.aoa_to_sheet(mainData);
    ws["!cols"] = [
      { wch: 20 },
      { wch: 20 },
      { wch: 18 },
      { wch: 14 },
      { wch: 16 },
      { wch: 14 },
      { wch: 12 },
      { wch: 14 },
      { wch: 30 }
    ];
    XLSX.utils.book_append_sheet(wb, ws, "\u0627\u0644\u0637\u0644\u0628");
    const maxRows = Math.max(
      materials.length,
      colors.length,
      shapes.length,
      standardSizes.length
    );
    const refHeaders = [
      "\u0645\u0648\u0627\u062F \u0627\u0644\u0628\u0627\u0628 \u0627\u0644\u0645\u062A\u0627\u062D\u0629",
      "\u0627\u0644\u0623\u0644\u0648\u0627\u0646 \u0627\u0644\u0645\u062A\u0627\u062D\u0629",
      "\u0623\u0634\u0643\u0627\u0644 \u0627\u0644\u0628\u0627\u0628",
      "\u0627\u0644\u0645\u0642\u0627\u0633\u0627\u062A \u0627\u0644\u0642\u064A\u0627\u0633\u064A\u0629",
      "\u0645\u0644\u0627\u062D\u0638\u0627\u062A"
    ];
    const refData = [refHeaders];
    for (let i = 0; i < maxRows; i++) {
      refData.push([
        materials[i] ?? "",
        colors[i] ?? "",
        shapes[i] ?? "",
        standardSizes[i] ?? "",
        i === 0 ? `\u0627\u0644\u0639\u0631\u0636: ${widthMin}-${widthMax} \u0633\u0645` : i === 1 ? "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639: 150-300 \u0633\u0645" : i === 2 ? "\u0627\u0644\u0633\u0645\u0627\u0643\u0629: 3-8 \u0633\u0645" : ""
      ]);
    }
    const wsRef = XLSX.utils.aoa_to_sheet(refData);
    wsRef["!cols"] = [
      { wch: 22 },
      { wch: 22 },
      { wch: 22 },
      { wch: 20 },
      { wch: 28 }
    ];
    XLSX.utils.book_append_sheet(wb, wsRef, "\u0627\u0644\u0642\u064A\u0645 \u0627\u0644\u0645\u0631\u062C\u0639\u064A\u0629");
    const instrData = [
      ["\u062A\u0639\u0644\u064A\u0645\u0627\u062A \u0645\u0644\u0621 \u0627\u0644\u0646\u0645\u0648\u0630\u062C"],
      [""],
      ["\u0627\u0644\u062D\u0642\u0648\u0644 \u0627\u0644\u0625\u0644\u0632\u0627\u0645\u064A\u0629 (*):", "\u0646\u0648\u0639 \u0627\u0644\u0628\u0627\u0628\u060C \u0627\u0644\u0639\u0631\u0636\u060C \u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639\u060C \u0627\u0644\u0643\u0645\u064A\u0629"],
      ["\u0645\u0627\u062F\u0629 \u0627\u0644\u0628\u0627\u0628:", `\u0627\u062E\u062A\u0631 \u0645\u0646: ${materials.join(", ")}`],
      ["\u0627\u0644\u0644\u0648\u0646:", `\u0627\u062E\u062A\u0631 \u0645\u0646: ${colors.join(", ")}`],
      ["\u0627\u0644\u0639\u0631\u0636:", `\u0628\u064A\u0646 ${widthMin} \u0648${widthMax} \u0633\u0645`],
      ["\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639:", "\u0628\u064A\u0646 150 \u0648300 \u0633\u0645"],
      ["\u0627\u0644\u0633\u0645\u0627\u0643\u0629:", "\u0628\u064A\u0646 3 \u06488 \u0633\u0645 (\u0627\u0641\u062A\u0631\u0627\u0636\u064A: 4)"],
      ["\u0627\u0644\u0643\u0645\u064A\u0629:", "\u0631\u0642\u0645 \u0645\u0648\u062C\u0628"],
      [""],
      ["\u0645\u0644\u0627\u062D\u0638\u0629:", "\u064A\u0645\u0643\u0646 \u062A\u0631\u0643 \u062D\u0642\u0644 \u0627\u0644\u0633\u0639\u0631 \u0641\u0627\u0631\u063A\u0627\u064B \u0648\u0633\u064A\u062A\u0645 \u062A\u062D\u062F\u064A\u062F\u0647 \u0645\u0646 \u0642\u0650\u0628\u0644 \u0627\u0644\u0625\u062F\u0627\u0631\u0629"]
    ];
    const wsInstr = XLSX.utils.aoa_to_sheet(instrData);
    wsInstr["!cols"] = [{ wch: 20 }, { wch: 50 }];
    XLSX.utils.book_append_sheet(wb, wsInstr, "\u0627\u0644\u062A\u0639\u0644\u064A\u0645\u0627\u062A");
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const base64 = buffer.toString("base64");
    return { base64, fileName: "sindian_order_template.xlsx" };
  })
});

// server/payments.router.ts
import { z as z6 } from "zod/v4";
import { eq as eq12, desc as desc5, and as and11 } from "drizzle-orm";
var paymentMethodEnum = z6.enum([
  "cash",
  "bank_transfer",
  "cheque",
  "card",
  "other"
]);
var paymentStatusEnum = z6.enum(["confirmed", "pending", "cancelled"]);
async function recomputeOrderPaymentStatus(orderNumber) {
  const order = await db.query.distributorOrders.findFirst({
    where: eq12(schema_exports.distributorOrders.orderNumber, orderNumber)
  });
  if (!order) return;
  const payments = await db.query.distributorPayments.findMany({
    where: and11(
      eq12(schema_exports.distributorPayments.orderNumber, orderNumber),
      eq12(schema_exports.distributorPayments.status, "confirmed")
    )
  });
  const totalPaid = payments.reduce((s, p) => s + (p.amount ?? 0), 0);
  const orderTotal = order.totalAmount ?? 0;
  let newStatus;
  if (totalPaid <= 0) newStatus = "unpaid";
  else if (totalPaid < orderTotal) newStatus = "partial";
  else newStatus = "paid";
  await db.update(schema_exports.distributorOrders).set({ paymentStatus: newStatus }).where(eq12(schema_exports.distributorOrders.orderNumber, orderNumber));
}
var paymentsRouter = router({
  // ── List payments (Admin) ────────────────────────────────
  list: adminProcedure.input(z6.object({ distributorId: z6.number().int() })).query(async ({ input }) => {
    return db.query.distributorPayments.findMany({
      where: eq12(schema_exports.distributorPayments.distributorId, input.distributorId),
      orderBy: [desc5(schema_exports.distributorPayments.paymentDate)]
    });
  }),
  // ── Create payment (Admin) ───────────────────────────────
  create: adminProcedure.input(
    z6.object({
      distributorId: z6.number().int(),
      orderNumber: z6.string().min(1).optional(),
      amount: z6.number().nonnegative(),
      method: paymentMethodEnum.default("bank_transfer"),
      reference: z6.string().optional(),
      note: z6.string().optional(),
      paymentDate: z6.string().optional(),
      // ISO date string
      status: paymentStatusEnum.default("confirmed")
    })
  ).mutation(async ({ input }) => {
    const [inserted] = await db.insert(schema_exports.distributorPayments).values({
      distributorId: input.distributorId,
      orderNumber: input.orderNumber ?? null,
      amount: input.amount,
      method: input.method,
      reference: input.reference ?? null,
      note: input.note ?? null,
      paymentDate: input.paymentDate ? new Date(input.paymentDate) : /* @__PURE__ */ new Date(),
      status: input.status
    }).$returningId();
    if (input.orderNumber) {
      await recomputeOrderPaymentStatus(input.orderNumber);
    }
    return { success: true, id: inserted.id };
  }),
  // ── My payments (Distributor, read-only) ─────────────────
  myPayments: distributorProcedure.query(async ({ ctx }) => {
    return db.query.distributorPayments.findMany({
      where: eq12(schema_exports.distributorPayments.distributorId, ctx.distributor.id),
      orderBy: [desc5(schema_exports.distributorPayments.paymentDate)]
    });
  })
});

// server/zatca.router.ts
import { TRPCError as TRPCError6 } from "@trpc/server";
import { z as z7 } from "zod/v4";
import { eq as eq14, desc as desc7, sql as sql4 } from "drizzle-orm";
import QRCode from "qrcode";
import { v4 as uuidv42 } from "uuid";
import crypto2 from "crypto";

// server/zatca.service.ts
import crypto from "crypto";
import { eq as eq13, desc as desc6, and as and12, sql as sql3 } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
var ZATCA_API_BASE = {
  sandbox: "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal",
  production: "https://gw-fatoora.zatca.gov.sa/e-invoicing/core"
};
var ZATCA_FIRST_PIH = "NWZlY2ViYjZkYTIzOTQ5NDk0ZjUxNGZlNGI3YmNhODgxYTdiZDJiZGU3OGFiNjQxNDgxZGVhODNkNTM4ZjE4OA==";
function encodeTLV(tag, value) {
  const valueBytes = Buffer.from(value, "utf8");
  return Buffer.concat([Buffer.from([tag, valueBytes.length]), valueBytes]);
}
function buildZatcaQRData(params) {
  const parts = [
    encodeTLV(1, params.sellerName),
    encodeTLV(2, params.vatNumber),
    encodeTLV(3, params.timestamp),
    encodeTLV(4, params.totalWithVat),
    encodeTLV(5, params.vatAmount)
  ];
  if (params.invoiceHash) parts.push(encodeTLV(6, params.invoiceHash));
  return Buffer.concat(parts).toString("base64");
}
function escapeXml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function formatInvoiceNumber(counter, year) {
  return `SIND-${year}-${String(counter).padStart(6, "0")}`;
}
function buildUblXml(p) {
  const isSimplified = p.invoiceType === "simplified";
  const subTypeCode = isSimplified ? "020000" : "010000";
  const profileId = isSimplified ? "reporting:1.0" : "clearance:1.0";
  const buyerVatXml = p.buyer.vatNumber ? `
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${escapeXml(p.buyer.vatNumber)}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>` : "";
  const linesXml = p.lineItems.map(
    (item, i) => `
    <cac:InvoiceLine>
      <cbc:ID>${i + 1}</cbc:ID>
      <cbc:InvoicedQuantity unitCode="PCE">${item.quantity}</cbc:InvoicedQuantity>
      <cbc:LineExtensionAmount currencyID="SAR">${item.lineSubtotal.toFixed(2)}</cbc:LineExtensionAmount>
      <cac:TaxTotal>
        <cbc:TaxAmount currencyID="SAR">${item.vatAmount.toFixed(2)}</cbc:TaxAmount>
        <cbc:RoundingAmount currencyID="SAR">${item.lineTotal.toFixed(2)}</cbc:RoundingAmount>
      </cac:TaxTotal>
      <cac:Item>
        <cbc:Name>${escapeXml(item.description)}</cbc:Name>
        <cac:ClassifiedTaxCategory>
          <cbc:ID>S</cbc:ID>
          <cbc:Percent>${item.vatRate.toFixed(2)}</cbc:Percent>
          <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
        </cac:ClassifiedTaxCategory>
      </cac:Item>
      <cac:Price>
        <cbc:PriceAmount currencyID="SAR">${item.unitPrice.toFixed(2)}</cbc:PriceAmount>
        <cbc:AllowanceCharge>
          <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
          <cbc:AllowanceChargeReason>discount</cbc:AllowanceChargeReason>
          <cbc:Amount currencyID="SAR">0.00</cbc:Amount>
        </cbc:AllowanceCharge>
      </cac:Price>
    </cac:InvoiceLine>`
  ).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
         xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">
  <ext:UBLExtensions>
    <ext:UBLExtension>
      <ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:ext:CADES</ext:ExtensionURI>
      <ext:ExtensionContent/>
    </ext:UBLExtension>
  </ext:UBLExtensions>
  <cbc:ProfileID>${profileId}</cbc:ProfileID>
  <cbc:ID>${escapeXml(p.invoiceNumber)}</cbc:ID>
  <cbc:UUID>${p.uuid}</cbc:UUID>
  <cbc:IssueDate>${p.issueDate}</cbc:IssueDate>
  <cbc:IssueTime>${p.issueTime}</cbc:IssueTime>
  <cbc:InvoiceTypeCode name="${subTypeCode}">388</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode>
  <cbc:TaxCurrencyCode>SAR</cbc:TaxCurrencyCode>
  <cac:AdditionalDocumentReference>
    <cbc:ID>ICV</cbc:ID>
    <cbc:UUID>${p.invoiceCounter}</cbc:UUID>
  </cac:AdditionalDocumentReference>
  <cac:AdditionalDocumentReference>
    <cbc:ID>PIH</cbc:ID>
    <cbc:Attachment>
      <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${p.previousInvoiceHashB64}</cbc:EmbeddedDocumentBinaryObject>
    </cbc:Attachment>
  </cac:AdditionalDocumentReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification>
        <cbc:ID schemeID="CRN">${escapeXml(p.seller.crNumber ?? "")}</cbc:ID>
      </cac:PartyIdentification>
      <cac:PostalAddress>
        <cbc:StreetName>${escapeXml(p.seller.address ?? "")}</cbc:StreetName>
        <cbc:CityName>${escapeXml(p.seller.city ?? "\u0627\u0644\u0631\u064A\u0627\u0636")}</cbc:CityName>
        <cbc:PostalZone>${escapeXml(p.seller.postalCode ?? "")}</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${escapeXml(p.seller.vatNumber)}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${escapeXml(p.seller.name)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PostalAddress>
        <cbc:StreetName>${escapeXml(p.buyer.address ?? "")}</cbc:StreetName>
        <cbc:CityName></cbc:CityName>
        <cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>${buyerVatXml}
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${escapeXml(p.buyer.name)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="SAR">${p.vatAmountRiyals.toFixed(2)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="SAR">${p.subtotalRiyals.toFixed(2)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="SAR">${p.vatAmountRiyals.toFixed(2)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>15.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="SAR">${p.subtotalRiyals.toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="SAR">${p.subtotalRiyals.toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="SAR">${p.totalRiyals.toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:AllowanceTotalAmount currencyID="SAR">0.00</cbc:AllowanceTotalAmount>
    <cbc:PrepaidAmount currencyID="SAR">0.00</cbc:PrepaidAmount>
    <cbc:PayableAmount currencyID="SAR">${p.totalRiyals.toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${linesXml}
</Invoice>`;
}
async function submitToZatcaPortal(invoiceId) {
  const nowMs = Date.now();
  const [invoice] = await db.select().from(taxInvoices).where(eq13(taxInvoices.id, invoiceId));
  if (!invoice) throw new Error(`\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 ${invoiceId} \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629`);
  const [settings] = await db.select().from(zatcaSettings).limit(1);
  if (!settings) throw new Error("\u064A\u0631\u062C\u0649 \u0625\u0639\u062F\u0627\u062F \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0634\u0631\u0643\u0629 \u0627\u0644\u0636\u0631\u064A\u0628\u064A\u0629 \u0623\u0648\u0644\u0627\u064B");
  if (!settings.zatcaCsid || !settings.zatcaCsidSecret) {
    await db.update(taxInvoices).set({ zatcaStatus: "pending", updatedAt: nowMs }).where(eq13(taxInvoices.id, invoiceId));
    return {
      success: false,
      zatcaStatus: "pending",
      responseCode: "N/A",
      warnings: [],
      message: "\u0644\u0645 \u064A\u062A\u0645 \u0625\u0639\u062F\u0627\u062F \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0639\u062A\u0645\u0627\u062F ZATCA (CSID). \u0623\u0636\u0641\u0647\u0627 \u0645\u0646 \u0625\u0639\u062F\u0627\u062F\u0627\u062A ZATCA \u062B\u0645 \u0623\u0639\u0650\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629."
    };
  }
  const lineItems = (() => {
    try {
      return typeof invoice.lineItems === "string" ? JSON.parse(invoice.lineItems) : invoice.lineItems;
    } catch {
      return [];
    }
  })();
  const counterMatch = invoice.invoiceNumber.match(/(\d+)$/);
  const invoiceCounter = counterMatch ? parseInt(counterMatch[1], 10) : 1;
  const previousInvoiceHashB64 = invoice.previousInvoiceHash ? Buffer.from(invoice.previousInvoiceHash, "hex").toString("base64") : ZATCA_FIRST_PIH;
  const ublXml = buildUblXml({
    invoiceNumber: invoice.invoiceNumber,
    uuid: invoice.uuid,
    issueDate: invoice.issueDate,
    issueTime: invoice.issueTime,
    invoiceType: invoice.invoiceType,
    invoiceCounter,
    previousInvoiceHashB64,
    seller: {
      name: invoice.sellerName,
      vatNumber: invoice.sellerVatNumber,
      crNumber: invoice.sellerCrNumber ?? void 0,
      address: invoice.sellerAddress ?? void 0,
      city: invoice.sellerCity ?? void 0,
      postalCode: invoice.sellerPostalCode ?? void 0
    },
    buyer: {
      name: invoice.buyerName,
      vatNumber: invoice.buyerVatNumber ?? void 0,
      address: invoice.buyerAddress ?? void 0
    },
    lineItems,
    subtotalRiyals: invoice.subtotalHalala / 100,
    vatAmountRiyals: invoice.vatAmountHalala / 100,
    totalRiyals: invoice.totalHalala / 100
  });
  const xmlHashB64 = crypto.createHash("sha256").update(ublXml, "utf8").digest("base64");
  const env2 = settings.zatcaEnvironment ?? "sandbox";
  const baseUrl = ZATCA_API_BASE[env2];
  const isSimplified = invoice.invoiceType === "simplified";
  const endpoint = isSimplified ? `${baseUrl}/invoices/reporting/single` : `${baseUrl}/invoices/clearance/single`;
  const authHeader = "Basic " + Buffer.from(`${settings.zatcaCsid}:${settings.zatcaCsidSecret}`).toString(
    "base64"
  );
  await db.update(taxInvoices).set({
    zatcaStatus: "submitted",
    zatcaSubmittedAt: nowMs,
    zatcaInvoiceXml: ublXml,
    updatedAt: nowMs
  }).where(eq13(taxInvoices.id, invoiceId));
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept-Version": "V2",
        "Accept-Language": "en",
        Authorization: authHeader
      },
      body: JSON.stringify({
        invoiceHash: xmlHashB64,
        uuid: invoice.uuid,
        invoice: Buffer.from(ublXml, "utf8").toString("base64")
      }),
      signal: AbortSignal.timeout(3e4)
    });
    const responseCode = String(response.status);
    const body = await response.json().catch(() => ({}));
    const isSuccess = response.ok;
    const zatcaStatus = isSuccess ? isSimplified ? "reported" : "cleared" : "error";
    const rawWarnings = body.warnings ?? body.warningMessages ?? [];
    const warnings = rawWarnings.map(
      (w) => typeof w === "string" ? w : JSON.stringify(w)
    );
    const errorMessages = (body.errorMessages ?? body.errors ?? []).map((e) => typeof e === "string" ? e : JSON.stringify(e)).join(" | ");
    await db.update(taxInvoices).set({
      zatcaStatus,
      zatcaResponseCode: responseCode,
      zatcaWarnings: warnings.length ? JSON.stringify(warnings) : null,
      updatedAt: Date.now()
    }).where(eq13(taxInvoices.id, invoiceId));
    return {
      success: isSuccess,
      zatcaStatus,
      responseCode,
      warnings,
      message: isSuccess ? isSimplified ? "\u2713 \u062A\u0645 \u0627\u0644\u0625\u0628\u0644\u0627\u063A \u0628\u0646\u062C\u0627\u062D \u0625\u0644\u0649 \u0628\u0648\u0627\u0628\u0629 ZATCA (Reported)" : "\u2713 \u062A\u0645\u062A \u0627\u0644\u0645\u0642\u0627\u0635\u0629 \u0628\u0646\u062C\u0627\u062D \u0645\u0639 ZATCA (Cleared)" : errorMessages || "\u0641\u0634\u0644 \u0627\u0644\u0625\u0631\u0633\u0627\u0644 \u2014 \u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u062D\u0627\u0644\u0629 \u0641\u064A \u0628\u0648\u0627\u0628\u0629 ZATCA"
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "\u062E\u0637\u0623 \u063A\u064A\u0631 \u0645\u062A\u0648\u0642\u0639 \u0641\u064A \u0627\u0644\u0627\u062A\u0635\u0627\u0644";
    await db.update(taxInvoices).set({
      zatcaStatus: "error",
      zatcaResponseCode: "NET",
      zatcaWarnings: JSON.stringify([msg]),
      updatedAt: Date.now()
    }).where(eq13(taxInvoices.id, invoiceId));
    return {
      success: false,
      zatcaStatus: "error",
      responseCode: "NET",
      warnings: [msg],
      message: "\u062A\u0639\u0630\u0651\u0631 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u0628\u0648\u0627\u0628\u0629 ZATCA: " + msg
    };
  }
}
async function createInvoiceFromOrder(orderId7) {
  const [existing] = await db.select({
    id: taxInvoices.id,
    invoiceNumber: taxInvoices.invoiceNumber
  }).from(taxInvoices).where(
    and12(
      eq13(taxInvoices.sourceType, "door_order"),
      eq13(taxInvoices.sourceId, orderId7)
    )
  ).limit(1);
  if (existing) {
    return {
      invoiceId: existing.id,
      invoiceNumber: existing.invoiceNumber,
      skipped: true
    };
  }
  const [order] = await db.select().from(doorOrders).where(eq13(doorOrders.id, orderId7));
  if (!order) throw new Error(`\u0627\u0644\u0637\u0644\u0628 ${orderId7} \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F`);
  const [settings] = await db.select().from(zatcaSettings).limit(1);
  if (!settings)
    throw new Error("\u064A\u0631\u062C\u0649 \u0625\u0639\u062F\u0627\u062F \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0634\u0631\u0643\u0629 \u0627\u0644\u0636\u0631\u064A\u0628\u064A\u0629 \u0623\u0648\u0644\u0627\u064B \u0645\u0646 \u0625\u0639\u062F\u0627\u062F\u0627\u062A ZATCA");
  const totalHalala = order.totalPrice;
  const subtotalHalala = Math.round(totalHalala / 1.15);
  const vatAmountHalala = totalHalala - subtotalHalala;
  const selections = order.selections;
  const dimensions = order.dimensions;
  let description = order.productName;
  if (dimensions && Object.keys(dimensions).length > 0) {
    const dimParts = Object.entries(dimensions).map(([k, v]) => `${k}: ${v}\u0633\u0645`).join(", ");
    description += ` \u2014 ${dimParts}`;
  }
  if (selections) {
    const selVals = Object.values(selections).filter((v) => v && v !== "false" && v !== "true").slice(0, 4);
    if (selVals.length) description += ` \u2014 ${selVals.join(", ")}`;
  }
  const qty = order.totalDoors ?? 1;
  const unitSubtotalHalala = Math.round(subtotalHalala / qty);
  const unitVatHalala = Math.round(vatAmountHalala / qty);
  const lineItems = [
    {
      description,
      quantity: qty,
      unitPrice: unitSubtotalHalala / 100,
      vatRate: 15,
      vatAmount: vatAmountHalala / 100,
      lineSubtotal: subtotalHalala / 100,
      lineTotal: totalHalala / 100
    }
  ];
  const year = (/* @__PURE__ */ new Date()).getFullYear();
  await db.update(zatcaSettings).set({ invoiceCounter: sql3`invoice_counter + 1`, updatedAt: Date.now() }).where(eq13(zatcaSettings.id, settings.id));
  const [updatedSettings] = await db.select({ counter: zatcaSettings.invoiceCounter }).from(zatcaSettings).where(eq13(zatcaSettings.id, settings.id));
  const newCounter = updatedSettings?.counter ?? 1;
  const invoiceNumber = formatInvoiceNumber(newCounter, year);
  const [prevInvoice] = await db.select({
    invoiceHash: taxInvoices.invoiceHash,
    invoiceNumber: taxInvoices.invoiceNumber
  }).from(taxInvoices).orderBy(desc6(taxInvoices.createdAt)).limit(1);
  const now = /* @__PURE__ */ new Date();
  const issueDate = now.toISOString().split("T")[0];
  const issueTime = now.toTimeString().split(" ")[0];
  const timestamp2 = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const uuid = uuidv4();
  const previousInvoiceHash = prevInvoice?.invoiceHash ?? null;
  const invoiceHash = crypto.createHash("sha256").update(
    JSON.stringify({
      uuid,
      invoiceNumber,
      issueDate,
      issueTime,
      sellerVatNumber: settings.vatNumber,
      buyerName: order.customerName,
      totalHalala,
      vatAmountHalala,
      lineItems,
      previousInvoiceHash: previousInvoiceHash ?? "FIRST"
    })
  ).digest("hex");
  const qrData = buildZatcaQRData({
    sellerName: settings.sellerName,
    vatNumber: settings.vatNumber,
    timestamp: timestamp2,
    totalWithVat: (totalHalala / 100).toFixed(2),
    vatAmount: (vatAmountHalala / 100).toFixed(2),
    invoiceHash
  });
  const nowMs = Date.now();
  const [insertResult] = await db.insert(taxInvoices).values({
    uuid,
    invoiceNumber,
    invoiceType: "simplified",
    invoiceTypeCode: "388",
    invoiceSubTypeCode: "020000",
    previousInvoiceHash: previousInvoiceHash ?? void 0,
    previousInvoiceNumber: prevInvoice?.invoiceNumber ?? void 0,
    issueDate,
    issueTime,
    sellerName: settings.sellerName,
    sellerVatNumber: settings.vatNumber,
    sellerCrNumber: settings.crNumber ?? void 0,
    sellerAddress: settings.address ?? void 0,
    sellerCity: settings.city ?? void 0,
    sellerPostalCode: settings.postalCode ?? void 0,
    buyerName: order.customerName,
    buyerPhone: order.customerPhone,
    buyerEmail: order.customerEmail ?? void 0,
    lineItems,
    subtotalHalala,
    vatAmountHalala,
    totalHalala,
    vatRate: 15,
    qrCodeData: qrData,
    invoiceHash,
    status: "issued",
    paymentStatus: order.paymentStatus ?? "unpaid",
    sourceType: "door_order",
    sourceId: orderId7,
    zatcaStatus: "pending",
    notes: order.notes ?? void 0,
    createdAt: nowMs,
    updatedAt: nowMs
  });
  const invoiceId = Number(insertResult.insertId);
  if (settings.zatcaCsid && settings.zatcaCsidSecret) {
    submitToZatcaPortal(invoiceId).catch(() => {
    });
  }
  return { invoiceId, invoiceNumber };
}

// server/zatca.router.ts
function computeInvoiceHash(data) {
  return crypto2.createHash("sha256").update(JSON.stringify(data)).digest("hex");
}
function formatInvoiceNumber2(counter, year) {
  return `SIND-${year}-${String(counter).padStart(6, "0")}`;
}
var toHalala = (riyals) => Math.round(riyals * 100);
var fromHalala = (halala) => (halala / 100).toFixed(2);
var lineItemSchema2 = z7.object({
  description: z7.string().min(1),
  descriptionEn: z7.string().optional(),
  quantity: z7.number().positive(),
  unitPrice: z7.number().nonnegative(),
  // بدون ضريبة
  vatRate: z7.number().min(0).max(100).default(15)
});
var zatcaRouter = router({
  // ── جلب إعدادات الشركة الضريبية ──────────────────────────────────────────
  getSettings: adminProcedure.query(async () => {
    const rows = await db.select().from(zatcaSettings).limit(1);
    return rows[0] ?? null;
  }),
  // ── تحديث إعدادات الشركة الضريبية ────────────────────────────────────────
  updateSettings: adminProcedure.input(
    z7.object({
      sellerName: z7.string().min(1),
      sellerNameEn: z7.string().optional(),
      vatNumber: z7.string().length(15),
      crNumber: z7.string().optional(),
      address: z7.string().optional(),
      city: z7.string().optional(),
      postalCode: z7.string().optional(),
      phone: z7.string().optional(),
      email: z7.string().email().optional(),
      // ZATCA Phase 2 API credentials
      zatcaEnvironment: z7.enum(["sandbox", "production"]).optional(),
      zatcaCsid: z7.string().optional(),
      zatcaCsidSecret: z7.string().optional()
    })
  ).mutation(async ({ input }) => {
    const existing = await db.select({ id: zatcaSettings.id }).from(zatcaSettings).limit(1);
    const now = Date.now();
    if (existing.length > 0) {
      await db.update(zatcaSettings).set({ ...input, updatedAt: now }).where(eq14(zatcaSettings.id, existing[0].id));
    } else {
      await db.insert(zatcaSettings).values({ ...input, updatedAt: now });
    }
    return { success: true };
  }),
  // ── قائمة الفواتير الضريبية ───────────────────────────────────────────────
  list: adminProcedure.input(
    z7.object({
      status: z7.enum(["draft", "issued", "paid", "cancelled"]).optional(),
      invoiceType: z7.enum(["standard", "simplified"]).optional()
    }).optional()
  ).query(async ({ input }) => {
    const rows = await db.select().from(taxInvoices).orderBy(desc7(taxInvoices.createdAt));
    return rows.map((r) => ({
      ...r,
      lineItems: (() => {
        try {
          return typeof r.lineItems === "string" ? JSON.parse(r.lineItems) : r.lineItems;
        } catch {
          return [];
        }
      })(),
      subtotalRiyals: fromHalala(r.subtotalHalala),
      vatAmountRiyals: fromHalala(r.vatAmountHalala),
      totalRiyals: fromHalala(r.totalHalala)
    }));
  }),
  // ── جلب فاتورة واحدة ─────────────────────────────────────────────────────
  getById: adminProcedure.input(z7.object({ id: z7.number() })).query(async ({ input }) => {
    const rows = await db.select().from(taxInvoices).where(eq14(taxInvoices.id, input.id));
    if (!rows[0]) throw new Error("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    const r = rows[0];
    return {
      ...r,
      lineItems: (() => {
        try {
          return typeof r.lineItems === "string" ? JSON.parse(r.lineItems) : r.lineItems;
        } catch {
          return [];
        }
      })(),
      subtotalRiyals: fromHalala(r.subtotalHalala),
      vatAmountRiyals: fromHalala(r.vatAmountHalala),
      totalRiyals: fromHalala(r.totalHalala)
    };
  }),
  // ── إنشاء فاتورة ضريبية جديدة ────────────────────────────────────────────
  create: adminProcedure.input(
    z7.object({
      invoiceType: z7.enum(["standard", "simplified"]).default("simplified"),
      // بيانات المشتري
      buyerName: z7.string().min(1),
      buyerVatNumber: z7.string().length(15).optional(),
      buyerCrNumber: z7.string().optional(),
      buyerAddress: z7.string().optional(),
      buyerPhone: z7.string().optional(),
      buyerEmail: z7.string().email().optional(),
      // بنود الفاتورة
      lineItems: z7.array(lineItemSchema2).min(1),
      // مرجع الطلب (اختياري)
      sourceType: z7.enum(["door_order", "distributor_order", "manual"]).default("manual"),
      sourceId: z7.number().optional(),
      notes: z7.string().optional()
    }).refine(
      (data) => data.invoiceType !== "standard" || !!data.buyerVatNumber,
      {
        message: "\u0631\u0642\u0645 \u0627\u0644\u0636\u0631\u064A\u0628\u0629 \u0644\u0644\u0645\u0634\u062A\u0631\u064A \u0625\u0644\u0632\u0627\u0645\u064A \u0641\u064A \u0627\u0644\u0641\u0648\u0627\u062A\u064A\u0631 \u0627\u0644\u0642\u064A\u0627\u0633\u064A\u0629 (B2B)",
        path: ["buyerVatNumber"]
      }
    )
  ).mutation(async ({ input }) => {
    const settingsRows = await db.select().from(zatcaSettings).limit(1);
    const settings = settingsRows[0];
    if (!settings) throw new Error("\u064A\u0631\u062C\u0649 \u0625\u0639\u062F\u0627\u062F \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0634\u0631\u0643\u0629 \u0627\u0644\u0636\u0631\u064A\u0628\u064A\u0629 \u0623\u0648\u0644\u0627\u064B");
    let subtotalHalala = 0;
    let vatAmountHalala = 0;
    const processedItems = input.lineItems.map((item) => {
      const lineSubtotal = item.quantity * item.unitPrice;
      const lineVat = lineSubtotal * (item.vatRate / 100);
      const lineTotal = lineSubtotal + lineVat;
      subtotalHalala += toHalala(lineSubtotal);
      vatAmountHalala += toHalala(lineVat);
      return {
        description: item.description,
        descriptionEn: item.descriptionEn ?? "",
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        vatRate: item.vatRate,
        vatAmount: parseFloat(lineVat.toFixed(2)),
        lineSubtotal: parseFloat(lineSubtotal.toFixed(2)),
        lineTotal: parseFloat(lineTotal.toFixed(2))
      };
    });
    const totalHalala = subtotalHalala + vatAmountHalala;
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    await db.update(zatcaSettings).set({
      invoiceCounter: sql4`invoice_counter + 1`,
      updatedAt: Date.now()
    }).where(eq14(zatcaSettings.id, settings.id));
    const updatedSettings = await db.select({ counter: zatcaSettings.invoiceCounter }).from(zatcaSettings).where(eq14(zatcaSettings.id, settings.id)).limit(1);
    const newCounter = updatedSettings[0]?.counter ?? 1;
    const invoiceNumber = formatInvoiceNumber2(newCounter, year);
    const prevInvoiceRows = await db.select({
      invoiceHash: taxInvoices.invoiceHash,
      invoiceNumber: taxInvoices.invoiceNumber
    }).from(taxInvoices).orderBy(desc7(taxInvoices.createdAt)).limit(1);
    const previousInvoiceHash = prevInvoiceRows[0]?.invoiceHash ?? null;
    const previousInvoiceNumber = prevInvoiceRows[0]?.invoiceNumber ?? null;
    const now = /* @__PURE__ */ new Date();
    const issueDate = now.toISOString().split("T")[0];
    const issueTime = now.toTimeString().split(" ")[0];
    const timestamp2 = now.toISOString().replace(/\.\d{3}Z$/, "Z");
    const uuid = uuidv42();
    const hashInput = {
      uuid,
      invoiceNumber,
      issueDate,
      issueTime,
      sellerVatNumber: settings.vatNumber,
      buyerName: input.buyerName,
      totalHalala,
      vatAmountHalala,
      lineItems: processedItems,
      previousInvoiceHash: previousInvoiceHash ?? "FIRST"
    };
    const invoiceHash = computeInvoiceHash(hashInput);
    const qrData = buildZatcaQRData({
      sellerName: settings.sellerName,
      vatNumber: settings.vatNumber,
      timestamp: timestamp2,
      totalWithVat: fromHalala(totalHalala),
      vatAmount: fromHalala(vatAmountHalala),
      invoiceHash
    });
    const nowMs = Date.now();
    const [result] = await db.insert(taxInvoices).values({
      uuid,
      invoiceNumber,
      invoiceType: input.invoiceType,
      // BT-3: 388 = Tax Invoice (standard & simplified), 381 = Credit Note
      invoiceTypeCode: "388",
      // KSA-2: 010000 = Standard B2B, 020000 = Simplified B2C
      invoiceSubTypeCode: input.invoiceType === "standard" ? "010000" : "020000",
      previousInvoiceHash: previousInvoiceHash ?? void 0,
      previousInvoiceNumber: previousInvoiceNumber ?? void 0,
      issueDate,
      issueTime,
      sellerName: settings.sellerName,
      sellerVatNumber: settings.vatNumber,
      sellerCrNumber: settings.crNumber ?? void 0,
      sellerAddress: settings.address ?? void 0,
      sellerCity: settings.city ?? void 0,
      sellerPostalCode: settings.postalCode ?? void 0,
      buyerName: input.buyerName,
      buyerVatNumber: input.buyerVatNumber,
      buyerCrNumber: input.buyerCrNumber,
      buyerAddress: input.buyerAddress,
      buyerPhone: input.buyerPhone,
      buyerEmail: input.buyerEmail,
      lineItems: processedItems,
      subtotalHalala,
      vatAmountHalala,
      totalHalala,
      vatRate: 15,
      qrCodeData: qrData,
      invoiceHash,
      status: "issued",
      paymentStatus: "unpaid",
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      notes: input.notes,
      createdAt: nowMs,
      updatedAt: nowMs
    });
    const invoiceId = Number(result.insertId);
    try {
      const jeCountResult = await db.select({ cnt: sql4`COUNT(*)` }).from(journalEntries);
      const jeCounter = (jeCountResult[0]?.cnt ?? 0) + 1;
      const jeNumber = `JE-${year}-${String(jeCounter).padStart(6, "0")}`;
      const [jeResult] = await db.insert(journalEntries).values({
        entryNumber: jeNumber,
        entryDate: issueDate,
        description: `\u0641\u0627\u062A\u0648\u0631\u0629 \u0636\u0631\u064A\u0628\u064A\u0629 \u0631\u0642\u0645 ${invoiceNumber} \u2014 ${input.buyerName}`,
        sourceType: "invoice",
        sourceId: invoiceId,
        totalDebitHalala: totalHalala,
        totalCreditHalala: totalHalala,
        isPosted: true,
        createdAt: nowMs,
        updatedAt: nowMs
      });
      const jeId = Number(jeResult.insertId);
      await db.insert(journalLines).values([
        {
          journalEntryId: jeId,
          accountCode: "1120",
          accountName: "\u0627\u0644\u0630\u0645\u0645 \u0627\u0644\u0645\u062F\u064A\u0646\u0629 \u2014 \u0627\u0644\u0639\u0645\u0644\u0627\u0621",
          debitHalala: totalHalala,
          creditHalala: 0,
          description: invoiceNumber,
          sequence: 1
        },
        {
          journalEntryId: jeId,
          accountCode: "4100",
          accountName: "\u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0645\u0628\u064A\u0639\u0627\u062A \u0627\u0644\u0623\u0628\u0648\u0627\u0628",
          debitHalala: 0,
          creditHalala: subtotalHalala,
          description: invoiceNumber,
          sequence: 2
        },
        {
          journalEntryId: jeId,
          accountCode: "2120",
          accountName: "\u0636\u0631\u064A\u0628\u0629 \u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u0636\u0627\u0641\u0629 \u0627\u0644\u0645\u0633\u062A\u062D\u0642\u0629",
          debitHalala: 0,
          creditHalala: vatAmountHalala,
          description: `\u0636\u0631\u064A\u0628\u0629 ${invoiceNumber}`,
          sequence: 3
        }
      ]);
    } catch {
    }
    return {
      success: true,
      invoiceId: Number(result.insertId),
      invoiceNumber,
      uuid,
      qrCodeData: qrData,
      invoiceHash
    };
  }),
  // ── توليد QR Code كـ Data URL (PNG) ──────────────────────────────────────
  generateQRImage: adminProcedure.input(z7.object({ invoiceId: z7.number() })).query(async ({ input }) => {
    const rows = await db.select({
      qrCodeData: taxInvoices.qrCodeData,
      invoiceNumber: taxInvoices.invoiceNumber
    }).from(taxInvoices).where(eq14(taxInvoices.id, input.invoiceId));
    if (!rows[0]?.qrCodeData) throw new Error("\u0628\u064A\u0627\u0646\u0627\u062A QR \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    const qrDataUrl = await QRCode.toDataURL(rows[0].qrCodeData, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 200,
      color: { dark: "#000000", light: "#ffffff" }
    });
    return { qrDataUrl, invoiceNumber: rows[0].invoiceNumber };
  }),
  // ── تحديث حالة الدفع ─────────────────────────────────────────────────────
  updatePaymentStatus: adminProcedure.input(
    z7.object({
      id: z7.number(),
      paymentStatus: z7.enum(["unpaid", "partial", "paid"])
    })
  ).mutation(async ({ input }) => {
    await db.update(taxInvoices).set({
      paymentStatus: input.paymentStatus,
      status: input.paymentStatus === "paid" ? "paid" : "issued",
      updatedAt: Date.now()
    }).where(eq14(taxInvoices.id, input.id));
    return { success: true };
  }),
  // ── إلغاء فاتورة ─────────────────────────────────────────────────────────
  cancel: adminProcedure.input(z7.object({ id: z7.number() })).mutation(async ({ input }) => {
    await db.update(taxInvoices).set({ status: "cancelled", updatedAt: Date.now() }).where(eq14(taxInvoices.id, input.id));
    return { success: true };
  }),
  // ── إرسال الفاتورة إلى بوابة ZATCA (Phase 2) ─────────────────────────────
  submitToZatca: adminProcedure.input(z7.object({ invoiceId: z7.number() })).mutation(async ({ input }) => {
    const result = await submitToZatcaPortal(input.invoiceId);
    return result;
  }),
  // ── إعادة محاولة الإرسال للفواتير الفاشلة أو المعلّقة ────────────────────
  retryFailed: adminProcedure.input(
    z7.object({
      /** تحديد فواتير بعينها — إذا لم يُحدد يُعالج جميع pending/error */
      invoiceIds: z7.array(z7.number()).optional()
    }).optional()
  ).mutation(async ({ input }) => {
    const { and: drAnd, inArray: inArray7, or: or5 } = await import("drizzle-orm");
    let ids;
    if (input?.invoiceIds?.length) {
      ids = input.invoiceIds;
    } else {
      const rows = await db.select({ id: taxInvoices.id }).from(taxInvoices).where(
        or5(
          eq14(taxInvoices.zatcaStatus, "pending"),
          eq14(taxInvoices.zatcaStatus, "error")
        )
      );
      ids = rows.map((r) => r.id);
    }
    const results = await Promise.allSettled(
      ids.map((id) => submitToZatcaPortal(id))
    );
    const succeeded = results.filter(
      (r) => r.status === "fulfilled" && r.value.success
    ).length;
    const failed = results.length - succeeded;
    return { total: ids.length, succeeded, failed };
  }),
  // ── إنشاء فاتورة تلقائياً من طلب باب ────────────────────────────────────
  // Legacy compatibility only. Official invoicing is outside the first
  // commercial lifecycle, so every lifecycle-managed door order is refused.
  createFromOrder: adminProcedure.input(z7.object({ orderId: z7.number() })).mutation(async ({ input }) => {
    await db.transaction(async (tx) => {
      const [order] = await tx.select({ commercialStatus: doorOrders.commercialStatus }).from(doorOrders).where(eq14(doorOrders.id, input.orderId)).for("update").limit(1);
      if (order?.commercialStatus != null) {
        throw new TRPCError6({
          code: "CONFLICT",
          message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0635\u062F\u0627\u0631 \u0641\u0627\u062A\u0648\u0631\u0629 \u0644\u0637\u0644\u0628 \u062F\u0627\u062E\u0644 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629"
        });
      }
    });
    return createInvoiceFromOrder(input.orderId);
  }),
  // ── حالة إرسال ZATCA لفاتورة ─────────────────────────────────────────────
  getZatcaStatus: adminProcedure.input(z7.object({ invoiceId: z7.number() })).query(async ({ input }) => {
    const [row] = await db.select({
      id: taxInvoices.id,
      invoiceNumber: taxInvoices.invoiceNumber,
      zatcaStatus: taxInvoices.zatcaStatus,
      zatcaSubmittedAt: taxInvoices.zatcaSubmittedAt,
      zatcaResponseCode: taxInvoices.zatcaResponseCode,
      zatcaWarnings: taxInvoices.zatcaWarnings
    }).from(taxInvoices).where(eq14(taxInvoices.id, input.invoiceId));
    if (!row) throw new Error("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    return {
      ...row,
      zatcaWarnings: (() => {
        try {
          return row.zatcaWarnings ? JSON.parse(row.zatcaWarnings) : [];
        } catch {
          return [];
        }
      })()
    };
  })
});

// server/admin.router.ts
import { TRPCError as TRPCError7 } from "@trpc/server";
import { timingSafeEqual } from "crypto";
import { z as z8 } from "zod/v4";
import bcrypt3 from "bcryptjs";
var COOKIE_NAME = "adminSession";
var COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
  maxAge: 8 * 60 * 60 * 1e3,
  // 8 hours in ms
  path: "/"
};
function timingSafeStringEqual(a, b) {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    timingSafeEqual(bufA, Buffer.alloc(bufA.length));
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}
var adminAuthRouter = router({
  // تسجيل دخول المدير
  // Supports ADMIN_PASSWORD_HASH (bcrypt) or ADMIN_INTERNAL_KEY (plaintext fallback)
  login: publicProcedure.input(z8.object({ password: z8.string().min(1) })).mutation(async ({ input, ctx }) => {
    const passwordHash = (process.env.ADMIN_PASSWORD_HASH || "").replace(/\\\$/g, "$");
    const internalKey = process.env.ADMIN_INTERNAL_KEY;
    let valid = false;
    if (passwordHash) {
      valid = await bcrypt3.compare(input.password, passwordHash);
    } else if (internalKey) {
      valid = timingSafeStringEqual(input.password, internalKey);
    } else {
      throw new TRPCError7({
        code: "INTERNAL_SERVER_ERROR",
        message: "\u0644\u0645 \u064A\u062A\u0645 \u0625\u0639\u062F\u0627\u062F \u0643\u0644\u0645\u0629 \u0645\u0631\u0648\u0631 \u0627\u0644\u0645\u062F\u064A\u0631 \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u062E\u0627\u062F\u0645"
      });
    }
    if (!valid) {
      throw new TRPCError7({
        code: "UNAUTHORIZED",
        message: "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"
      });
    }
    const token = await createAdminSession();
    ctx.res?.cookie(COOKIE_NAME, token, COOKIE_OPTIONS);
    return { success: true };
  }),
  // التحقق من صحة الجلسة الحالية
  verify: adminProcedure.query(() => {
    return { valid: true };
  }),
  // تسجيل الخروج
  logout: adminProcedure.mutation(async ({ ctx }) => {
    if (ctx.adminToken) await deleteAdminSession(ctx.adminToken);
    ctx.res?.clearCookie(COOKIE_NAME, { path: "/" });
    return { success: true };
  })
});

// server/staff.router.ts
import { TRPCError as TRPCError8 } from "@trpc/server";
import { z as z9 } from "zod/v4";
var STAFF_COOKIE_NAME = "staffSession";
var STAFF_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
  maxAge: STAFF_SESSION_TTL_MS,
  path: "/"
};
var STAFF_COOKIE_CLEAR_OPTIONS = {
  httpOnly: STAFF_COOKIE_OPTIONS.httpOnly,
  secure: STAFF_COOKIE_OPTIONS.secure,
  sameSite: STAFF_COOKIE_OPTIONS.sameSite,
  path: STAFF_COOKIE_OPTIONS.path
};
function loginFailure() {
  return new TRPCError8({
    code: "UNAUTHORIZED",
    message: "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062F\u062E\u0648\u0644 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"
  });
}
var credentials = z9.object({
  loginName: z9.string().min(1).max(100),
  password: z9.string().min(8).max(200)
});
var staffAuthRouter = router({
  bootstrapFirstAdmin: adminOriginProcedure.input(
    credentials.extend({
      name: z9.string().trim().min(1).max(255)
    })
  ).mutation(async ({ input }) => {
    try {
      return await createFirstStaffAdmin(input);
    } catch (error) {
      if (error instanceof StaffBootstrapClosedError) {
        throw new TRPCError8({
          code: "CONFLICT",
          message: "\u062A\u0645 \u0625\u0646\u0634\u0627\u0621 \u0623\u0648\u0644 \u062D\u0633\u0627\u0628 \u0625\u062F\u0627\u0631\u064A \u0645\u0633\u0628\u0642\u0627\u064B"
        });
      }
      if (error instanceof InvalidLoginNameError) {
        throw new TRPCError8({
          code: "BAD_REQUEST",
          message: "\u0627\u0633\u0645 \u0627\u0644\u062F\u062E\u0648\u0644 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D"
        });
      }
      if (error instanceof StaffBootstrapLockError) {
        throw new TRPCError8({
          code: "INTERNAL_SERVER_ERROR",
          message: "\u062A\u0639\u0630\u0631 \u0625\u0643\u0645\u0627\u0644 \u0625\u0646\u0634\u0627\u0621 \u0627\u0644\u062D\u0633\u0627\u0628 \u0627\u0644\u0623\u0648\u0644"
        });
      }
      throw error;
    }
  }),
  login: originCheckedProcedure.input(credentials).mutation(async ({ input, ctx }) => {
    const account = await authenticateStaffPassword(input.loginName, input.password);
    if (!account) throw loginFailure();
    const session = await createStaffSession(account.userId);
    ctx.res?.cookie(STAFF_COOKIE_NAME, session.rawToken, STAFF_COOKIE_OPTIONS);
    return {
      userId: account.userId,
      name: account.name,
      loginName: account.loginName,
      roles: account.roles,
      expiresAt: session.expiresAt
    };
  }),
  me: staffProcedure.query(({ ctx }) => ({
    userId: ctx.staff.userId,
    sessionId: ctx.staff.sessionId,
    name: ctx.staff.name,
    loginName: ctx.staff.loginName,
    roles: ctx.staff.roles,
    expiresAt: ctx.staff.expiresAt
  })),
  logout: originCheckedProcedure.mutation(async ({ ctx }) => {
    await revokeStaffSession(ctx.staffToken);
    ctx.res?.clearCookie(STAFF_COOKIE_NAME, STAFF_COOKIE_CLEAR_OPTIONS);
    return { success: true };
  })
});

// server/staff-management.router.ts
import { TRPCError as TRPCError9 } from "@trpc/server";
import { and as and13, asc as asc3, eq as eq15, isNull as isNull3 } from "drizzle-orm";
import { z as z10 } from "zod/v4";
import bcrypt4 from "bcryptjs";
var adminProcedure2 = requireStaffRole("admin");
var staffRoleSchema = z10.enum(
  STAFF_ROLES
);
var rolesInputSchema = z10.array(staffRoleSchema).min(1, "\u064A\u062C\u0628 \u062A\u0639\u064A\u064A\u0646 \u062F\u0648\u0631 \u0648\u0627\u062D\u062F \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644").refine((roles) => new Set(roles).size === roles.length, {
  message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0643\u0631\u0627\u0631 \u0627\u0644\u0623\u062F\u0648\u0627\u0631"
});
function insertIdOf5(result) {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = Number(header?.insertId);
  return Number.isInteger(insertId) ? insertId : 0;
}
function canonicalRoles(roles) {
  const allowed = new Set(roles);
  return STAFF_ROLES.filter((role) => allowed.has(role));
}
async function listStaffRolesInTx(tx, userId) {
  const rows = await tx.select().from(schema_exports.staffUserRoles).where(eq15(schema_exports.staffUserRoles.userId, userId));
  const found = /* @__PURE__ */ new Set();
  for (const row of rows) {
    if (isStaffRole(row.role)) found.add(row.role);
  }
  return STAFF_ROLES.filter((role) => found.has(role));
}
async function countOtherActiveAdmins(tx, excludeUserId) {
  const activeUsers = await tx.select({ id: schema_exports.staffUsers.id }).from(schema_exports.staffUsers).where(eq15(schema_exports.staffUsers.isActive, true)).for("update");
  const adminRoles = await tx.select({ userId: schema_exports.staffUserRoles.userId }).from(schema_exports.staffUserRoles).where(eq15(schema_exports.staffUserRoles.role, "admin"));
  const adminIds = new Set(adminRoles.map((row) => row.userId));
  return activeUsers.filter(
    (user) => user.id !== excludeUserId && adminIds.has(user.id)
  ).length;
}
function finalAdminConflict() {
  return new TRPCError9({
    code: "CONFLICT",
    message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0632\u0627\u0644\u0629 \u0622\u062E\u0631 \u0645\u062F\u064A\u0631 \u0646\u0634\u0637"
  });
}
function duplicateLoginConflict() {
  return new TRPCError9({
    code: "CONFLICT",
    message: "\u0627\u0633\u0645 \u0627\u0644\u062F\u062E\u0648\u0644 \u0645\u0633\u062A\u062E\u062F\u0645 \u0645\u0633\u0628\u0642\u0627\u064B"
  });
}
function isDuplicateStaffLoginError(error) {
  let current = error;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const record = current;
    if (record.code === "ER_DUP_ENTRY" || record.errno === 1062) {
      const message = String(record.message ?? "");
      return message.includes("login_name") || message.includes("staff_users.login_name") || message.includes("staff_users");
    }
    current = record.cause;
  }
  return false;
}
var staffManagementRouter = router({
  list: adminProcedure2.query(async () => {
    const users2 = await db.select({
      id: schema_exports.staffUsers.id,
      name: schema_exports.staffUsers.name,
      loginName: schema_exports.staffUsers.loginName,
      isActive: schema_exports.staffUsers.isActive,
      createdAt: schema_exports.staffUsers.createdAt,
      updatedAt: schema_exports.staffUsers.updatedAt
    }).from(schema_exports.staffUsers).orderBy(asc3(schema_exports.staffUsers.loginName));
    const roleRows = await db.select().from(schema_exports.staffUserRoles);
    const rolesByUser = /* @__PURE__ */ new Map();
    for (const row of roleRows) {
      if (!isStaffRole(row.role)) continue;
      const list = rolesByUser.get(row.userId) ?? [];
      list.push(row.role);
      rolesByUser.set(row.userId, list);
    }
    return users2.map((user) => ({
      userId: user.id,
      name: user.name,
      loginName: user.loginName,
      isActive: user.isActive,
      roles: canonicalRoles(rolesByUser.get(user.id) ?? []),
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    }));
  }),
  create: adminProcedure2.input(
    z10.object({
      name: z10.string().trim().min(1).max(255),
      loginName: z10.string().min(1).max(100),
      password: z10.string().min(8).max(200),
      roles: rolesInputSchema
    })
  ).mutation(async ({ input }) => {
    let loginName;
    try {
      loginName = requireLoginName(input.loginName);
    } catch (error) {
      if (error instanceof InvalidLoginNameError) {
        throw new TRPCError9({
          code: "BAD_REQUEST",
          message: "\u0627\u0633\u0645 \u0627\u0644\u062F\u062E\u0648\u0644 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D"
        });
      }
      throw error;
    }
    const passwordHash = await bcrypt4.hash(input.password, BCRYPT_COST);
    const roles = canonicalRoles(input.roles);
    const now = Date.now();
    try {
      return await db.transaction(async (tx) => {
        const [existing] = await tx.select({ id: schema_exports.staffUsers.id }).from(schema_exports.staffUsers).where(eq15(schema_exports.staffUsers.loginName, loginName)).limit(1);
        if (existing) {
          throw duplicateLoginConflict();
        }
        const inserted = await tx.insert(schema_exports.staffUsers).values({
          name: input.name.trim(),
          loginName,
          passwordHash,
          isActive: true,
          createdAt: now,
          updatedAt: now
        });
        const userId = insertIdOf5(inserted);
        if (userId <= 0) throw new Error("staff user id was not created");
        await tx.insert(schema_exports.staffUserRoles).values(
          roles.map((role) => ({ userId, role }))
        );
        return {
          userId,
          name: input.name.trim(),
          loginName,
          isActive: true,
          roles,
          createdAt: now,
          updatedAt: now
        };
      });
    } catch (error) {
      if (error instanceof TRPCError9) throw error;
      if (isDuplicateStaffLoginError(error)) throw duplicateLoginConflict();
      throw error;
    }
  }),
  setRoles: adminProcedure2.input(
    z10.object({
      userId: z10.number().int().positive(),
      roles: rolesInputSchema
    })
  ).mutation(async ({ input, ctx }) => {
    const roles = canonicalRoles(input.roles);
    const now = Date.now();
    if (ctx.staff.userId === input.userId && !roles.includes("admin")) {
      throw new TRPCError9({
        code: "FORBIDDEN",
        message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0632\u0627\u0644\u0629 \u062F\u0648\u0631 \u0627\u0644\u0645\u062F\u064A\u0631 \u0639\u0646 \u062D\u0633\u0627\u0628\u0643"
      });
    }
    return db.transaction(async (tx) => {
      const [target] = await tx.select().from(schema_exports.staffUsers).where(eq15(schema_exports.staffUsers.id, input.userId)).for("update").limit(1);
      if (!target) {
        throw new TRPCError9({
          code: "NOT_FOUND",
          message: "\u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F"
        });
      }
      const currentRoles = await listStaffRolesInTx(tx, target.id);
      const removingAdmin = target.isActive === true && currentRoles.includes("admin") && !roles.includes("admin");
      if (removingAdmin) {
        if (await countOtherActiveAdmins(tx, target.id) < 1) {
          throw finalAdminConflict();
        }
      }
      await tx.delete(schema_exports.staffUserRoles).where(eq15(schema_exports.staffUserRoles.userId, target.id));
      if (roles.length > 0) {
        await tx.insert(schema_exports.staffUserRoles).values(
          roles.map((role) => ({ userId: target.id, role }))
        );
      }
      await tx.update(schema_exports.staffUsers).set({ updatedAt: now }).where(eq15(schema_exports.staffUsers.id, target.id));
      return {
        userId: target.id,
        name: target.name,
        loginName: target.loginName,
        isActive: target.isActive,
        roles,
        createdAt: target.createdAt,
        updatedAt: now
      };
    });
  }),
  setActive: adminProcedure2.input(
    z10.object({
      userId: z10.number().int().positive(),
      isActive: z10.boolean()
    })
  ).mutation(async ({ input, ctx }) => {
    if (ctx.staff.userId === input.userId && input.isActive === false) {
      throw new TRPCError9({
        code: "FORBIDDEN",
        message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u064A\u0642\u0627\u0641 \u062D\u0633\u0627\u0628\u0643"
      });
    }
    const now = Date.now();
    return db.transaction(async (tx) => {
      const [target] = await tx.select().from(schema_exports.staffUsers).where(eq15(schema_exports.staffUsers.id, input.userId)).for("update").limit(1);
      if (!target) {
        throw new TRPCError9({
          code: "NOT_FOUND",
          message: "\u0627\u0644\u0645\u0633\u062A\u062E\u062F\u0645 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F"
        });
      }
      if (input.isActive === false && target.isActive === true) {
        const currentRoles = await listStaffRolesInTx(tx, target.id);
        if (currentRoles.includes("admin")) {
          if (await countOtherActiveAdmins(tx, target.id) < 1) {
            throw finalAdminConflict();
          }
        }
      }
      await tx.update(schema_exports.staffUsers).set({ isActive: input.isActive, updatedAt: now }).where(eq15(schema_exports.staffUsers.id, target.id));
      if (input.isActive === false) {
        await tx.update(schema_exports.staffSessions).set({ revokedAt: now }).where(
          and13(
            eq15(schema_exports.staffSessions.userId, target.id),
            isNull3(schema_exports.staffSessions.revokedAt)
          )
        );
      }
      const roles = await listStaffRolesInTx(tx, target.id);
      return {
        userId: target.id,
        name: target.name,
        loginName: target.loginName,
        isActive: input.isActive,
        roles,
        createdAt: target.createdAt,
        updatedAt: now
      };
    });
  })
});

// server/users.router.ts
import { TRPCError as TRPCError10 } from "@trpc/server";
import { z as z11 } from "zod/v4";
import bcrypt5 from "bcryptjs";
import { nanoid as nanoid3 } from "nanoid";
import { eq as eq16 } from "drizzle-orm";
var SESSION_TTL_MS2 = 30 * 24 * 60 * 60 * 1e3;
var USER_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
  maxAge: SESSION_TTL_MS2,
  path: "/"
};
var usersRouter = router({
  // ── تسجيل مستخدم جديد ───────────────────────────────────────────────────
  register: publicProcedure.input(
    z11.object({
      name: z11.string().min(2, "\u0627\u0644\u0627\u0633\u0645 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u062D\u0631\u0641\u064A\u0646 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644"),
      email: z11.string().email("\u0628\u0631\u064A\u062F \u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u063A\u064A\u0631 \u0635\u062D\u064A\u062D"),
      phone: z11.string().min(10, "\u0631\u0642\u0645 \u0627\u0644\u062C\u0648\u0627\u0644 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D"),
      password: z11.string().min(8, "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 8 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644")
    })
  ).mutation(async ({ input, ctx }) => {
    const existing = await db.query.users.findFirst({
      where: eq16(schema_exports.users.email, input.email)
    });
    if (existing)
      throw new TRPCError10({
        code: "CONFLICT",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u0645\u0633\u062C\u0644 \u0645\u0633\u0628\u0642\u0627\u064B"
      });
    const passwordHash = await bcrypt5.hash(input.password, 10);
    const now = Date.now();
    const [result] = await db.insert(schema_exports.users).values({
      name: input.name,
      email: input.email,
      phone: input.phone,
      passwordHash,
      wishlistIds: [],
      createdAt: now,
      updatedAt: now
    });
    const userId = result.insertId;
    const token = nanoid3(64);
    await db.insert(schema_exports.userSessions).values({
      userId,
      token,
      expiresAt: now + SESSION_TTL_MS2,
      createdAt: now
    });
    ctx.res.cookie("userSession", token, USER_COOKIE_OPTIONS);
    return {
      user: {
        id: userId,
        name: input.name,
        email: input.email,
        phone: input.phone,
        wishlistIds: []
      }
    };
  }),
  // ── تسجيل الدخول ────────────────────────────────────────────────────────
  login: publicProcedure.input(
    z11.object({
      email: z11.string().email(),
      password: z11.string().min(1)
    })
  ).mutation(async ({ input, ctx }) => {
    const user = await db.query.users.findFirst({
      where: eq16(schema_exports.users.email, input.email)
    });
    if (!user)
      throw new TRPCError10({
        code: "UNAUTHORIZED",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"
      });
    const valid = await bcrypt5.compare(input.password, user.passwordHash);
    if (!valid)
      throw new TRPCError10({
        code: "UNAUTHORIZED",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"
      });
    const token = nanoid3(64);
    const now = Date.now();
    await db.insert(schema_exports.userSessions).values({
      userId: user.id,
      token,
      expiresAt: now + SESSION_TTL_MS2,
      createdAt: now
    });
    const { passwordHash: _, ...safeUser } = user;
    ctx.res.cookie("userSession", token, USER_COOKIE_OPTIONS);
    return { user: safeUser };
  }),
  // ── بيانات المستخدم الحالي ──────────────────────────────────────────────
  me: userProcedure.query(async ({ ctx }) => {
    const { passwordHash: _, ...safe } = ctx.user;
    return safe;
  }),
  // ── تسجيل الخروج ────────────────────────────────────────────────────────
  logout: userProcedure.mutation(async ({ ctx }) => {
    const token = ctx.userToken;
    ctx.res.clearCookie("userSession", { path: "/" });
    await db.delete(schema_exports.userSessions).where(eq16(schema_exports.userSessions.token, token));
    return { success: true };
  }),
  // ── تحديث المفضلة ────────────────────────────────────────────────────────
  toggleWishlist: userProcedure.input(z11.object({ productId: z11.number() })).mutation(async ({ ctx, input }) => {
    const user = ctx.user;
    const wishlist = user.wishlistIds ?? [];
    const updated = wishlist.includes(input.productId) ? wishlist.filter((id) => id !== input.productId) : [...wishlist, input.productId];
    await db.update(schema_exports.users).set({ wishlistIds: updated, updatedAt: Date.now() }).where(eq16(schema_exports.users.id, user.id));
    return { wishlistIds: updated };
  })
});

// server/inventory.router.ts
import { TRPCError as TRPCError11 } from "@trpc/server";
import { z as z12 } from "zod/v4";
import { eq as eq17, desc as desc8 } from "drizzle-orm";
var categoryEnum = z12.enum([
  "wpc_board",
  "film",
  "edge",
  "frame",
  "lock",
  "hinge",
  "accessory",
  "packaging",
  "chemical"
]);
var itemMetadataInput = z12.object({
  code: z12.string().min(1).max(100),
  name: z12.string().min(1).max(255),
  nameEn: z12.string().max(255).nullable().optional(),
  category: categoryEnum,
  unit: z12.string().min(1).max(50),
  minQty: z12.number().int().min(0),
  maxQty: z12.number().int().min(0),
  reorderQty: z12.number().int().min(0),
  unitCost: z12.number().min(0),
  supplier: z12.string().max(255).default(""),
  supplierPhone: z12.string().max(50).nullable().optional(),
  location: z12.string().max(255).default(""),
  lastReceived: z12.string().max(10).nullable().optional(),
  lastConsumed: z12.string().max(10).nullable().optional(),
  notes: z12.string().nullable().optional()
});
var itemCreateInput = itemMetadataInput;
var itemUpdateInput = itemMetadataInput;
function databaseErrorParts3(error) {
  const found = [];
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    found.push({
      errno: typeof record.errno === "number" ? record.errno : null,
      code: typeof record.code === "string" ? record.code : "",
      sqlState: typeof record.sqlState === "string" ? record.sqlState : ""
    });
    if ("cause" in record) queue.push(record.cause);
  }
  return found;
}
function inventoryConstraintError(error) {
  if (error instanceof TRPCError11 || error instanceof ReservationError) return null;
  for (const part of databaseErrorParts3(error)) {
    if (part.errno === 1644 || part.errno === 3819 || part.sqlState === "45000" || part.code === "ER_SIGNAL_EXCEPTION" || part.code === "ER_CHECK_CONSTRAINT_VIOLATED") {
      return new TRPCError11({
        code: "CONFLICT",
        message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0646\u0642\u0627\u0635 \u0627\u0644\u0645\u062E\u0632\u0648\u0646 \u0625\u0644\u0649 \u0623\u0642\u0644 \u0645\u0646 \u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u062D\u062C\u0648\u0632\u0629"
      });
    }
    if (part.errno === 1205 || part.errno === 1213 || part.code === "ER_LOCK_WAIT_TIMEOUT" || part.code === "ER_LOCK_DEADLOCK") {
      return new TRPCError11({ code: "CONFLICT", message: "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u062A\u062D\u062F\u064A\u062B \u0627\u0644\u0645\u062E\u0632\u0648\u0646" });
    }
  }
  return null;
}
function rethrowInventoryWrite(error) {
  if (error instanceof ReservationError) {
    throw new TRPCError11({ code: error.code, message: error.message });
  }
  const constraint = inventoryConstraintError(error);
  if (constraint) throw constraint;
  throw error;
}
var INVENTORY_DELETE_BLOCKED = "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u0645\u0627\u062F\u0629 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0633\u062C\u0644\u0627\u062A \u0623\u062E\u0631\u0649";
function inventoryDeleteError(error) {
  if (error instanceof TRPCError11) return error;
  for (const part of databaseErrorParts3(error)) {
    if (part.errno === 1451 || part.errno === 1217 || part.code === "ER_ROW_IS_REFERENCED_2" || part.code === "ER_ROW_IS_REFERENCED") {
      return new TRPCError11({ code: "CONFLICT", message: INVENTORY_DELETE_BLOCKED });
    }
    if (part.errno === 1644 || part.sqlState === "45000" || part.code === "ER_SIGNAL_EXCEPTION") {
      return new TRPCError11({
        code: "CONFLICT",
        message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062D\u0630\u0641 \u0633\u062C\u0644 \u062D\u0631\u0643\u0627\u062A \u0627\u0644\u0645\u062E\u0632\u0648\u0646"
      });
    }
    if (part.errno === 1205 || part.errno === 1213 || part.code === "ER_LOCK_WAIT_TIMEOUT" || part.code === "ER_LOCK_DEADLOCK") {
      return new TRPCError11({ code: "CONFLICT", message: "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u062A\u062D\u062F\u064A\u062B \u0627\u0644\u0645\u062E\u0632\u0648\u0646" });
    }
  }
  return null;
}
async function inventoryItemHasHistory(tx, itemId) {
  const checks = [
    tx.select({ id: schema_exports.inventoryTransactions.id }).from(schema_exports.inventoryTransactions).where(eq17(schema_exports.inventoryTransactions.itemId, itemId)).limit(1),
    tx.select({ id: schema_exports.bomRules.id }).from(schema_exports.bomRules).where(eq17(schema_exports.bomRules.inventoryItemId, itemId)).limit(1),
    tx.select({ id: schema_exports.bomSnapshotLines.id }).from(schema_exports.bomSnapshotLines).where(eq17(schema_exports.bomSnapshotLines.inventoryItemId, itemId)).limit(1),
    tx.select({ id: schema_exports.reservationLines.id }).from(schema_exports.reservationLines).where(eq17(schema_exports.reservationLines.inventoryItemId, itemId)).limit(1),
    tx.select({ id: schema_exports.materialIssueLines.id }).from(schema_exports.materialIssueLines).where(eq17(schema_exports.materialIssueLines.inventoryItemId, itemId)).limit(1),
    tx.select({ id: schema_exports.bomItems.id }).from(schema_exports.bomItems).where(eq17(schema_exports.bomItems.itemId, itemId)).limit(1)
  ];
  for (const check2 of checks) {
    const [row] = await check2;
    if (row) return true;
  }
  return false;
}
async function inventoryUnitChangeBlocked(tx, itemId) {
  if (await inventoryItemHasHistory(tx, itemId)) return true;
  const [legacyCostLine] = await tx.select({ id: schema_exports.bomItems.id }).from(schema_exports.bomItems).where(eq17(schema_exports.bomItems.itemId, itemId)).limit(1);
  return Boolean(legacyCostLine);
}
function calcStatus(qty, minQty) {
  if (qty <= 0) return "out_of_stock";
  if (qty <= minQty * 0.5) return "critical";
  if (qty <= minQty) return "low_stock";
  return "in_stock";
}
var inventoryRouter = router({
  // جلب كل المواد مع حركاتها
  list: adminProcedure.query(async () => {
    const items = await db.query.inventoryItems.findMany({
      orderBy: [desc8(schema_exports.inventoryItems.updatedAt)]
    });
    const txs = await db.query.inventoryTransactions.findMany({
      orderBy: [desc8(schema_exports.inventoryTransactions.createdAt)]
    });
    const txByItem = {};
    for (const tx of txs) {
      txByItem[tx.itemId] ??= [];
      txByItem[tx.itemId].push(tx);
    }
    return items.map((item) => ({
      ...item,
      status: calcStatus(item.currentQty, item.minQty),
      transactions: (txByItem[item.id] ?? []).map((tx) => ({
        id: String(tx.id),
        type: tx.type,
        quantity: tx.quantity,
        balanceBefore: tx.balanceBefore,
        balanceAfter: tx.balanceAfter,
        reference: tx.reference,
        note: tx.note ?? void 0,
        performedBy: tx.performedBy,
        date: tx.date
      }))
    }));
  }),
  // إنشاء مادة جديدة (currentQty = 0 — الرصيد الافتتاحي عبر حركة مخزون)
  create: adminProcedure.input(itemCreateInput).mutation(async ({ input }) => {
    const now = Date.now();
    const [result] = await db.insert(schema_exports.inventoryItems).values({
      ...input,
      currentQty: 0,
      createdAt: now,
      updatedAt: now
    });
    return { id: result.insertId };
  }),
  // تحديث البيانات الوصفية. تغيير الوحدة يُرفض إذا كان سيعيد تفسير رصيد أو سجل.
  update: adminProcedure.input(z12.object({ id: z12.number().int() }).merge(itemUpdateInput)).mutation(async ({ input }) => {
    const { id, ...data } = input;
    await db.transaction(async (tx) => {
      const [item] = await tx.select({
        id: schema_exports.inventoryItems.id,
        unit: schema_exports.inventoryItems.unit,
        currentQty: schema_exports.inventoryItems.currentQty,
        reservedQty: schema_exports.inventoryItems.reservedQty
      }).from(schema_exports.inventoryItems).where(eq17(schema_exports.inventoryItems.id, id)).for("update").limit(1);
      if (!item) {
        throw new TRPCError11({ code: "NOT_FOUND", message: "\u0627\u0644\u0645\u0627\u062F\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" });
      }
      if (data.unit !== item.unit) {
        const quantityInterpreted = item.currentQty !== 0 || item.reservedQty !== 0;
        if (quantityInterpreted || await inventoryUnitChangeBlocked(tx, item.id)) {
          throw new TRPCError11({
            code: "CONFLICT",
            message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u063A\u064A\u064A\u0631 \u0648\u062D\u062F\u0629 \u062D\u0633\u0627\u0628 \u0645\u0627\u062F\u0629 \u0644\u0647\u0627 \u0631\u0635\u064A\u062F \u0623\u0648 \u0633\u062C\u0644\u0627\u062A"
          });
        }
      }
      await tx.update(schema_exports.inventoryItems).set({ ...data, updatedAt: Date.now() }).where(eq17(schema_exports.inventoryItems.id, item.id));
    });
    return { ok: true };
  }),
  // حذف مادة غير مستخدمة. سجل الحركات لا يُحذف أبداً.
  // Lock only inventory_items. Receipt, consumption, stocktake, reservation,
  // and Material Release take that same row lock before they write, so this
  // check cannot race those writers. Child reads stay non-locking; a later FK
  // failure rolls the item delete back.
  delete: adminProcedure.input(z12.object({ id: z12.number().int() })).mutation(async ({ input }) => {
    try {
      await db.transaction(async (tx) => {
        const [item] = await tx.select({
          id: schema_exports.inventoryItems.id,
          currentQty: schema_exports.inventoryItems.currentQty,
          reservedQty: schema_exports.inventoryItems.reservedQty
        }).from(schema_exports.inventoryItems).where(eq17(schema_exports.inventoryItems.id, input.id)).for("update").limit(1);
        if (!item) {
          throw new TRPCError11({ code: "NOT_FOUND", message: "\u0627\u0644\u0645\u0627\u062F\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" });
        }
        if (item.currentQty !== 0 || item.reservedQty !== 0) {
          throw new TRPCError11({ code: "CONFLICT", message: INVENTORY_DELETE_BLOCKED });
        }
        if (await inventoryItemHasHistory(tx, item.id)) {
          throw new TRPCError11({ code: "CONFLICT", message: INVENTORY_DELETE_BLOCKED });
        }
        await tx.delete(schema_exports.inventoryItems).where(eq17(schema_exports.inventoryItems.id, item.id));
      });
    } catch (error) {
      const mapped = inventoryDeleteError(error);
      if (mapped) throw mapped;
      throw error;
    }
    return { ok: true };
  }),
  // تسجيل حركة (استلام / صرف / تعديل / إرجاع / نقل)
  // stock_manager only. staff_user_id is the audit actor; performed_by is the staff name.
  addTransaction: requireStaffRole("stock_manager").input(z12.object({
    itemId: z12.number().int(),
    type: z12.enum(["receive", "consume", "adjust", "return", "transfer"]),
    quantity: z12.number().int(),
    reference: z12.string().max(255).default(""),
    note: z12.string().optional(),
    performedBy: z12.string().max(255).default("\u0627\u0644\u0625\u062F\u0627\u0631\u0629"),
    date: z12.string().max(10)
  })).mutation(async ({ input, ctx }) => {
    const requiresPositiveQuantity = input.type === "receive" || input.type === "return" || input.type === "consume" || input.type === "transfer";
    if (requiresPositiveQuantity && input.quantity <= 0) {
      throw new TRPCError11({
        code: "BAD_REQUEST",
        message: "\u0627\u0644\u0643\u0645\u064A\u0629 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0635\u0641\u0631"
      });
    }
    if (input.type === "adjust" && input.quantity === 0) {
      throw new TRPCError11({
        code: "BAD_REQUEST",
        message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u062A\u0639\u062F\u064A\u0644 \u0628\u0642\u064A\u0645\u0629 \u0635\u0641\u0631"
      });
    }
    try {
      return await db.transaction(async (tx) => {
        const [item] = await tx.select().from(schema_exports.inventoryItems).where(eq17(schema_exports.inventoryItems.id, input.itemId)).for("update").limit(1);
        if (!item) throw new Error("\u0627\u0644\u0645\u0627\u062F\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
        const balanceBefore = item.currentQty;
        let candidateBalance;
        if (input.type === "receive" || input.type === "return") {
          candidateBalance = balanceBefore + input.quantity;
        } else if (input.type === "consume" || input.type === "transfer") {
          candidateBalance = balanceBefore - input.quantity;
        } else {
          candidateBalance = balanceBefore + input.quantity;
        }
        const reservedQty = item.reservedQty ?? 0;
        if (candidateBalance < 0) {
          throw new TRPCError11({
            code: "CONFLICT",
            message: "\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u062A\u0627\u062D\u0629 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0648\u0646 \u063A\u064A\u0631 \u0643\u0627\u0641\u064A\u0629"
          });
        }
        if (candidateBalance < reservedQty) {
          throw new TRPCError11({
            code: "CONFLICT",
            message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0646\u0642\u0627\u0635 \u0627\u0644\u0645\u062E\u0632\u0648\u0646 \u0625\u0644\u0649 \u0623\u0642\u0644 \u0645\u0646 \u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u062D\u062C\u0648\u0632\u0629"
          });
        }
        const now = Date.now();
        await tx.insert(schema_exports.inventoryTransactions).values({
          itemId: input.itemId,
          type: input.type,
          quantity: input.quantity,
          balanceBefore,
          balanceAfter: candidateBalance,
          reference: input.reference,
          note: input.note,
          performedBy: ctx.staff.name,
          staffUserId: ctx.staff.userId,
          date: input.date,
          createdAt: now
        });
        const updateData = {
          currentQty: candidateBalance,
          updatedAt: now
        };
        if (input.type === "receive") updateData.lastReceived = input.date;
        if (input.type === "consume") updateData.lastConsumed = input.date;
        await tx.update(schema_exports.inventoryItems).set(updateData).where(eq17(schema_exports.inventoryItems.id, input.itemId));
        return {
          balanceBefore,
          balanceAfter: candidateBalance,
          status: calcStatus(candidateBalance, item.minQty)
        };
      });
    } catch (error) {
      rethrowInventoryWrite(error);
    }
  }),
  // Retired. Physical issue for a canonical order is materialRelease.release.
  // The procedure remains so existing clients keep a typed error instead of a missing route.
  consumeForWorkOrder: adminProcedure.input(z12.object({
    workOrderRef: z12.string(),
    performedBy: z12.string().default("\u0646\u0638\u0627\u0645 \u0623\u0648\u0627\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644"),
    consumptions: z12.array(z12.object({
      itemId: z12.number().int(),
      quantity: z12.number().int()
    }))
  })).mutation(() => {
    throw new TRPCError11({
      code: "CONFLICT",
      message: "\u062E\u0635\u0645 \u0627\u0644\u0645\u062E\u0632\u0648\u0646 \u0639\u0628\u0631 \u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u0644\u0645 \u064A\u0639\u062F \u0645\u062A\u0627\u062D\u0627\u064B"
    });
  }),
  // اعتماد الجرد: stock_manager فقط، دفعة واحدة داخل معاملة مع قفل الصفوف.
  bulkAdjustForStocktaking: requireStaffRole("stock_manager").input(z12.object({
    sessionRef: z12.string().min(1).max(255),
    date: z12.string().max(10),
    adjustments: z12.array(z12.object({
      itemId: z12.number().int(),
      actualQty: z12.number().int().min(0),
      note: z12.string().optional()
    })).min(1)
  })).mutation(async ({ input, ctx }) => {
    const seen = /* @__PURE__ */ new Set();
    for (const adj of input.adjustments) {
      if (seen.has(adj.itemId)) {
        throw new TRPCError11({
          code: "BAD_REQUEST",
          message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0643\u0631\u0627\u0631 \u0646\u0641\u0633 \u0627\u0644\u0645\u0627\u062F\u0629 \u0641\u064A \u062C\u0644\u0633\u0629 \u0627\u0644\u062C\u0631\u062F"
        });
      }
      seen.add(adj.itemId);
    }
    const sortedIds = [...seen].sort((a, b) => a - b);
    const byId = new Map(input.adjustments.map((adj) => [adj.itemId, adj]));
    try {
      return await withReservationAllocator((connDb) => connDb.transaction(async (tx) => {
        const locked = /* @__PURE__ */ new Map();
        for (const itemId of sortedIds) {
          const [item] = await tx.select().from(schema_exports.inventoryItems).where(eq17(schema_exports.inventoryItems.id, itemId)).for("update").limit(1);
          if (!item) {
            throw new TRPCError11({
              code: "NOT_FOUND",
              message: "\u0645\u0627\u062F\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0648\u0646"
            });
          }
          locked.set(itemId, { currentQty: item.currentQty, reservedQty: item.reservedQty ?? 0 });
        }
        const now = Date.now();
        const plan = await reconcileReservationsAfterStocktake(
          tx,
          ctx.staff.userId,
          new Map(sortedIds.map((id) => [id, byId.get(id).actualQty])),
          now
        );
        let count = 0;
        let unchanged = 0;
        for (const itemId of sortedIds) {
          const item = locked.get(itemId);
          const adj = byId.get(itemId);
          const balanceBefore = item.currentQty;
          const balanceAfter = adj.actualQty;
          const reservedBefore = item.reservedQty;
          const reservedAfter = plan.finalReservedByItem.get(itemId) ?? 0;
          const delta = balanceAfter - balanceBefore;
          if (delta === 0 && reservedBefore === reservedAfter) {
            unchanged += 1;
            continue;
          }
          if (delta !== 0) {
            await tx.insert(schema_exports.inventoryTransactions).values({
              itemId,
              type: "adjust",
              quantity: delta,
              balanceBefore,
              balanceAfter,
              reference: input.sessionRef,
              note: adj.note ?? null,
              performedBy: ctx.staff.name,
              staffUserId: ctx.staff.userId,
              date: input.date,
              createdAt: now
            });
            count += 1;
          } else {
            unchanged += 1;
          }
          await tx.update(schema_exports.inventoryItems).set({ currentQty: balanceAfter, reservedQty: reservedAfter, updatedAt: now }).where(eq17(schema_exports.inventoryItems.id, itemId));
        }
        return { ok: true, count, unchanged };
      }));
    } catch (error) {
      rethrowInventoryWrite(error);
    }
  }),
  // بذر البيانات التجريبية (للإعداد الأول فقط)
  seed: adminProcedure.mutation(async () => {
    const existing = await db.query.inventoryItems.findFirst();
    if (existing) return { skipped: true, message: "\u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0645\u0648\u062C\u0648\u062F\u0629 \u0645\u0633\u0628\u0642\u0627\u064B" };
    const now = Date.now();
    const items = [
      { code: "WPC-45-WHT", name: "\u0644\u0648\u062D WPC 45mm \u0623\u0628\u064A\u0636 \u0645\u0637\u0641\u064A", nameEn: "WPC Board 45mm White Matt", category: "wpc_board", unit: "\u0644\u0648\u062D", currentQty: 320, minQty: 100, maxQty: 600, reorderQty: 200, unitCost: 85, supplier: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0628\u0644\u0627\u0633\u062A\u064A\u0643 \u0627\u0644\u0645\u062A\u062D\u062F\u0629", supplierPhone: "0501234567", location: "\u0645\u0633\u062A\u0648\u062F\u0639 A - \u0631\u0641 1", lastReceived: "2026-05-10", lastConsumed: "2026-05-17" },
      { code: "WPC-55-BEG", name: "\u0644\u0648\u062D WPC 55mm \u0628\u064A\u062C \u0631\u0645\u0644\u064A", nameEn: "WPC Board 55mm Beige Sand", category: "wpc_board", unit: "\u0644\u0648\u062D", currentQty: 78, minQty: 80, maxQty: 400, reorderQty: 150, unitCost: 95, supplier: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0628\u0644\u0627\u0633\u062A\u064A\u0643 \u0627\u0644\u0645\u062A\u062D\u062F\u0629", supplierPhone: "0501234567", location: "\u0645\u0633\u062A\u0648\u062F\u0639 A - \u0631\u0641 2", lastReceived: "2026-04-28", lastConsumed: "2026-05-15" },
      { code: "FILM-WHT-50", name: "\u0641\u064A\u0644\u0645 PVC \u0623\u0628\u064A\u0636 \u0645\u0637\u0641\u064A 50 \u0645\u064A\u0643\u0631\u0648\u0646", nameEn: "PVC Film White Matt 50\xB5m", category: "film", unit: "\u0631\u0648\u0644", currentQty: 45, minQty: 20, maxQty: 100, reorderQty: 40, unitCost: 320, supplier: "\u0645\u0624\u0633\u0633\u0629 \u0627\u0644\u0623\u0641\u0644\u0627\u0645 \u0627\u0644\u0635\u0646\u0627\u0639\u064A\u0629", supplierPhone: "0551234567", location: "\u0645\u0633\u062A\u0648\u062F\u0639 B - \u0631\u0641 1", lastReceived: "2026-05-05", lastConsumed: "2026-05-16" },
      { code: "EDGE-ABS-WHT", name: "\u062D\u0627\u0641\u0629 ABS \u0623\u0628\u064A\u0636 2mm", nameEn: "ABS Edge White 2mm", category: "edge", unit: "\u0645\u062A\u0631", currentQty: 1200, minQty: 500, maxQty: 3e3, reorderQty: 1e3, unitCost: 4.5, supplier: "\u0634\u0631\u0643\u0629 \u0627\u0644\u062D\u0648\u0627\u0641 \u0627\u0644\u0635\u0646\u0627\u0639\u064A\u0629", supplierPhone: "0561234567", location: "\u0645\u0633\u062A\u0648\u062F\u0639 B - \u0631\u0641 3", lastReceived: "2026-05-08", lastConsumed: "2026-05-18" },
      { code: "FRAME-MDF-90", name: "\u0625\u0637\u0627\u0631 MDF 90mm \u0623\u0628\u064A\u0636", nameEn: "MDF Frame 90mm White", category: "frame", unit: "\u0642\u0637\u0639\u0629", currentQty: 12, minQty: 50, maxQty: 300, reorderQty: 100, unitCost: 45, supplier: "\u0645\u0635\u0646\u0639 \u0627\u0644\u0625\u0637\u0627\u0631\u0627\u062A \u0627\u0644\u062E\u0644\u064A\u062C\u064A", supplierPhone: "0571234567", location: "\u0645\u0633\u062A\u0648\u062F\u0639 C - \u0631\u0641 1", lastReceived: "2026-04-20", lastConsumed: "2026-05-14" },
      { code: "LOCK-MOR-STD", name: "\u0642\u0641\u0644 \u0645\u0648\u0631\u062A\u064A\u0632 \u0642\u064A\u0627\u0633\u064A", nameEn: "Mortise Lock Standard", category: "lock", unit: "\u0637\u0642\u0645", currentQty: 0, minQty: 30, maxQty: 200, reorderQty: 80, unitCost: 65, supplier: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0623\u0642\u0641\u0627\u0644 \u0627\u0644\u0639\u0627\u0644\u0645\u064A\u0629", supplierPhone: "0581234567", location: "\u0645\u0633\u062A\u0648\u062F\u0639 D - \u0631\u0641 1", lastReceived: "2026-04-15", lastConsumed: "2026-05-12" },
      { code: "HINGE-3-STD", name: "\u0645\u0641\u0635\u0644\u0627\u062A 3 \u0645\u0641\u0635\u0644\u0627\u062A \u0642\u064A\u0627\u0633\u064A\u0629", nameEn: "3-Hinge Set Standard", category: "hinge", unit: "\u0637\u0642\u0645", currentQty: 156, minQty: 60, maxQty: 400, reorderQty: 120, unitCost: 28, supplier: "\u0645\u0624\u0633\u0633\u0629 \u0627\u0644\u0645\u0641\u0635\u0644\u0627\u062A \u0627\u0644\u0635\u0646\u0627\u0639\u064A\u0629", supplierPhone: "0591234567", location: "\u0645\u0633\u062A\u0648\u062F\u0639 D - \u0631\u0641 2", lastReceived: "2026-05-01", lastConsumed: "2026-05-17" },
      { code: "PACK-FOAM-STD", name: "\u0641\u0648\u0645 \u062A\u063A\u0644\u064A\u0641 \u0642\u064A\u0627\u0633\u064A", nameEn: "Standard Packing Foam", category: "packaging", unit: "\u0642\u0637\u0639\u0629", currentQty: 280, minQty: 100, maxQty: 600, reorderQty: 200, unitCost: 8, supplier: "\u0645\u0635\u0646\u0639 \u0627\u0644\u062A\u063A\u0644\u064A\u0641 \u0627\u0644\u062D\u062F\u064A\u062B", supplierPhone: "0501111222", location: "\u0645\u0633\u062A\u0648\u062F\u0639 E - \u0631\u0641 1", lastReceived: "2026-05-12", lastConsumed: "2026-05-18" },
      { code: "SCREW-M6-BOX", name: "\u0628\u0631\u0627\u063A\u064A M6 - \u0639\u0644\u0628\u0629 100 \u062D\u0628\u0629", nameEn: "Screws M6 Box 100pcs", category: "accessory", unit: "\u0639\u0644\u0628\u0629", currentQty: 38, minQty: 15, maxQty: 100, reorderQty: 40, unitCost: 22, supplier: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0644\u0648\u0627\u0632\u0645 \u0627\u0644\u0635\u0646\u0627\u0639\u064A\u0629", supplierPhone: "0543210987", location: "\u0645\u0633\u062A\u0648\u062F\u0639 D - \u0631\u0641 3", lastReceived: "2026-04-18" },
      { code: "GLUE-PVC-5L", name: "\u063A\u0631\u0627\u0621 PVC 5 \u0644\u062A\u0631", nameEn: "PVC Glue 5L", category: "chemical", unit: "\u0639\u0644\u0628\u0629", currentQty: 24, minQty: 10, maxQty: 80, reorderQty: 30, unitCost: 55, supplier: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0643\u064A\u0645\u0627\u0648\u064A\u0627\u062A \u0627\u0644\u0635\u0646\u0627\u0639\u064A\u0629", supplierPhone: "0567890123", location: "\u0645\u0633\u062A\u0648\u062F\u0639 F", lastReceived: "2026-05-03", lastConsumed: "2026-05-15" }
    ];
    for (const item of items) {
      await db.insert(schema_exports.inventoryItems).values({ ...item, createdAt: now, updatedAt: now });
    }
    return { ok: true, count: items.length };
  })
});

// server/distributors-admin.router.ts
import { z as z13 } from "zod/v4";
import bcrypt6 from "bcryptjs";
import { eq as eq18, desc as desc9 } from "drizzle-orm";
import { TRPCError as TRPCError12 } from "@trpc/server";
var distInput = z13.object({
  name: z13.string().min(1).max(255),
  company: z13.string().min(1).max(255),
  city: z13.string().max(100).default(""),
  region: z13.string().max(100).default(""),
  phone: z13.string().min(1).max(50),
  email: z13.string().email().max(255),
  whatsapp: z13.string().max(50).nullable().optional(),
  website: z13.string().max(255).nullable().optional(),
  commercialReg: z13.string().max(50).nullable().optional(),
  vatNumber: z13.string().max(20).nullable().optional(),
  bankName: z13.string().max(255).nullable().optional(),
  bankIban: z13.string().max(40).nullable().optional(),
  status: z13.enum(["active", "pending", "suspended", "rejected"]).default("pending"),
  tier: z13.enum(["bronze", "silver", "gold", "platinum"]).default("bronze"),
  joinDate: z13.string().max(10),
  contractStart: z13.string().max(10).nullable().optional(),
  contractEnd: z13.string().max(10).nullable().optional(),
  creditLimit: z13.number().int().min(0).default(5e4),
  discountRate: z13.number().int().min(0).max(100).default(5),
  totalOrders: z13.number().int().min(0).default(0),
  totalRevenue: z13.number().min(0).default(0),
  avgRating: z13.number().min(0).max(5).default(0),
  pendingOrders: z13.number().int().min(0).default(0),
  openComplaints: z13.number().int().min(0).default(0),
  notes: z13.string().nullable().optional(),
  adminNotes: z13.string().nullable().optional(),
  password: z13.string().min(8).optional()
  // كلمة مرور اختيارية — تُشفَّر بـ bcrypt قبل الحفظ
});
var distributorsAdminRouter = router({
  list: adminProcedure.query(async () => {
    return db.query.distributors.findMany({
      orderBy: [desc9(schema_exports.distributors.createdAt)]
    });
  }),
  getById: adminProcedure.input(z13.object({ id: z13.number().int() })).query(async ({ input }) => {
    const result = await db.query.distributors.findFirst({
      where: eq18(schema_exports.distributors.id, input.id)
    });
    if (!result) {
      throw new TRPCError12({ code: "NOT_FOUND", message: "\u0627\u0644\u0645\u0648\u0632\u0651\u0639 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
    }
    return result;
  }),
  create: adminProcedure.input(distInput).mutation(async ({ input }) => {
    const existing = await db.query.distributors.findFirst({
      where: eq18(schema_exports.distributors.email, input.email)
    });
    if (existing) {
      throw new TRPCError12({
        code: "CONFLICT",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u0645\u0633\u062C\u0644 \u0645\u0633\u0628\u0642\u0627\u064B"
      });
    }
    const { password, ...rest } = input;
    const passwordHash = password ? await bcrypt6.hash(password, 10) : void 0;
    const now = Date.now();
    const [result] = await db.insert(schema_exports.distributors).values({ ...rest, passwordHash, createdAt: now, updatedAt: now });
    return { id: result.insertId };
  }),
  update: adminProcedure.input(z13.object({ id: z13.number().int() }).merge(distInput)).mutation(async ({ input }) => {
    const { id, ...data } = input;
    const existing = await db.query.distributors.findFirst({
      where: eq18(schema_exports.distributors.email, data.email)
    });
    if (existing && existing.id !== id) {
      throw new TRPCError12({
        code: "CONFLICT",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u0645\u0633\u062C\u0644 \u0645\u0633\u0628\u0642\u0627\u064B \u0644\u0645\u0648\u0632\u0639 \u0622\u062E\u0631"
      });
    }
    const { password, ...rest } = data;
    const passwordHash = password ? await bcrypt6.hash(password, 10) : void 0;
    const updateData = passwordHash ? { ...rest, passwordHash, updatedAt: Date.now() } : { ...rest, updatedAt: Date.now() };
    await db.update(schema_exports.distributors).set(updateData).where(eq18(schema_exports.distributors.id, id));
    return { ok: true };
  }),
  updateStatus: adminProcedure.input(
    z13.object({
      id: z13.number().int(),
      status: z13.enum(["active", "pending", "suspended", "rejected"])
    })
  ).mutation(async ({ input }) => {
    await db.update(schema_exports.distributors).set({ status: input.status, updatedAt: Date.now() }).where(eq18(schema_exports.distributors.id, input.id));
    return { ok: true };
  }),
  updateTier: adminProcedure.input(
    z13.object({
      id: z13.number().int(),
      tier: z13.enum(["bronze", "silver", "gold", "platinum"])
    })
  ).mutation(async ({ input }) => {
    await db.update(schema_exports.distributors).set({ tier: input.tier, updatedAt: Date.now() }).where(eq18(schema_exports.distributors.id, input.id));
    return { ok: true };
  }),
  delete: adminProcedure.input(z13.object({ id: z13.number().int() })).mutation(async ({ input }) => {
    await db.delete(schema_exports.distributors).where(eq18(schema_exports.distributors.id, input.id));
    return { ok: true };
  }),
  // بذر البيانات التجريبية
  seed: adminProcedure.mutation(async () => {
    const existing = await db.query.distributors.findFirst();
    if (existing) return { skipped: true, message: "\u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u0645\u0648\u062C\u0648\u062F\u0629 \u0645\u0633\u0628\u0642\u0627\u064B" };
    const now = Date.now();
    const mockData = [
      {
        name: "\u0623\u062D\u0645\u062F \u0627\u0644\u0632\u0647\u0631\u0627\u0646\u064A",
        company: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0646\u062E\u0628\u0629 \u0644\u0644\u0645\u0642\u0627\u0648\u0644\u0627\u062A",
        city: "\u0627\u0644\u0631\u064A\u0627\u0636",
        region: "\u0627\u0644\u0631\u064A\u0627\u0636",
        phone: "0501234567",
        email: "ahmed@nakhba.sa",
        whatsapp: "0501234567",
        commercialReg: "1010123456",
        vatNumber: "300123456700003",
        bankName: "\u0627\u0644\u0628\u0646\u0643 \u0627\u0644\u0623\u0647\u0644\u064A",
        bankIban: "SA0380000000608010167519",
        status: "active",
        tier: "gold",
        joinDate: "2024-03-15",
        contractStart: "2024-03-15",
        contractEnd: "2026-03-15",
        creditLimit: 2e5,
        discountRate: 15,
        totalOrders: 134,
        totalRevenue: 498e3,
        avgRating: 4.8,
        pendingOrders: 3,
        openComplaints: 0,
        adminNotes: "\u0645\u0648\u0632\u0639 \u0645\u062A\u0645\u064A\u0632\u060C \u064A\u064F\u0646\u0635\u062D \u0628\u062A\u0631\u0642\u064A\u062A\u0647 \u0644\u0628\u0644\u0627\u062A\u064A\u0646\u064A"
      },
      {
        name: "\u0645\u062D\u0645\u062F \u0627\u0644\u0639\u0645\u0631\u064A",
        company: "\u0645\u0624\u0633\u0633\u0629 \u0627\u0644\u0628\u0646\u0627\u0621 \u0627\u0644\u062D\u062F\u064A\u062B",
        city: "\u062C\u062F\u0629",
        region: "\u0645\u0643\u0629 \u0627\u0644\u0645\u0643\u0631\u0645\u0629",
        phone: "0557891234",
        email: "m.omari@bena.sa",
        whatsapp: "0557891234",
        commercialReg: "4030234567",
        vatNumber: "300234567800003",
        bankName: "\u0628\u0646\u0643 \u0627\u0644\u0631\u0627\u062C\u062D\u064A",
        bankIban: "SA4420000001234567891234",
        status: "active",
        tier: "silver",
        joinDate: "2024-06-20",
        contractStart: "2024-06-20",
        contractEnd: "2026-06-20",
        creditLimit: 1e5,
        discountRate: 10,
        totalOrders: 89,
        totalRevenue: 312e3,
        avgRating: 4.5,
        pendingOrders: 1,
        openComplaints: 1
      },
      {
        name: "\u062E\u0627\u0644\u062F \u0627\u0644\u063A\u0627\u0645\u062F\u064A",
        company: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0625\u0639\u0645\u0627\u0631 \u0644\u0644\u062A\u0637\u0648\u064A\u0631",
        city: "\u0627\u0644\u062F\u0645\u0627\u0645",
        region: "\u0627\u0644\u0634\u0631\u0642\u064A\u0629",
        phone: "0509876543",
        email: "k.ghamdi@emar.sa",
        whatsapp: "0509876543",
        commercialReg: "2050345678",
        vatNumber: "300345678900003",
        bankName: "\u0628\u0646\u0643 \u0627\u0644\u0625\u0646\u0645\u0627\u0621",
        bankIban: "SA8055000000000001234567",
        status: "active",
        tier: "silver",
        joinDate: "2024-08-10",
        contractStart: "2024-08-10",
        contractEnd: "2026-08-10",
        creditLimit: 8e4,
        discountRate: 10,
        totalOrders: 67,
        totalRevenue: 241e3,
        avgRating: 4.2,
        pendingOrders: 0,
        openComplaints: 2
      },
      {
        name: "\u0641\u0647\u062F \u0627\u0644\u0642\u062D\u0637\u0627\u0646\u064A",
        company: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0641\u064A\u0635\u0644 \u0627\u0644\u0639\u0642\u0627\u0631\u064A\u0629",
        city: "\u0645\u0643\u0629",
        region: "\u0645\u0643\u0629 \u0627\u0644\u0645\u0643\u0631\u0645\u0629",
        phone: "0551234567",
        email: "fahad@faisal.sa",
        whatsapp: "0551234567",
        commercialReg: "4010456789",
        vatNumber: "300456789000003",
        bankName: "\u0627\u0644\u0628\u0646\u0643 \u0627\u0644\u0623\u0647\u0644\u064A",
        bankIban: "SA0380000000608010167520",
        status: "active",
        tier: "platinum",
        joinDate: "2023-11-05",
        contractStart: "2023-11-05",
        contractEnd: "2025-11-05",
        creditLimit: 5e5,
        discountRate: 20,
        totalOrders: 218,
        totalRevenue: 812e3,
        avgRating: 4.9,
        pendingOrders: 5,
        openComplaints: 0
      },
      {
        name: "\u0633\u0639\u062F \u0627\u0644\u0645\u0627\u0644\u0643\u064A",
        company: "\u0634\u0631\u0643\u0629 \u062A\u0637\u0648\u064A\u0631 \u0627\u0644\u062E\u0644\u064A\u062C",
        city: "\u0623\u0628\u0647\u0627",
        region: "\u0639\u0633\u064A\u0631",
        phone: "0504567890",
        email: "saad@gulf-dev.sa",
        whatsapp: "0504567890",
        commercialReg: "5150567890",
        vatNumber: "300567890100003",
        bankName: "\u0628\u0646\u0643 \u0627\u0644\u0631\u0627\u062C\u062D\u064A",
        bankIban: "SA4420000001234567891235",
        status: "active",
        tier: "bronze",
        joinDate: "2025-01-12",
        contractStart: "2025-01-12",
        contractEnd: "2027-01-12",
        creditLimit: 4e4,
        discountRate: 5,
        totalOrders: 28,
        totalRevenue: 98e3,
        avgRating: 3.9,
        pendingOrders: 0,
        openComplaints: 1
      },
      {
        name: "\u0639\u0628\u062F\u0627\u0644\u0644\u0647 \u0627\u0644\u0634\u0647\u0631\u064A",
        company: "\u0645\u0624\u0633\u0633\u0629 \u0627\u0644\u0648\u0641\u0627\u0621 \u0644\u0644\u0628\u0646\u0627\u0621",
        city: "\u0627\u0644\u0637\u0627\u0626\u0641",
        region: "\u0645\u0643\u0629 \u0627\u0644\u0645\u0643\u0631\u0645\u0629",
        phone: "0558765432",
        email: "a.shahri@wafa.sa",
        status: "pending",
        tier: "bronze",
        joinDate: "2026-04-18",
        totalOrders: 0,
        totalRevenue: 0,
        avgRating: 0,
        pendingOrders: 0,
        openComplaints: 0,
        notes: "\u0645\u0642\u062F\u0645 \u0637\u0644\u0628 \u0627\u0646\u0636\u0645\u0627\u0645 \u062C\u062F\u064A\u062F - \u064A\u062D\u062A\u0627\u062C \u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u0648\u062B\u0627\u0626\u0642"
      },
      {
        name: "\u0646\u0627\u0635\u0631 \u0627\u0644\u062F\u0648\u0633\u0631\u064A",
        company: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0631\u064A\u0627\u062F\u0629 \u0644\u0644\u0645\u0642\u0627\u0648\u0644\u0627\u062A",
        city: "\u0627\u0644\u0631\u064A\u0627\u0636",
        region: "\u0627\u0644\u0631\u064A\u0627\u0636",
        phone: "0501112233",
        email: "nasser@riada.sa",
        status: "pending",
        tier: "bronze",
        joinDate: "2026-04-15",
        totalOrders: 0,
        totalRevenue: 0,
        avgRating: 0,
        pendingOrders: 0,
        openComplaints: 0,
        notes: "\u0637\u0644\u0628 \u0627\u0646\u0636\u0645\u0627\u0645 - \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u0633\u062C\u0644 \u0627\u0644\u062A\u062C\u0627\u0631\u064A"
      },
      {
        name: "\u0637\u0627\u0631\u0642 \u0627\u0644\u062D\u0631\u0628\u064A",
        company: "\u0645\u0624\u0633\u0633\u0629 \u0627\u0644\u062D\u0631\u0628\u064A \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629",
        city: "\u0627\u0644\u0645\u062F\u064A\u0646\u0629",
        region: "\u0627\u0644\u0645\u062F\u064A\u0646\u0629 \u0627\u0644\u0645\u0646\u0648\u0631\u0629",
        phone: "0559988776",
        email: "t.harbi@harbi.sa",
        status: "pending",
        tier: "bronze",
        joinDate: "2026-04-10",
        totalOrders: 0,
        totalRevenue: 0,
        avgRating: 0,
        pendingOrders: 0,
        openComplaints: 0
      },
      {
        name: "\u064A\u0648\u0633\u0641 \u0627\u0644\u0633\u0628\u064A\u0639\u064A",
        company: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0633\u0628\u064A\u0639\u064A \u0644\u0644\u0625\u0646\u0634\u0627\u0621\u0627\u062A",
        city: "\u062C\u062F\u0629",
        region: "\u0645\u0643\u0629 \u0627\u0644\u0645\u0643\u0631\u0645\u0629",
        phone: "0503344556",
        email: "y.subaie@subaie.sa",
        status: "suspended",
        tier: "bronze",
        joinDate: "2025-05-20",
        totalOrders: 12,
        totalRevenue: 41e3,
        avgRating: 2.8,
        pendingOrders: 0,
        openComplaints: 3,
        notes: "\u0645\u0648\u0642\u0648\u0641 \u0628\u0633\u0628\u0628 \u062A\u0623\u062E\u0631 \u0627\u0644\u0633\u062F\u0627\u062F \u0627\u0644\u0645\u062A\u0643\u0631\u0631"
      }
    ];
    for (const d of mockData) {
      await db.insert(schema_exports.distributors).values({ ...d, createdAt: now, updatedAt: now });
    }
    return { ok: true, count: mockData.length };
  }),
  // ── تعيين/تغيير كلمة مرور الموزّع (من لوحة الإدارة) ────────────────────
  setPassword: adminProcedure.input(
    z13.object({
      id: z13.number().int(),
      password: z13.string().min(8, "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u064A\u062C\u0628 \u0623\u0646 \u062A\u0643\u0648\u0646 8 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644")
    })
  ).mutation(async ({ input }) => {
    const existing = await db.query.distributors.findFirst({
      where: eq18(schema_exports.distributors.id, input.id)
    });
    if (!existing)
      throw new TRPCError12({ code: "NOT_FOUND", message: "\u0627\u0644\u0645\u0648\u0632\u0639 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
    const passwordHash = await bcrypt6.hash(input.password, 10);
    await db.update(schema_exports.distributors).set({ passwordHash, updatedAt: Date.now() }).where(eq18(schema_exports.distributors.id, input.id));
    return { ok: true };
  })
});

// server/distributors.router.ts
import { TRPCError as TRPCError13 } from "@trpc/server";
import { z as z14 } from "zod/v4";
import bcrypt7 from "bcryptjs";
import { nanoid as nanoid4 } from "nanoid";
import { eq as eq19, and as and15, ne, desc as desc10, like as like2, or as or2 } from "drizzle-orm";
var DISTRIBUTOR_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
  maxAge: 7 * 24 * 60 * 60 * 1e3,
  // 7 أيام
  path: "/"
};
function toDistributorProfile(d, creditUsed = 0) {
  return {
    id: String(d.id),
    name: d.name,
    company: d.company,
    email: d.email,
    phone: d.phone,
    city: d.city,
    region: d.region ?? "",
    website: d.website ?? "",
    whatsapp: d.whatsapp ?? "",
    commercialReg: d.commercialReg ?? "",
    vatNumber: d.vatNumber ?? "",
    bankName: d.bankName ?? "",
    bankIban: d.bankIban ?? "",
    tier: d.tier,
    discount: d.discountRate ?? 0,
    creditLimit: d.creditLimit ?? 0,
    creditUsed,
    joinDate: d.joinDate,
    // salesRep غير موجود في DB حالياً — يُعاد كسلسلة فارغة
    salesRep: "",
    status: d.status
  };
}
var distributorsRouter = router({
  // ── تسجيل الدخول ────────────────────────────────────────────────────────
  login: publicProcedure.input(
    z14.object({
      email: z14.string().email(),
      password: z14.string().min(1)
    })
  ).mutation(async ({ input, ctx }) => {
    const distributor = await db.query.distributors.findFirst({
      where: eq19(schema_exports.distributors.email, input.email)
    });
    if (!distributor)
      throw new TRPCError13({
        code: "UNAUTHORIZED",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"
      });
    if (distributor.status === "suspended")
      throw new TRPCError13({
        code: "FORBIDDEN",
        message: "\u062A\u0645 \u062A\u0639\u0644\u064A\u0642 \u062D\u0633\u0627\u0628\u0643. \u062A\u0648\u0627\u0635\u0644 \u0645\u0639 \u0627\u0644\u0625\u062F\u0627\u0631\u0629."
      });
    if (distributor.status === "pending")
      throw new TRPCError13({
        code: "FORBIDDEN",
        message: "\u062D\u0633\u0627\u0628\u0643 \u0642\u064A\u062F \u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629. \u0633\u064A\u062A\u0645 \u0625\u0634\u0639\u0627\u0631\u0643 \u0639\u0646\u062F \u0627\u0644\u062A\u0641\u0639\u064A\u0644."
      });
    if (distributor.status === "rejected")
      throw new TRPCError13({
        code: "FORBIDDEN",
        message: "\u062A\u0645 \u0631\u0641\u0636 \u0637\u0644\u0628 \u0627\u0644\u0627\u0646\u0636\u0645\u0627\u0645. \u062A\u0648\u0627\u0635\u0644 \u0645\u0639 \u0627\u0644\u0625\u062F\u0627\u0631\u0629."
      });
    if (!distributor.passwordHash)
      throw new TRPCError13({
        code: "FORBIDDEN",
        message: "\u0644\u0645 \u064A\u064F\u0639\u064A\u064E\u0651\u0646 \u0643\u0644\u0645\u0629 \u0645\u0631\u0648\u0631 \u0644\u0647\u0630\u0627 \u0627\u0644\u062D\u0633\u0627\u0628. \u064A\u0631\u062C\u0649 \u0627\u0644\u062A\u0648\u0627\u0635\u0644 \u0645\u0639 \u0627\u0644\u0625\u062F\u0627\u0631\u0629."
      });
    const valid = await bcrypt7.compare(
      input.password,
      distributor.passwordHash
    );
    if (!valid)
      throw new TRPCError13({
        code: "UNAUTHORIZED",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0623\u0648 \u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"
      });
    const token = nanoid4(64);
    const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1e3;
    await db.insert(schema_exports.distributorSessions).values({
      distributorId: distributor.id,
      token,
      expiresAt,
      createdAt: Date.now()
    });
    ctx.res.cookie("distributorSession", token, DISTRIBUTOR_COOKIE_OPTIONS);
    return { distributor: toDistributorProfile(distributor) };
  }),
  // ── تسجيل الخروج ────────────────────────────────────────────────────────
  logout: distributorProcedure.mutation(async ({ ctx }) => {
    const token = ctx.distributorToken;
    ctx.res.clearCookie("distributorSession", { path: "/" });
    await db.delete(schema_exports.distributorSessions).where(eq19(schema_exports.distributorSessions.token, token));
    return { success: true };
  }),
  // ── الملف الشخصي (Batch 4-a: creditUsed حقيقي) ────────────────────────────
  me: distributorProcedure.query(async ({ ctx }) => {
    const distributor = ctx.distributor;
    const distId = String(distributor.id);
    const unpaidOrders = await db.query.distributorOrders.findMany({
      where: and15(
        eq19(schema_exports.distributorOrders.distributorId, distId),
        ne(schema_exports.distributorOrders.paymentStatus, "paid")
      ),
      columns: { totalAmount: true }
    });
    const creditUsed = unpaidOrders.reduce(
      (s, o) => s + (o.totalAmount ?? 0),
      0
    );
    return toDistributorProfile(distributor, creditUsed);
  }),
  // ── إحصائيات الموزّع (Batch 4-a) ──────────────────────────────────────────
  myStats: distributorProcedure.query(async ({ ctx }) => {
    const distId = String(ctx.distributor.id);
    const allOrders = await db.query.distributorOrders.findMany({
      where: eq19(schema_exports.distributorOrders.distributorId, distId),
      orderBy: [desc10(schema_exports.distributorOrders.createdAt)]
    });
    const totalRevenue = allOrders.reduce(
      (s, o) => s + (o.totalAmount ?? 0),
      0
    );
    const totalOrders = allOrders.length;
    const activeOrders = allOrders.filter(
      (o) => o.status !== "delivered" && o.status !== "cancelled"
    ).length;
    const deliveredOrders = allOrders.filter(
      (o) => o.status === "delivered"
    ).length;
    const now = /* @__PURE__ */ new Date();
    const thisMonthStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      1
    ).getTime();
    const lastMonthStart = new Date(
      now.getFullYear(),
      now.getMonth() - 1,
      1
    ).getTime();
    const thisMonthRevenue = allOrders.filter((o) => o.createdAt >= thisMonthStart).reduce((s, o) => s + (o.totalAmount ?? 0), 0);
    const lastMonthRevenue = allOrders.filter(
      (o) => o.createdAt >= lastMonthStart && o.createdAt < thisMonthStart
    ).reduce((s, o) => s + (o.totalAmount ?? 0), 0);
    const revenueGrowthPct = lastMonthRevenue > 0 ? Math.round(
      (thisMonthRevenue - lastMonthRevenue) / lastMonthRevenue * 100
    ) : 0;
    const ARABIC_MONTHS = [
      "\u064A\u0646\u0627\u064A\u0631",
      "\u0641\u0628\u0631\u0627\u064A\u0631",
      "\u0645\u0627\u0631\u0633",
      "\u0623\u0628\u0631\u064A\u0644",
      "\u0645\u0627\u064A\u0648",
      "\u064A\u0648\u0646\u064A\u0648",
      "\u064A\u0648\u0644\u064A\u0648",
      "\u0623\u063A\u0633\u0637\u0633",
      "\u0633\u0628\u062A\u0645\u0628\u0631",
      "\u0623\u0643\u062A\u0648\u0628\u0631",
      "\u0646\u0648\u0641\u0645\u0628\u0631",
      "\u062F\u064A\u0633\u0645\u0628\u0631"
    ];
    const EN_MONTHS = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec"
    ];
    const monthlyMap = {};
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      monthlyMap[key] = {
        month: ARABIC_MONTHS[d.getMonth()],
        monthEn: EN_MONTHS[d.getMonth()],
        revenue: 0,
        orders: 0
      };
    }
    for (const o of allOrders) {
      const d = new Date(o.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (monthlyMap[key]) {
        monthlyMap[key].revenue += o.totalAmount ?? 0;
        monthlyMap[key].orders += 1;
      }
    }
    const statusCounts = {};
    for (const o of allOrders) {
      statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;
    }
    return {
      totalRevenue,
      totalOrders,
      activeOrders,
      deliveredOrders,
      thisMonthRevenue,
      lastMonthRevenue,
      revenueGrowthPct,
      monthly: Object.values(monthlyMap),
      statusCounts
    };
  }),
  // ── طلبات الموزّع (Batch 4-a) ─────────────────────────────────────────────
  myOrders: distributorProcedure.input(
    z14.object({
      status: z14.enum([
        "draft",
        "pending",
        "confirmed",
        "manufacturing",
        "shipped",
        "delivered",
        "cancelled"
      ]).optional(),
      limit: z14.number().int().min(1).max(200).default(50)
    }).optional()
  ).query(async ({ ctx, input }) => {
    const distId = String(ctx.distributor.id);
    const whereClause = input?.status ? and15(
      eq19(schema_exports.distributorOrders.distributorId, distId),
      eq19(schema_exports.distributorOrders.status, input.status)
    ) : eq19(schema_exports.distributorOrders.distributorId, distId);
    const orders = await db.query.distributorOrders.findMany({
      where: whereClause,
      orderBy: [desc10(schema_exports.distributorOrders.createdAt)],
      limit: input?.limit ?? 50
    });
    const orderIds = orders.map((o) => o.id);
    let linkedDoorOrders = [];
    if (orderIds.length > 0) {
      const conditions = orderIds.map((id) => like2(schema_exports.doorOrders.notes, `DIST_ORDER_ID:${id}%`));
      linkedDoorOrders = await db.query.doorOrders.findMany({
        where: or2(...conditions)
      });
    }
    return orders.map((o) => {
      let itemsList = [];
      try {
        itemsList = typeof o.items === "string" ? JSON.parse(o.items) : o.items;
      } catch {
        itemsList = [];
      }
      const oDoorOrders = linkedDoorOrders.filter((d) => d.notes && d.notes.startsWith(`DIST_ORDER_ID:${o.id}`)).sort((a, b) => a.id - b.id);
      const itemsWithStages = itemsList.map((it, idx) => {
        const matchedDoorOrder = oDoorOrders[idx];
        return {
          ...it,
          workflowStage: matchedDoorOrder?.workflowStage || null
        };
      });
      return {
        ...o,
        items: itemsWithStages
      };
    });
  }),
  // ── تحديث الملف الشخصي للموزع ─────────────────────────────────────────────
  updateProfile: distributorProcedure.input(
    z14.object({
      name: z14.string().min(1).max(255),
      company: z14.string().min(1).max(255),
      phone: z14.string().min(1).max(50),
      city: z14.string().max(100),
      region: z14.string().max(100).optional(),
      website: z14.string().max(255).optional(),
      whatsapp: z14.string().max(50).optional(),
      commercialReg: z14.string().max(50).optional(),
      vatNumber: z14.string().max(20).optional(),
      bankName: z14.string().max(255).optional(),
      bankIban: z14.string().max(40).optional()
    })
  ).mutation(async ({ ctx, input }) => {
    const distId = ctx.distributor.id;
    await db.update(schema_exports.distributors).set({
      ...input,
      updatedAt: Date.now()
    }).where(eq19(schema_exports.distributors.id, distId));
    return { success: true };
  }),
  // ── تحديث كلمة المرور للموزع ─────────────────────────────────────────────
  updatePassword: distributorProcedure.input(
    z14.object({
      currentPassword: z14.string().min(1),
      newPassword: z14.string().min(8)
    })
  ).mutation(async ({ ctx, input }) => {
    const distId = ctx.distributor.id;
    const distributor = await db.query.distributors.findFirst({
      where: eq19(schema_exports.distributors.id, distId)
    });
    if (!distributor || !distributor.passwordHash) {
      throw new TRPCError13({
        code: "NOT_FOUND",
        message: "\u0627\u0644\u0645\u0648\u0632\u0639 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F"
      });
    }
    const valid = await bcrypt7.compare(
      input.currentPassword,
      distributor.passwordHash
    );
    if (!valid) {
      throw new TRPCError13({
        code: "UNAUTHORIZED",
        message: "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631 \u0627\u0644\u062D\u0627\u0644\u064A\u0629 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629"
      });
    }
    const passwordHash = await bcrypt7.hash(input.newPassword, 10);
    await db.update(schema_exports.distributors).set({
      passwordHash,
      updatedAt: Date.now()
    }).where(eq19(schema_exports.distributors.id, distId));
    return { success: true };
  }),
  // ── تسجيل موزع جديد ───────────────────────────────────────────────────────
  register: publicProcedure.input(
    z14.object({
      name: z14.string().min(1).max(255),
      company: z14.string().min(1).max(255),
      email: z14.string().email().max(255),
      password: z14.string().min(8),
      phone: z14.string().min(1).max(50),
      city: z14.string().max(100).default(""),
      region: z14.string().max(100).default(""),
      whatsapp: z14.string().max(50).optional(),
      website: z14.string().max(255).optional(),
      commercialReg: z14.string().max(50).optional(),
      vatNumber: z14.string().max(20).optional(),
      bankName: z14.string().max(255).optional(),
      bankIban: z14.string().max(40).optional()
    })
  ).mutation(async ({ input }) => {
    const existing = await db.query.distributors.findFirst({
      where: eq19(schema_exports.distributors.email, input.email)
    });
    if (existing) {
      throw new TRPCError13({
        code: "CONFLICT",
        message: "\u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u0645\u0633\u062C\u0644 \u0645\u0633\u0628\u0642\u0627\u064B"
      });
    }
    const passwordHash = await bcrypt7.hash(input.password, 10);
    const now = Date.now();
    const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
    const { password, ...rest } = input;
    const [result] = await db.insert(schema_exports.distributors).values({
      ...rest,
      passwordHash,
      status: "pending",
      tier: "bronze",
      joinDate: today,
      createdAt: now,
      updatedAt: now
    });
    return { id: result.insertId, success: true };
  })
});

// server/complaints.router.ts
import { TRPCError as TRPCError14 } from "@trpc/server";
import { z as z15 } from "zod/v4";
import { eq as eq20, desc as desc11, and as and16 } from "drizzle-orm";
var complaintStatusEnum = z15.enum([
  "open",
  "under_review",
  "resolved",
  "rejected",
  "return_pending"
]);
var complaintTypeEnum = z15.enum([
  "size",
  "color",
  "damage",
  "shortage",
  "delay",
  "quality",
  "other"
]);
var complaintsRouter = router({
  // ── List all complaints with their messages ──────────────────────────────
  list: adminProcedure.input(z15.object({ distributorId: z15.number().int().optional() }).optional()).query(async ({ input }) => {
    const rows = await db.query.complaints.findMany({
      where: input?.distributorId !== void 0 ? eq20(schema_exports.complaints.distributorId, input.distributorId) : void 0,
      orderBy: [desc11(schema_exports.complaints.createdAt)]
    });
    const messages = await db.query.complaintMessages.findMany({
      orderBy: [desc11(schema_exports.complaintMessages.createdAt)]
    });
    return rows.map((c) => ({
      ...c,
      messages: messages.filter((m) => m.complaintId === c.id)
    }));
  }),
  // ── Create a new complaint ────────────────────────────────────────────────
  create: adminProcedure.input(
    z15.object({
      distributorId: z15.number().optional(),
      distributorName: z15.string().min(1),
      companyName: z15.string().optional(),
      orderNumber: z15.string().min(1),
      product: z15.string().min(1),
      type: complaintTypeEnum,
      description: z15.string().min(1),
      images: z15.array(z15.string()).default([])
    })
  ).mutation(async ({ input }) => {
    const now = Date.now();
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    const existingCount = (await db.query.complaints.findMany()).length;
    const ticketNumber = `TKT-${year}-${String(existingCount + 1).padStart(4, "0")}`;
    const [result] = await db.insert(schema_exports.complaints).values({
      ticketNumber,
      distributorId: input.distributorId ?? null,
      distributorName: input.distributorName,
      companyName: input.companyName ?? null,
      orderNumber: input.orderNumber,
      product: input.product,
      type: input.type,
      description: input.description,
      images: input.images,
      createdAt: now,
      updatedAt: now
    });
    const id = result.insertId;
    await db.insert(schema_exports.complaintMessages).values({
      complaintId: id,
      from: "distributor",
      text: input.description,
      date: new Date(now).toISOString().split("T")[0],
      createdAt: now
    });
    return { id, ticketNumber, success: true };
  }),
  // ── Update status + optional admin reply ─────────────────────────────────
  updateStatus: adminProcedure.input(
    z15.object({
      id: z15.number(),
      status: complaintStatusEnum,
      reply: z15.string().optional(),
      satisfactionRating: z15.number().int().min(1).max(5).optional()
    })
  ).mutation(async ({ input }) => {
    const now = Date.now();
    const today = new Date(now).toISOString().split("T")[0];
    await db.update(schema_exports.complaints).set({
      status: input.status,
      updatedAt: now,
      ...input.status === "resolved" ? { resolvedAt: now } : {},
      ...input.satisfactionRating !== void 0 ? { satisfactionRating: input.satisfactionRating } : {}
    }).where(eq20(schema_exports.complaints.id, input.id));
    if (input.reply?.trim()) {
      await db.insert(schema_exports.complaintMessages).values({
        complaintId: input.id,
        from: "admin",
        text: input.reply.trim(),
        date: today,
        createdAt: now
      });
    }
    return { success: true };
  }),
  // ── myComplaints (Distributor) ──────────────────────────────────────────
  myComplaints: distributorProcedure.query(async ({ ctx }) => {
    const rows = await db.query.complaints.findMany({
      where: eq20(schema_exports.complaints.distributorId, ctx.distributor.id),
      orderBy: [desc11(schema_exports.complaints.createdAt)]
    });
    const ids = rows.map((c) => c.id);
    const messages = ids.length ? await db.query.complaintMessages.findMany({
      orderBy: [desc11(schema_exports.complaintMessages.createdAt)]
    }) : [];
    return rows.map((c) => ({
      ...c,
      messages: messages.filter((m) => m.complaintId === c.id)
    }));
  }),
  // ── submitComplaint (Distributor) ───────────────────────────────────────
  submitComplaint: distributorProcedure.input(
    z15.object({
      orderNumber: z15.string().min(1),
      product: z15.string().min(1),
      type: complaintTypeEnum,
      description: z15.string().min(1),
      images: z15.array(z15.string()).default([])
    })
  ).mutation(async ({ ctx, input }) => {
    const now = Date.now();
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    const existingCount = (await db.query.complaints.findMany()).length;
    const ticketNumber = `TKT-${year}-${String(existingCount + 1).padStart(4, "0")}`;
    const [result] = await db.insert(schema_exports.complaints).values({
      ticketNumber,
      distributorId: ctx.distributor.id,
      distributorName: ctx.distributor.name,
      companyName: ctx.distributor.company ?? null,
      orderNumber: input.orderNumber,
      product: input.product,
      type: input.type,
      description: input.description,
      images: input.images,
      createdAt: now,
      updatedAt: now
    });
    const id = result.insertId;
    await db.insert(schema_exports.complaintMessages).values({
      complaintId: id,
      from: "distributor",
      text: input.description,
      date: new Date(now).toISOString().split("T")[0],
      createdAt: now
    });
    return { id, ticketNumber, success: true };
  }),
  // ── addReply (Distributor) ──────────────────────────────────────────────
  addReply: distributorProcedure.input(z15.object({ complaintId: z15.number(), text: z15.string().min(1) })).mutation(async ({ ctx, input }) => {
    const complaint = await db.query.complaints.findFirst({
      where: and16(
        eq20(schema_exports.complaints.id, input.complaintId),
        eq20(schema_exports.complaints.distributorId, ctx.distributor.id)
      )
    });
    if (!complaint) {
      throw new TRPCError14({ code: "NOT_FOUND", message: "\u0627\u0644\u0634\u0643\u0648\u0649 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629" });
    }
    const now = Date.now();
    await db.insert(schema_exports.complaintMessages).values({
      complaintId: input.complaintId,
      from: "distributor",
      text: input.text.trim(),
      date: new Date(now).toISOString().split("T")[0],
      createdAt: now
    });
    await db.update(schema_exports.complaints).set({ updatedAt: now }).where(eq20(schema_exports.complaints.id, input.complaintId));
    return { success: true };
  }),
  // ── Seed sample complaints for testing ───────────────────────────────────
  seed: adminProcedure.mutation(async () => {
    const existing = await db.query.complaints.findMany();
    if (existing.length > 0) return { skipped: true, count: existing.length };
    const now = Date.now();
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    const samples = [
      {
        ticketNumber: `TKT-${year}-0001`,
        distributorName: "\u0623\u062D\u0645\u062F \u0627\u0644\u0632\u0647\u0631\u0627\u0646\u064A",
        companyName: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0646\u062E\u0628\u0629",
        orderNumber: "SND-0001",
        product: "\u0628\u0627\u0628 \u062E\u0634\u0628\u064A \u0643\u0644\u0627\u0633\u064A\u0643\u064A 90\xD7210",
        type: "damage",
        status: "open",
        description: "\u0648\u0635\u0644\u062A \u0627\u0644\u0634\u062D\u0646\u0629 \u0648\u0628\u0647\u0627 \u0643\u0633\u0631 \u0648\u0627\u0636\u062D \u0641\u064A \u0625\u0637\u0627\u0631 \u0627\u0644\u0628\u0627\u0628 \u0627\u0644\u0623\u0648\u0644 \u0645\u0646 \u0627\u0644\u0623\u0633\u0641\u0644.",
        images: [],
        createdAt: now - 6 * 864e5,
        updatedAt: now - 6 * 864e5
      },
      {
        ticketNumber: `TKT-${year}-0002`,
        distributorName: "\u0645\u062D\u0645\u062F \u0627\u0644\u0639\u0645\u0631\u064A",
        companyName: "\u0645\u0624\u0633\u0633\u0629 \u0627\u0644\u0628\u0646\u0627\u0621 \u0627\u0644\u062D\u062F\u064A\u062B",
        orderNumber: "SND-0002",
        product: "\u0628\u0627\u0628 \u062E\u0627\u0631\u062C\u064A \u0641\u0627\u062E\u0631 100\xD7220",
        type: "color",
        status: "under_review",
        description: "\u0627\u0644\u0644\u0648\u0646 \u0627\u0644\u0645\u0633\u062A\u0644\u0645 \u0645\u062E\u062A\u0644\u0641 \u062A\u0645\u0627\u0645\u0627\u064B \u0639\u0646 \u0627\u0644\u0639\u064A\u0646\u0629 \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u0629. \u0637\u0644\u0628\u0646\u0627 \u0627\u0644\u062C\u0648\u0632\u064A \u0627\u0644\u062F\u0627\u0643\u0646 \u0648\u0648\u0635\u0644 \u0627\u0644\u0639\u0633\u0644\u064A \u0627\u0644\u0641\u0627\u062A\u062D.",
        images: [],
        createdAt: now - 8 * 864e5,
        updatedAt: now - 7 * 864e5
      },
      {
        ticketNumber: `TKT-${year}-0003`,
        distributorName: "\u0641\u0647\u062F \u0627\u0644\u0642\u062D\u0637\u0627\u0646\u064A",
        companyName: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0641\u064A\u0635\u0644",
        orderNumber: "SND-0003",
        product: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0639\u0635\u0631\u064A 80\xD7200",
        type: "shortage",
        status: "resolved",
        description: "\u0627\u0644\u0637\u0644\u0628 \u0643\u0627\u0646 6 \u0623\u0628\u0648\u0627\u0628\u060C \u0648\u0635\u0644 5 \u0623\u0628\u0648\u0627\u0628 \u0641\u0642\u0637.",
        images: [],
        satisfactionRating: 5,
        resolvedAt: now - 3 * 864e5,
        createdAt: now - 14 * 864e5,
        updatedAt: now - 3 * 864e5
      }
    ];
    const msgs = [
      {
        ticketIdx: 0,
        from: "distributor",
        text: samples[0].description,
        daysAgo: 6
      },
      {
        ticketIdx: 1,
        from: "distributor",
        text: samples[1].description,
        daysAgo: 8
      },
      {
        ticketIdx: 1,
        from: "admin",
        text: "\u062A\u0645 \u0627\u0633\u062A\u0644\u0627\u0645 \u0634\u0643\u0648\u0627\u0643\u0645 \u0648\u062C\u0627\u0631\u064D \u0645\u0631\u0627\u062C\u0639\u0629 \u0623\u0645\u0631 \u0627\u0644\u0625\u0646\u062A\u0627\u062C \u0644\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u0645\u0648\u0627\u0635\u0641\u0627\u062A.",
        daysAgo: 7
      },
      {
        ticketIdx: 2,
        from: "distributor",
        text: samples[2].description,
        daysAgo: 14
      },
      {
        ticketIdx: 2,
        from: "admin",
        text: "\u062A\u0645 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u0645\u0634\u0643\u0644\u0629 \u0648\u0633\u064A\u062A\u0645 \u0625\u0631\u0633\u0627\u0644 \u0627\u0644\u0628\u0627\u0628 \u0627\u0644\u0645\u0641\u0642\u0648\u062F \u062E\u0644\u0627\u0644 3 \u0623\u064A\u0627\u0645.",
        daysAgo: 13
      },
      {
        ticketIdx: 2,
        from: "distributor",
        text: "\u062A\u0645 \u0627\u0633\u062A\u0644\u0627\u0645 \u0627\u0644\u0628\u0627\u0628 \u0627\u0644\u0645\u0641\u0642\u0648\u062F. \u0634\u0643\u0631\u0627\u064B \u0639\u0644\u0649 \u0633\u0631\u0639\u0629 \u0627\u0644\u0627\u0633\u062A\u062C\u0627\u0628\u0629.",
        daysAgo: 3
      }
    ];
    const ids = [];
    for (const s of samples) {
      const [r] = await db.insert(schema_exports.complaints).values(s);
      ids.push(r.insertId);
    }
    for (const m of msgs) {
      const ts = now - m.daysAgo * 864e5;
      await db.insert(schema_exports.complaintMessages).values({
        complaintId: ids[m.ticketIdx],
        from: m.from,
        text: m.text,
        date: new Date(ts).toISOString().split("T")[0],
        createdAt: ts
      });
    }
    return { success: true, count: samples.length };
  })
});

// server/qc.router.ts
import { z as z16 } from "zod/v4";
import { eq as eq22, desc as desc13, ne as ne2, or as or3, and as and18 } from "drizzle-orm";
import { TRPCError as TRPCError15 } from "@trpc/server";

// server/rework.ts
import { eq as eq21, and as and17 } from "drizzle-orm";
var ReworkDomainError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "ReworkDomainError";
  }
};
var REWORK_TEAMS = [
  "laminating",
  "cutting",
  "auto_line",
  "frame_architrave",
  "packing"
];
function mayPerformReworkAction(staffRoles, targetTeam) {
  if (staffRoles.includes("admin") || staffRoles.includes("production_manager")) {
    return true;
  }
  return staffRoles.includes(targetTeam);
}
function generateReworkTicketNumber(woNumberOrPrefix, seq) {
  const cleanWo = String(woNumberOrPrefix || "WO").replace(/^WO-?/i, "");
  return `RWK-${cleanWo}-${String(seq).padStart(2, "0")}`;
}
async function createReworkTicket(dbOrTx, input, ticketSeq = 1) {
  if (!REWORK_TEAMS.includes(input.responsibleTeam)) {
    throw new ReworkDomainError(
      "BAD_REQUEST",
      `\u0641\u0631\u064A\u0642 \u0627\u0644\u0639\u0645\u0644 \u0627\u0644\u0645\u0633\u0646\u062F \u0625\u0644\u064A\u0647 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D: ${input.responsibleTeam}`
    );
  }
  if (!input.defectType?.trim()) {
    throw new ReworkDomainError("BAD_REQUEST", "\u0646\u0648\u0639 \u0627\u0644\u0639\u064A\u0628 \u0645\u0637\u0644\u0648\u0628 \u0644\u0625\u0646\u0634\u0627\u0621 \u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u0644");
  }
  if (!input.defectDescription?.trim()) {
    throw new ReworkDomainError("BAD_REQUEST", "\u0648\u0635\u0641 \u0627\u0644\u0639\u064A\u0628 \u0645\u0637\u0644\u0648\u0628 \u0644\u0625\u0646\u0634\u0627\u0621 \u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u0644");
  }
  if (input.orderDoorId != null) {
    let doorRow;
    if (typeof dbOrTx.select === "function") {
      const rows = await dbOrTx.select().from(schema_exports.orderDoors).where(eq21(schema_exports.orderDoors.id, input.orderDoorId)).limit(1);
      doorRow = rows[0];
    } else if (dbOrTx.query?.orderDoors) {
      const rows = await dbOrTx.query.orderDoors.findMany({
        where: eq21(schema_exports.orderDoors.id, input.orderDoorId),
        limit: 1
      });
      doorRow = rows[0];
    }
    if (!doorRow) {
      throw new ReworkDomainError(
        "BAD_REQUEST",
        `\u0627\u0644\u0628\u0627\u0628 \u0627\u0644\u0645\u062D\u062F\u062F \u0628\u0631\u0642\u0645 ${input.orderDoorId} \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F`
      );
    }
    if (doorRow.orderId !== input.orderId) {
      throw new ReworkDomainError(
        "BAD_REQUEST",
        `\u0627\u0644\u0628\u0627\u0628 \u0627\u0644\u0645\u062D\u062F\u062F \u0628\u0631\u0642\u0645 ${input.orderDoorId} \u0644\u0627 \u064A\u0646\u062A\u0645\u064A \u0644\u0644\u0637\u0644\u0628 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u0631\u0642\u0645 ${input.orderId}`
      );
    }
  }
  const now = Date.now();
  const ticketNumber = generateReworkTicketNumber(
    `ORD${input.orderId}-WO${input.workOrderId}`,
    ticketSeq
  );
  const insertTarget = dbOrTx.insert ? dbOrTx : db;
  const [res] = await insertTarget.insert(schema_exports.reworkTickets).values({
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
    updatedAt: now
  });
  const insertedId = res?.insertId;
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
    status: "assigned",
    assignedByStaffUserId: input.assignedByStaffUserId,
    assignedAt: now
  };
}
async function startTicketRepair(dbOrTx, input) {
  let ticket;
  if (typeof dbOrTx.select === "function") {
    const rows = await dbOrTx.select().from(schema_exports.reworkTickets).where(eq21(schema_exports.reworkTickets.id, input.ticketId)).for?.("update")?.limit(1) ?? await dbOrTx.select().from(schema_exports.reworkTickets).where(eq21(schema_exports.reworkTickets.id, input.ticketId)).limit(1);
    ticket = rows[0];
  } else if (dbOrTx.query?.reworkTickets) {
    const rows = await dbOrTx.query.reworkTickets.findMany({
      where: eq21(schema_exports.reworkTickets.id, input.ticketId),
      limit: 1
    });
    ticket = rows[0];
  }
  if (!ticket) {
    throw new ReworkDomainError("NOT_FOUND", "\u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  }
  if (!mayPerformReworkAction(input.staffUser.roles, ticket.responsibleTeam)) {
    throw new ReworkDomainError(
      "FORBIDDEN",
      `\u0644\u064A\u0633\u062A \u0644\u062F\u064A\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0628\u062F\u0621 \u0645\u0647\u0627\u0645 \u0641\u0631\u064A\u0642 ${ticket.responsibleTeam}`
    );
  }
  if (ticket.status !== "assigned") {
    throw new ReworkDomainError(
      "CONFLICT",
      `\u0644\u0627 \u064A\u0645\u0643\u0646 \u0628\u062F\u0621 \u0627\u0644\u0625\u0635\u0644\u0627\u062D \u0644\u0644\u062A\u0630\u0643\u0631\u0629 ${ticket.ticketNumber} \u0644\u0623\u0646 \u062D\u0627\u0644\u062A\u0647\u0627 \u0627\u0644\u062D\u0627\u0644\u064A\u0629 \u0647\u064A (${ticket.status}) \u0648\u0644\u064A\u0633\u062A assigned`
    );
  }
  const now = Date.now();
  const updateTarget = dbOrTx.update ? dbOrTx : db;
  await updateTarget.update(schema_exports.reworkTickets).set({
    status: "in_progress",
    startedAt: now,
    updatedAt: now
  }).where(eq21(schema_exports.reworkTickets.id, input.ticketId));
  return {
    ...ticket,
    status: "in_progress",
    startedAt: now,
    updatedAt: now
  };
}
async function completeTicketRepair(dbOrTx, input) {
  if (!input.resolutionNotes?.trim()) {
    throw new ReworkDomainError(
      "BAD_REQUEST",
      "\u0645\u0644\u0627\u062D\u0638\u0627\u062A \u0627\u0644\u0625\u0635\u0644\u0627\u062D \u0648\u062A\u0641\u0627\u0635\u064A\u0644 \u0627\u0644\u0639\u0645\u0644 \u0627\u0644\u0645\u0646\u062C\u0632 \u0645\u0637\u0644\u0648\u0628\u0629 \u0639\u0646\u062F \u0625\u062A\u0645\u0627\u0645 \u0627\u0644\u062A\u0630\u0643\u0631\u0629"
    );
  }
  let ticket;
  if (typeof dbOrTx.select === "function") {
    const rows = await dbOrTx.select().from(schema_exports.reworkTickets).where(eq21(schema_exports.reworkTickets.id, input.ticketId)).for?.("update")?.limit(1) ?? await dbOrTx.select().from(schema_exports.reworkTickets).where(eq21(schema_exports.reworkTickets.id, input.ticketId)).limit(1);
    ticket = rows[0];
  } else if (dbOrTx.query?.reworkTickets) {
    const rows = await dbOrTx.query.reworkTickets.findMany({
      where: eq21(schema_exports.reworkTickets.id, input.ticketId),
      limit: 1
    });
    ticket = rows[0];
  }
  if (!ticket) {
    throw new ReworkDomainError("NOT_FOUND", "\u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  }
  if (!mayPerformReworkAction(input.staffUser.roles, ticket.responsibleTeam)) {
    throw new ReworkDomainError(
      "FORBIDDEN",
      `\u0644\u064A\u0633\u062A \u0644\u062F\u064A\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0625\u062A\u0645\u0627\u0645 \u0645\u0647\u0627\u0645 \u0641\u0631\u064A\u0642 ${ticket.responsibleTeam}`
    );
  }
  if (ticket.status !== "in_progress") {
    throw new ReworkDomainError(
      "CONFLICT",
      `\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u062A\u0645\u0627\u0645 \u0627\u0644\u0625\u0635\u0644\u0627\u062D \u0644\u0644\u062A\u0630\u0643\u0631\u0629 ${ticket.ticketNumber} \u0644\u0623\u0646 \u062D\u0627\u0644\u062A\u0647\u0627 \u0627\u0644\u062D\u0627\u0644\u064A\u0629 \u0647\u064A (${ticket.status}) \u0648\u0644\u064A\u0633\u062A in_progress`
    );
  }
  const now = Date.now();
  const updateTarget = dbOrTx.update ? dbOrTx : db;
  await updateTarget.update(schema_exports.reworkTickets).set({
    status: "completed",
    completedAt: now,
    resolutionNotes: input.resolutionNotes.trim(),
    updatedAt: now
  }).where(eq21(schema_exports.reworkTickets.id, input.ticketId));
  return {
    ...ticket,
    status: "completed",
    completedAt: now,
    resolutionNotes: input.resolutionNotes.trim(),
    updatedAt: now
  };
}
async function cancelTicketRepair(dbOrTx, input) {
  if (!input.staffUser.roles.includes("production_manager")) {
    throw new ReworkDomainError(
      "FORBIDDEN",
      "\u0625\u0644\u063A\u0627\u0621 \u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u0644 \u0645\u062A\u0627\u062D \u0641\u0642\u0637 \u0644\u0645\u062F\u064A\u0631 \u0627\u0644\u0625\u0646\u062A\u0627\u062C \u0648\u0641\u0642 \u0627\u0644\u0635\u0644\u0627\u062D\u064A\u0627\u062A \u0627\u0644\u0641\u0646\u064A\u0629 \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u0629 \u0641\u064A \u0648\u062B\u0627\u0626\u0642 \u0627\u0644\u0645\u0635\u0646\u0639"
    );
  }
  if (!input.reason?.trim() || input.reason.trim().length < 5) {
    throw new ReworkDomainError(
      "BAD_REQUEST",
      "\u0633\u0628\u0628 \u0625\u0644\u063A\u0627\u0621 \u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u0644 \u0645\u0637\u0644\u0648\u0628 \u0648\u064A\u062C\u0628 \u0623\u0644\u0627 \u064A\u0642\u0644 \u0639\u0646 5 \u0623\u062D\u0631\u0641 \u0644\u062A\u0648\u0636\u064A\u062D \u0627\u0644\u0645\u0628\u0631\u0631 \u0627\u0644\u0641\u0646\u064A"
    );
  }
  let ticket;
  if (typeof dbOrTx.select === "function") {
    const rows = await dbOrTx.select().from(schema_exports.reworkTickets).where(eq21(schema_exports.reworkTickets.id, input.ticketId)).limit(1);
    ticket = rows[0];
  } else if (dbOrTx.query?.reworkTickets) {
    const rows = await dbOrTx.query.reworkTickets.findMany({
      where: eq21(schema_exports.reworkTickets.id, input.ticketId),
      limit: 1
    });
    ticket = rows[0];
  }
  if (!ticket) {
    throw new ReworkDomainError("NOT_FOUND", "\u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
  }
  if (ticket.status === "verified") {
    throw new ReworkDomainError(
      "CONFLICT",
      "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0644\u063A\u0627\u0621 \u062A\u0630\u0643\u0631\u0629 \u0645\u0639\u062A\u0645\u062F\u0629 \u062A\u0645 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646\u0647\u0627 \u0628\u0641\u062D\u0635 \u062C\u0648\u062F\u0629 \u0646\u0627\u062C\u062D"
    );
  }
  if (ticket.status === "cancelled") {
    throw new ReworkDomainError("CONFLICT", "\u0627\u0644\u062A\u0630\u0643\u0631\u0629 \u0645\u0644\u063A\u0627\u0629 \u0628\u0627\u0644\u0641\u0639\u0644");
  }
  const now = Date.now();
  const cancellationAudit = `[\u0645\u0644\u063A\u0627\u0629 \u0628\u0648\u0627\u0633\u0637\u0629 \u0645\u062F\u064A\u0631 \u0627\u0644\u0625\u0646\u062A\u0627\u062C (\u0645\u0633\u062A\u062E\u062F\u0645 \u0631\u0642\u0645 ${input.staffUser.id}) \u0628\u062A\u0627\u0631\u064A\u062E ${new Date(now).toISOString()}]: ${input.reason.trim()}`;
  const updatedNotes = [ticket.resolutionNotes, cancellationAudit].filter(Boolean).join("\n");
  const updateTarget = dbOrTx.update ? dbOrTx : db;
  await updateTarget.update(schema_exports.reworkTickets).set({
    status: "cancelled",
    resolutionNotes: updatedNotes,
    updatedAt: now
  }).where(eq21(schema_exports.reworkTickets.id, input.ticketId));
  return {
    ...ticket,
    status: "cancelled",
    resolutionNotes: updatedNotes,
    updatedAt: now
  };
}
async function verifyCompletedTicketsForWorkOrder(dbOrTx, input) {
  const now = Date.now();
  let completedTickets = [];
  if (typeof dbOrTx.select === "function") {
    completedTickets = await dbOrTx.select().from(schema_exports.reworkTickets).where(
      and17(
        eq21(schema_exports.reworkTickets.workOrderId, input.workOrderId),
        eq21(schema_exports.reworkTickets.status, "completed")
      )
    );
  } else if (dbOrTx.query?.reworkTickets) {
    completedTickets = await dbOrTx.query.reworkTickets.findMany({
      where: and17(
        eq21(schema_exports.reworkTickets.workOrderId, input.workOrderId),
        eq21(schema_exports.reworkTickets.status, "completed")
      )
    });
  }
  if (completedTickets.length === 0) {
    return { verifiedCount: 0, ticketIds: [] };
  }
  const updateTarget = dbOrTx.update ? dbOrTx : db;
  const ticketIds = completedTickets.map((t2) => t2.id);
  for (const tid of ticketIds) {
    await updateTarget.update(schema_exports.reworkTickets).set({
      status: "verified",
      verifiedAt: now,
      verifiedByStaffUserId: input.verifiedByStaffUserId,
      verificationQcInspectionId: input.verificationQcInspectionId,
      updatedAt: now
    }).where(eq21(schema_exports.reworkTickets.id, tid));
  }
  return { verifiedCount: ticketIds.length, ticketIds };
}
async function getWorkOrderReworkSummary(dbOrTx, workOrderId) {
  let tickets = [];
  if (typeof dbOrTx.select === "function") {
    tickets = await dbOrTx.select().from(schema_exports.reworkTickets).where(eq21(schema_exports.reworkTickets.workOrderId, workOrderId));
  } else if (dbOrTx.query?.reworkTickets) {
    tickets = await dbOrTx.query.reworkTickets.findMany({
      where: eq21(schema_exports.reworkTickets.workOrderId, workOrderId)
    });
  }
  const assigned = tickets.filter((t2) => t2.status === "assigned").length;
  const inProgress = tickets.filter((t2) => t2.status === "in_progress").length;
  const completed = tickets.filter((t2) => t2.status === "completed").length;
  const verified = tickets.filter((t2) => t2.status === "verified").length;
  const cancelled = tickets.filter((t2) => t2.status === "cancelled").length;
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
    tickets
  };
}

// server/qc.router.ts
var qcRouter = router({
  // ── طابور فحص الجودة النهائي (أوامر التشغيل المؤهلة للفحص) ───────────
  deskQueue: requireAnyStaffRole(["admin", "production_manager", "packing"]).input(
    z16.object({
      status: z16.enum(["all", "pending", "failed", "passed", "not_ready"]).optional().default("all"),
      search: z16.string().optional()
    }).optional()
  ).query(async ({ input }) => {
    const statusFilter = input?.status ?? "all";
    const searchQuery = input?.search?.trim().toLowerCase() ?? "";
    const workOrders2 = await db.query.workOrders.findMany({
      where: ne2(schema_exports.workOrders.status, "cancelled"),
      orderBy: [desc13(schema_exports.workOrders.createdAt)]
    });
    const allInspections = await db.query.qcInspections.findMany({
      where: eq22(schema_exports.qcInspections.qcType, "final"),
      orderBy: [desc13(schema_exports.qcInspections.createdAt), desc13(schema_exports.qcInspections.id)]
    });
    const queue = [];
    for (const wo of workOrders2) {
      if (searchQuery) {
        const matches = wo.woNumber.toLowerCase().includes(searchQuery) || wo.poNumber.toLowerCase().includes(searchQuery) || wo.distributorName.toLowerCase().includes(searchQuery);
        if (!matches) continue;
      }
      const tasks = Array.isArray(wo.deptTasks) ? wo.deptTasks : [];
      const packingTask = tasks.find((t2) => t2.deptId === "packing" || t2.deptId === "qc");
      const isStageReady = wo.status === "completed" || packingTask && (packingTask.status === "in_progress" || packingTask.status === "completed") || wo.progressPercent >= 75;
      const woInspections = allInspections.filter(
        (insp) => insp.orderNumber === wo.woNumber || insp.sourceId === wo.id
      );
      const latestInspection = woInspections[0] ?? null;
      let qcStatus = "not_ready";
      if (latestInspection) {
        qcStatus = latestInspection.result === "pass" ? "passed" : latestInspection.result === "fail" ? "failed" : "pending";
      } else if (isStageReady) {
        qcStatus = "pending";
      }
      if (statusFilter !== "all" && qcStatus !== statusFilter) {
        continue;
      }
      let commercialOrder = null;
      if (wo.orderId) {
        const [co] = await db.query.doorOrders.findMany({
          where: eq22(schema_exports.doorOrders.id, wo.orderId),
          limit: 1
        });
        if (co) {
          commercialOrder = {
            id: co.id,
            customerName: co.customerName,
            customerPhone: co.customerPhone,
            productName: co.productName
          };
        }
      }
      queue.push({
        id: wo.id,
        woNumber: wo.woNumber,
        poNumber: wo.poNumber,
        orderId: wo.orderId,
        distributorName: wo.distributorName,
        distributorPhone: wo.distributorPhone,
        totalDoors: wo.totalDoors,
        priority: wo.priority,
        workOrderStatus: wo.status,
        progressPercent: wo.progressPercent,
        startDate: wo.startDate,
        dueDate: wo.dueDate,
        doors: Array.isArray(wo.doors) ? wo.doors : [],
        tasks,
        isStageReady,
        qcStatus,
        inspectionCount: woInspections.length,
        latestInspection: latestInspection ? {
          id: latestInspection.id,
          result: latestInspection.result,
          inspector: latestInspection.inspector,
          inspectedAt: latestInspection.inspectedAt,
          notes: latestInspection.notes,
          issues: Array.isArray(latestInspection.issues) ? latestInspection.issues : []
        } : null,
        commercialOrder
      });
    }
    return { queue };
  }),
  // ── سجل الفحوصات لأمر تشغيل محدد ─────────────────────────────────────
  orderInspections: requireAnyStaffRole(["admin", "production_manager", "packing"]).input(z16.object({ workOrderId: z16.number().int().positive() }).strict()).query(async ({ input }) => {
    const [wo] = await db.query.workOrders.findMany({
      where: eq22(schema_exports.workOrders.id, input.workOrderId),
      limit: 1
    });
    if (!wo) {
      throw new TRPCError15({ code: "NOT_FOUND", message: "\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
    }
    const rows = await db.query.qcInspections.findMany({
      where: or3(
        eq22(schema_exports.qcInspections.sourceId, wo.id),
        eq22(schema_exports.qcInspections.orderNumber, wo.woNumber)
      ),
      orderBy: [desc13(schema_exports.qcInspections.createdAt), desc13(schema_exports.qcInspections.id)]
    });
    return {
      workOrderId: wo.id,
      woNumber: wo.woNumber,
      inspections: rows.map((r) => ({
        id: r.id,
        orderNumber: r.orderNumber,
        qcType: r.qcType,
        result: r.result,
        inspector: r.inspector,
        checkItems: r.checkItems,
        issues: Array.isArray(r.issues) ? r.issues : [],
        notes: r.notes,
        inspectedAt: r.inspectedAt,
        createdAt: r.createdAt
      }))
    };
  }),
  // ── تسجيل فحص جودة نهائي (اعتماد أو رفض) ──────────────────────────────
  recordFinalInspection: requireStaffRole("production_manager").input(
    z16.object({
      workOrderId: z16.number().int().positive(),
      result: z16.enum(["pass", "fail"]),
      checkItems: z16.record(z16.string(), z16.boolean().nullable()).optional(),
      issues: z16.array(z16.string()).default([]),
      notes: z16.string().optional(),
      photos: z16.number().int().min(0).default(0),
      defects: z16.array(
        z16.object({
          responsibleTeam: z16.enum([
            "laminating",
            "cutting",
            "auto_line",
            "frame_architrave",
            "packing"
          ]),
          defectType: z16.string().min(1, "\u0646\u0648\u0639 \u0627\u0644\u0639\u064A\u0628 \u0645\u0637\u0644\u0648\u0628"),
          defectDescription: z16.string().min(1, "\u0648\u0635\u0641 \u0627\u0644\u0639\u064A\u0628 \u0645\u0637\u0644\u0648\u0628"),
          orderDoorId: z16.number().int().positive().optional()
        }).strict()
      ).default([])
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    const runTx = typeof db.transaction === "function" ? db.transaction.bind(db) : async (cb) => cb(db);
    return await runTx(async (tx) => {
      let wo;
      if (typeof tx.select === "function") {
        const rows = await tx.select().from(schema_exports.workOrders).where(eq22(schema_exports.workOrders.id, input.workOrderId)).for("update").limit(1);
        wo = rows[0];
      } else if (tx.query?.workOrders) {
        const rows = await tx.query.workOrders.findMany({
          where: eq22(schema_exports.workOrders.id, input.workOrderId),
          limit: 1
        });
        wo = rows[0];
      } else {
        const rows = await db.query.workOrders.findMany({
          where: eq22(schema_exports.workOrders.id, input.workOrderId),
          limit: 1
        });
        wo = rows[0];
      }
      if (!wo) {
        throw new TRPCError15({ code: "NOT_FOUND", message: "\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
      }
      if (wo.status === "cancelled") {
        throw new TRPCError15({ code: "CONFLICT", message: "\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u0645\u0644\u063A\u0649 \u0648\u0644\u0627 \u064A\u0645\u0643\u0646 \u0641\u062D\u0635\u0647" });
      }
      const tasks = Array.isArray(wo.deptTasks) ? wo.deptTasks : [];
      const packingTask = tasks.find((t2) => t2.deptId === "packing" || t2.deptId === "qc");
      const isStageReady = wo.status === "completed" || packingTask && (packingTask.status === "in_progress" || packingTask.status === "completed") || wo.progressPercent >= 75;
      if (!isStageReady) {
        throw new TRPCError15({
          code: "PRECONDITION_FAILED",
          message: "\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u0644\u0645 \u064A\u0635\u0644 \u0625\u0644\u0649 \u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0646\u0647\u0627\u0626\u064A \u0628\u0639\u062F (\u064A\u0644\u0632\u0645 \u0648\u0635\u0648\u0644\u0647 \u0625\u0644\u0649 \u062E\u0637 \u0627\u0644\u062A\u063A\u0644\u064A\u0641 \u0648\u0627\u0644\u0641\u062D\u0635)"
        });
      }
      for (const defect of input.defects) {
        if (defect.orderDoorId != null) {
          let doorRow;
          if (typeof tx.select === "function") {
            const rows = await tx.select().from(schema_exports.orderDoors).where(eq22(schema_exports.orderDoors.id, defect.orderDoorId)).limit(1);
            doorRow = rows[0];
          } else if (tx.query?.orderDoors) {
            const rows = await tx.query.orderDoors.findMany({
              where: eq22(schema_exports.orderDoors.id, defect.orderDoorId),
              limit: 1
            });
            doorRow = rows[0];
          } else if (db.query?.orderDoors) {
            const rows = await db.query.orderDoors.findMany({
              where: eq22(schema_exports.orderDoors.id, defect.orderDoorId),
              limit: 1
            });
            doorRow = rows[0];
          }
          if (!doorRow) {
            throw new TRPCError15({
              code: "BAD_REQUEST",
              message: `\u0627\u0644\u0628\u0627\u0628 \u0628\u0631\u0642\u0645 ${defect.orderDoorId} \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F`
            });
          }
          if (doorRow.orderId !== wo.orderId) {
            throw new TRPCError15({
              code: "BAD_REQUEST",
              message: `\u0627\u0644\u0628\u0627\u0628 \u0628\u0631\u0642\u0645 ${defect.orderDoorId} \u0644\u0627 \u064A\u0646\u062A\u0645\u064A \u0644\u0646\u0641\u0633 \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u0631\u0642\u0645 ${wo.orderId}`
            });
          }
        }
      }
      let existingTickets = [];
      if (typeof tx.select === "function") {
        existingTickets = await tx.select().from(schema_exports.reworkTickets).where(eq22(schema_exports.reworkTickets.workOrderId, wo.id));
      } else if (tx.query?.reworkTickets) {
        existingTickets = await tx.query.reworkTickets.findMany({
          where: eq22(schema_exports.reworkTickets.workOrderId, wo.id)
        });
      } else if (db.query?.reworkTickets) {
        existingTickets = await db.query.reworkTickets.findMany({
          where: eq22(schema_exports.reworkTickets.workOrderId, wo.id)
        });
      }
      if (input.result === "fail") {
        if (!input.defects || input.defects.length === 0) {
          throw new TRPCError15({
            code: "BAD_REQUEST",
            message: "\u0639\u0646\u062F \u0639\u062F\u0645 \u0627\u062C\u062A\u064A\u0627\u0632 \u0641\u062D\u0635 \u0627\u0644\u062C\u0648\u062F\u0629 (Fail)\u060C \u064A\u0644\u0632\u0645 \u062A\u0648\u062B\u064A\u0642 \u0639\u064A\u0628 \u0648\u0627\u062D\u062F \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0648\u062A\u062D\u062F\u064A\u062F \u0627\u0644\u0641\u0631\u064A\u0642 \u0627\u0644\u0645\u0633\u0624\u0648\u0644 \u0644\u0625\u0646\u0634\u0627\u0621 \u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u0644 (Rework Ticket)"
          });
        }
      }
      if (input.result === "pass") {
        const uncompleted = existingTickets.filter(
          (t2) => t2.status === "assigned" || t2.status === "in_progress"
        );
        if (uncompleted.length > 0) {
          throw new TRPCError15({
            code: "PRECONDITION_FAILED",
            message: `\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0639\u062A\u0645\u0627\u062F \u0646\u062C\u0627\u062D \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0646\u0647\u0627\u0626\u064A: \u062A\u0648\u062C\u062F ${uncompleted.length} \u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0639\u0645\u0644 \u0644\u0645 \u062A\u0643\u062A\u0645\u0644 \u0628\u0639\u062F (\u0642\u064A\u062F \u0627\u0644\u062A\u0639\u064A\u064A\u0646 \u0623\u0648 \u0642\u064A\u062F \u0627\u0644\u062A\u0646\u0641\u064A\u0630)`
          });
        }
        const cancelledTickets = existingTickets.filter((t2) => t2.status === "cancelled");
        if (cancelledTickets.length > 0) {
          throw new TRPCError15({
            code: "PRECONDITION_FAILED",
            message: `\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0639\u062A\u0645\u0627\u062F \u0646\u062C\u0627\u062D \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0646\u0647\u0627\u0626\u064A: \u062A\u0648\u062C\u062F ${cancelledTickets.length} \u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0639\u0645\u0644 \u0645\u0644\u063A\u0627\u0629 \u063A\u064A\u0631 \u0645\u062D\u0633\u0648\u0645\u0629\u061B \u0644\u0627 \u064A\u064F\u0633\u0645\u062D \u0628\u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u0639\u064A\u0648\u0628 \u0627\u0644\u0645\u0644\u063A\u0627\u0629 \u062D\u062A\u0649 \u0627\u0639\u062A\u0645\u0627\u062F \u0645\u0633\u0627\u0631 \u062A\u0633\u0648\u064A\u0629 \u0641\u0646\u064A\u0629 \u0631\u0633\u0645\u064A \u0648\u0645\u0648\u062B\u0642 \u0628\u0646\u064A\u0648\u064A\u0627\u064B`
          });
        }
        let previousQc;
        if (typeof tx.select === "function") {
          const rows = await tx.select().from(schema_exports.qcInspections).where(
            and18(
              eq22(schema_exports.qcInspections.sourceId, wo.id),
              eq22(schema_exports.qcInspections.qcType, "final")
            )
          ).orderBy(desc13(schema_exports.qcInspections.id)).limit(1);
          previousQc = rows[0];
        } else if (tx.query?.qcInspections) {
          const rows = await tx.query.qcInspections.findMany({
            where: and18(
              eq22(schema_exports.qcInspections.sourceId, wo.id),
              eq22(schema_exports.qcInspections.qcType, "final")
            ),
            orderBy: [desc13(schema_exports.qcInspections.id)],
            limit: 1
          });
          previousQc = rows[0];
        } else if (db.query?.qcInspections) {
          const rows = await db.query.qcInspections.findMany({
            where: and18(
              eq22(schema_exports.qcInspections.sourceId, wo.id),
              eq22(schema_exports.qcInspections.qcType, "final")
            ),
            orderBy: [desc13(schema_exports.qcInspections.id)],
            limit: 1
          });
          previousQc = rows[0];
        }
        if (previousQc && previousQc.result === "fail" && existingTickets.length === 0) {
          if (!input.notes || !input.notes.trim()) {
            throw new TRPCError15({
              code: "BAD_REQUEST",
              message: "\u064A\u0648\u062C\u062F \u0641\u062D\u0635 \u062C\u0648\u062F\u0629 \u0641\u0627\u0634\u0644 \u0633\u0627\u0628\u0642 \u0644\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0628\u062F\u0648\u0646 \u062A\u0630\u0627\u0643\u0631 \u0625\u0635\u0644\u0627\u062D \u0645\u0633\u062C\u0644\u0629\u061B \u064A\u0644\u0632\u0645 \u062A\u062F\u0648\u064A\u0646 \u0645\u0644\u0627\u062D\u0638\u0627\u062A \u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0633\u0627\u0628\u0642 \u0648\u0623\u0633\u0628\u0627\u0628 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F"
            });
          }
        }
      }
      const now = Date.now();
      const inspectorName = ctx.staff?.name || "\u0645\u062F\u064A\u0631 \u0627\u0644\u0625\u0646\u062A\u0627\u062C";
      const combinedIssues = [...input.issues];
      for (const d of input.defects) {
        const label = `[${d.responsibleTeam}] ${d.defectType}: ${d.defectDescription}`;
        if (!combinedIssues.includes(label)) {
          combinedIssues.push(label);
        }
      }
      const insertTarget = tx.insert ? tx : db;
      const [res] = await insertTarget.insert(schema_exports.qcInspections).values({
        orderNumber: wo.woNumber,
        orderSource: "door_order",
        sourceId: wo.id,
        distributorName: wo.distributorName,
        totalDoors: wo.totalDoors,
        qcType: "final",
        result: input.result,
        inspector: inspectorName,
        checkItems: input.checkItems ?? null,
        issues: combinedIssues,
        photos: input.photos,
        notes: input.notes?.trim() || null,
        inspectedAt: now,
        createdAt: now,
        updatedAt: now
      });
      const newQcId = res?.insertId;
      let createdTicketsCount = 0;
      if (input.result === "fail" && input.defects.length > 0) {
        for (let idx = 0; idx < input.defects.length; idx++) {
          const defect = input.defects[idx];
          await createReworkTicket(
            tx,
            {
              orderId: wo.orderId,
              workOrderId: wo.id,
              qcInspectionId: newQcId,
              orderDoorId: defect.orderDoorId,
              responsibleTeam: defect.responsibleTeam,
              defectType: defect.defectType,
              defectDescription: defect.defectDescription,
              assignedByStaffUserId: ctx.staff?.userId ?? 0
            },
            existingTickets.length + idx + 1
          );
        }
        createdTicketsCount = input.defects.length;
      }
      let verifiedTicketsCount = 0;
      if (input.result === "pass") {
        const verifyRes = await verifyCompletedTicketsForWorkOrder(tx, {
          workOrderId: wo.id,
          verificationQcInspectionId: newQcId,
          verifiedByStaffUserId: ctx.staff?.userId ?? 0
        });
        verifiedTicketsCount = verifyRes.verifiedCount;
      }
      return {
        id: newQcId,
        result: input.result,
        qcStatus: input.result === "pass" ? "passed" : "failed",
        inspector: inspectorName,
        inspectedAt: now,
        createdTicketsCount,
        verifiedTicketsCount
      };
    });
  }),
  // ── جلب كل الفحوصات (متاح للإدارة وفريق الجودة) ──────────────────────
  list: requireAnyStaffRole(["admin", "production_manager", "packing"]).query(async () => {
    return db.query.qcInspections.findMany({
      orderBy: [desc13(schema_exports.qcInspections.createdAt)]
    });
  }),
  // ── تحديث نتيجة فحص قديم (لأغراض استثنائية من مدير الإنتاج) ───────────
  updateResult: requireStaffRole("production_manager").input(
    z16.object({
      id: z16.number(),
      result: z16.enum(["pass", "fail"]),
      notes: z16.string().optional()
    })
  ).mutation(async ({ input }) => {
    const [existing] = await db.query.qcInspections.findMany({
      where: eq22(schema_exports.qcInspections.id, input.id),
      limit: 1
    });
    if (!existing) {
      throw new TRPCError15({ code: "NOT_FOUND", message: "\u0633\u062C\u0644 \u0627\u0644\u0641\u062D\u0635 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
    }
    if (existing.qcType === "final") {
      throw new TRPCError15({
        code: "BAD_REQUEST",
        message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0646\u062A\u064A\u062C\u0629 \u0641\u062D\u0635 \u062C\u0648\u062F\u0629 \u0646\u0647\u0627\u0626\u064A \u0645\u062D\u0641\u0648\u0638\u061B \u064A\u062C\u0628 \u062A\u0633\u062C\u064A\u0644 \u0641\u062D\u0635 \u062C\u0648\u062F\u0629 \u062C\u062F\u064A\u062F \u0644\u062D\u0641\u0638 \u0633\u062C\u0644 \u0627\u0644\u062A\u062F\u0642\u064A\u0642"
      });
    }
    await db.update(schema_exports.qcInspections).set({
      result: input.result,
      notes: input.notes,
      updatedAt: Date.now()
    }).where(eq22(schema_exports.qcInspections.id, input.id));
    return { success: true };
  }),
  // ── إنشاء فحص يدوي للمواد الداخلة أو الشراء (Incoming / PO Matching) ────
  create: requireAnyStaffRole(["admin", "production_manager"]).input(
    z16.object({
      orderNumber: z16.string().min(1),
      orderSource: z16.enum(["door_order", "distributor_order", "manual"]).default("manual"),
      sourceId: z16.number().optional(),
      distributorName: z16.string().min(1),
      totalDoors: z16.number().int().min(1).default(1),
      qcType: z16.enum(["incoming", "final", "po_matching"]),
      inspector: z16.string().default(""),
      checkItems: z16.record(z16.string(), z16.union([z16.boolean(), z16.null()])).optional(),
      issues: z16.array(z16.string()).default([]),
      photos: z16.number().int().min(0).default(0),
      notes: z16.string().optional()
    })
  ).mutation(async ({ input, ctx }) => {
    if (input.qcType === "final") {
      throw new TRPCError15({
        code: "BAD_REQUEST",
        message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0646\u0634\u0627\u0621 \u0641\u062D\u0635 \u0646\u0647\u0627\u0626\u064A \u0639\u0628\u0631 \u0647\u0630\u0627 \u0627\u0644\u0625\u062C\u0631\u0627\u0621\u061B \u0627\u0633\u062A\u062E\u062F\u0645 recordFinalInspection \u0644\u0642\u0641\u0644 \u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u0648\u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u062C\u0627\u0647\u0632\u064A\u0629"
      });
    }
    const now = Date.now();
    let result = "pending";
    if (input.checkItems) {
      const vals = Object.values(input.checkItems);
      const answered = vals.filter((v) => v !== null);
      if (answered.length === vals.length && vals.length > 0) {
        result = vals.every((v) => v === true) ? "pass" : "fail";
      }
    }
    if (input.issues && input.issues.length > 0) result = "fail";
    const inspectorName = input.inspector || ctx.staff?.name || "\u0627\u0644\u0645\u0641\u062A\u0634";
    const [res] = await db.insert(schema_exports.qcInspections).values({
      orderNumber: input.orderNumber,
      orderSource: input.orderSource,
      sourceId: input.sourceId ?? null,
      distributorName: input.distributorName,
      totalDoors: input.totalDoors,
      qcType: input.qcType,
      result,
      inspector: inspectorName,
      checkItems: input.checkItems ?? null,
      issues: input.issues,
      photos: input.photos,
      notes: input.notes ?? null,
      inspectedAt: now,
      createdAt: now,
      updatedAt: now
    });
    return { id: res.insertId, result };
  }),
  // ── بذر بيانات تجريبية (موقوف في بيئة العمل الحقيقية) ─────────────────
  seed: adminProcedure.mutation(async () => {
    return { seeded: 0, message: "\u0627\u0644\u0628\u0630\u0631 \u0645\u062A\u0648\u0642\u0641 \u0644\u0644\u062D\u0641\u0627\u0638 \u0639\u0644\u0649 \u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u062D\u0642\u064A\u0642\u064A\u0629" };
  })
});

// server/packing.router.ts
import { z as z17 } from "zod/v4";
import { eq as eq23, desc as desc14 } from "drizzle-orm";
var packingRouter = router({
  // ── جلب كل طلبات التغليف ─────────────────────────────────────
  list: adminProcedure.query(async () => {
    const rows = await db.query.packingOrders.findMany({
      orderBy: [desc14(schema_exports.packingOrders.createdAt)]
    });
    return rows;
  }),
  // ── تحديث مرحلة (تغليف / تسليم / محاسبة) ────────────────────
  updateStage: adminProcedure.input(
    z17.object({
      id: z17.number(),
      stage: z17.enum(["packing", "delivery", "accounting"]),
      status: z17.enum(["pending", "in_progress", "done"])
    })
  ).mutation(async ({ input }) => {
    const now = Date.now();
    if (input.stage === "packing") {
      await db.update(schema_exports.packingOrders).set({ packingStatus: input.status, updatedAt: now }).where(eq23(schema_exports.packingOrders.id, input.id));
    } else if (input.stage === "delivery") {
      await db.update(schema_exports.packingOrders).set({ deliveryStatus: input.status, updatedAt: now }).where(eq23(schema_exports.packingOrders.id, input.id));
    } else {
      await db.update(schema_exports.packingOrders).set({ accountingStatus: input.status, updatedAt: now }).where(eq23(schema_exports.packingOrders.id, input.id));
    }
    return { success: true };
  }),
  // ── إقفال الحساب (تسجيل الدفعة الكاملة) ─────────────────────
  closeAccounting: adminProcedure.input(z17.object({ id: z17.number() })).mutation(async ({ input }) => {
    const [order] = await db.query.packingOrders.findMany({
      where: eq23(schema_exports.packingOrders.id, input.id),
      limit: 1
    });
    if (!order) throw new Error("Packing order not found");
    await db.update(schema_exports.packingOrders).set({
      paidAmount: order.totalValue,
      accountingStatus: "done",
      updatedAt: Date.now()
    }).where(eq23(schema_exports.packingOrders.id, input.id));
    return { success: true };
  }),
  // ── بيانات تجريبية ───────────────────────────────────────────
  seed: adminProcedure.mutation(async () => {
    const now = Date.now();
    await db.insert(schema_exports.packingOrders).values([
      {
        orderNumber: "ORD-2026-0453",
        distributorName: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0631\u0627\u0634\u062F \u0627\u0644\u0639\u0642\u0627\u0631\u064A\u0629",
        totalDoors: 120,
        packingType: "\u0645\u062D\u0644\u064A",
        packingMethod: "\u0641\u0631\u062F\u064A",
        packingStatus: "in_progress",
        deliveryDate: "2026-05-25",
        deliveryStatus: "pending",
        accountingStatus: "pending",
        totalValue: 216e3,
        paidAmount: 108e3,
        doors: [
          {
            code: "DR-001",
            dir: "\u064A\u0645\u064A\u0646",
            room: "\u063A\u0631\u0641\u0629 \u0631\u0626\u064A\u0633\u064A\u0629 - \u062F\u0648\u0631 1",
            packed: true
          },
          {
            code: "DR-002",
            dir: "\u064A\u0633\u0627\u0631",
            room: "\u063A\u0631\u0641\u0629 \u0646\u0648\u0645 - \u062F\u0648\u0631 1",
            packed: true
          },
          { code: "DR-003", dir: "\u064A\u0645\u064A\u0646", room: "\u062D\u0645\u0627\u0645 - \u062F\u0648\u0631 1", packed: false }
        ],
        documents: {
          packingList: true,
          invoice: true,
          photos: 12,
          certificate: false
        },
        createdAt: now - 3 * 864e5,
        updatedAt: now - 3 * 864e5
      },
      {
        orderNumber: "ORD-2026-0455",
        distributorName: "\u0645\u0624\u0633\u0633\u0629 \u0627\u0644\u0625\u062A\u0642\u0627\u0646 \u0644\u0644\u0645\u0642\u0627\u0648\u0644\u0627\u062A",
        totalDoors: 60,
        packingType: "\u0645\u062D\u0644\u064A",
        packingMethod: "\u062C\u0645\u0627\u0639\u064A",
        packingStatus: "done",
        deliveryDate: "2026-05-22",
        deliveryStatus: "in_progress",
        accountingStatus: "pending",
        totalValue: 108e3,
        paidAmount: 54e3,
        doors: [],
        documents: {
          packingList: true,
          invoice: true,
          photos: 18,
          certificate: true
        },
        createdAt: now - 5 * 864e5,
        updatedAt: now - 2 * 864e5
      },
      {
        orderNumber: "ORD-2026-0457",
        distributorName: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0623\u0645\u0644 \u0627\u0644\u0639\u0642\u0627\u0631\u064A\u0629",
        totalDoors: 80,
        packingType: "\u062A\u0635\u062F\u064A\u0631",
        packingMethod: "\u0641\u0631\u062F\u064A",
        packingStatus: "done",
        deliveryDate: "2026-05-20",
        deliveryStatus: "done",
        accountingStatus: "in_progress",
        totalValue: 144e3,
        paidAmount: 144e3,
        doors: [],
        documents: {
          packingList: true,
          invoice: true,
          photos: 24,
          certificate: true
        },
        createdAt: now - 7 * 864e5,
        updatedAt: now - 1 * 864e5
      }
    ]);
    return { success: true };
  })
});

// server/workOrders.router.ts
import { TRPCError as TRPCError16 } from "@trpc/server";
import { z as z18 } from "zod/v4";
import { eq as eq25, desc as desc15, ne as ne3 } from "drizzle-orm";

// server/order-doors.ts
import { asc as asc4, eq as eq24 } from "drizzle-orm";
var OrderDoorDomainError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = "OrderDoorDomainError";
    this.code = code;
  }
};
function normalizeDirection(dir) {
  if (dir === "right" || dir === "left" || dir === "universal" || dir === "none") {
    return dir;
  }
  if (dir === "\u064A\u0645\u064A\u0646") return "right";
  if (dir === "\u064A\u0633\u0627\u0631") return "left";
  return "none";
}
function expandDoorSpecifications(orderId7, canonicalNumber, specs, startingDoorNumber = 1, now = Date.now()) {
  if (!specs || !Array.isArray(specs) || specs.length === 0) {
    throw new OrderDoorDomainError("BAD_REQUEST", "\u0642\u0627\u0626\u0645\u0629 \u0645\u0648\u0627\u0635\u0641\u0627\u062A \u0627\u0644\u0623\u0628\u0648\u0627\u0628 \u0641\u0627\u0631\u063A\u0629");
  }
  const result = [];
  let currentDoorNum = startingDoorNumber;
  for (let i = 0; i < specs.length; i++) {
    const item = specs[i];
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const width = Math.round(Number(item.width));
    const height = Math.round(Number(item.height));
    if (!Number.isFinite(width) || width <= 0) {
      throw new OrderDoorDomainError(
        "BAD_REQUEST",
        `\u0639\u0631\u0636 \u0627\u0644\u0628\u0627\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D \u0641\u064A \u0627\u0644\u0628\u0646\u062F \u0631\u0642\u0645 ${i + 1}`
      );
    }
    if (!Number.isFinite(height) || height <= 0) {
      throw new OrderDoorDomainError(
        "BAD_REQUEST",
        `\u0627\u0631\u062A\u0641\u0627\u0639 \u0627\u0644\u0628\u0627\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D \u0641\u064A \u0627\u0644\u0628\u0646\u062F \u0631\u0642\u0645 ${i + 1}`
      );
    }
    const model = item.model && item.model.trim() || "WPC";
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
        orderId: orderId7,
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
        updatedAt: now
      });
    }
  }
  return result;
}
async function ensureOrderDoors(tx, orderId7, specs, options) {
  const now = options?.now ?? Date.now();
  let order = options?.lockedOrder;
  if (!order) {
    const [fetched] = await tx.select({
      id: doorOrders.id,
      canonicalNumber: doorOrders.canonicalNumber,
      commercialStatus: doorOrders.commercialStatus,
      status: doorOrders.status,
      totalDoors: doorOrders.totalDoors
    }).from(doorOrders).where(eq24(doorOrders.id, orderId7)).for("update").limit(1);
    order = fetched;
  }
  if (!order) {
    throw new OrderDoorDomainError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  }
  if (order.commercialStatus === "cancelled" || order.status === "cancelled") {
    throw new OrderDoorDomainError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u0623\u0648 \u0625\u0646\u0634\u0627\u0621 \u0623\u0628\u0648\u0627\u0628 \u0644\u0637\u0644\u0628 \u0645\u0644\u063A\u0649");
  }
  if (order.commercialStatus === "rejected") {
    throw new OrderDoorDomainError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u0623\u0648 \u0625\u0646\u0634\u0627\u0621 \u0623\u0628\u0648\u0627\u0628 \u0644\u0637\u0644\u0628 \u0645\u0631\u0641\u0648\u0636");
  }
  const canonical = options?.canonicalNumber || order.canonicalNumber || `SND-${order.id}`;
  const existingDoors = await tx.select().from(orderDoors).where(eq24(orderDoors.orderId, orderId7)).for("update") || [];
  if (Array.isArray(existingDoors)) {
    existingDoors.sort((a, b) => a.doorNumber - b.doorNumber);
  }
  if (existingDoors.length > 0) {
    return {
      orderId: orderId7,
      doors: existingDoors,
      isExisting: true
    };
  }
  const expanded = expandDoorSpecifications(orderId7, canonical, specs, 1, now);
  if (expanded.length === 0) {
    throw new OrderDoorDomainError(
      "BAD_REQUEST",
      "\u0644\u0645 \u064A\u0646\u062A\u062C \u0639\u0646 \u0627\u0644\u0645\u0648\u0627\u0635\u0641\u0627\u062A \u0627\u0644\u0645\u0642\u062F\u0645\u0629 \u0623\u064A \u0623\u0628\u0648\u0627\u0628 \u0635\u0627\u0644\u062D\u0629 \u0644\u0644\u0625\u0646\u0634\u0627\u0621"
    );
  }
  const approvedTotal = order.totalDoors;
  if (approvedTotal != null && approvedTotal > 0 && expanded.length !== approvedTotal) {
    throw new OrderDoorDomainError(
      "BAD_REQUEST",
      `\u0639\u062F\u062F \u0627\u0644\u0623\u0628\u0648\u0627\u0628 \u0641\u064A \u0627\u0644\u0645\u0648\u0627\u0635\u0641\u0627\u062A (${expanded.length}) \u0644\u0627 \u064A\u0637\u0627\u0628\u0642 \u0627\u0644\u0639\u062F\u062F \u0627\u0644\u0645\u0639\u062A\u0645\u062F \u0644\u0644\u0637\u0644\u0628 (${approvedTotal})`
    );
  }
  for (const door of expanded) {
    await tx.insert(orderDoors).values({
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
      updatedAt: door.updatedAt
    });
  }
  const createdDoors = await tx.select().from(orderDoors).where(eq24(orderDoors.orderId, orderId7)) || [];
  if (Array.isArray(createdDoors)) {
    createdDoors.sort((a, b) => a.doorNumber - b.doorNumber);
  }
  await tx.insert(auditEvents).values({
    eventType: "order.doors.registered",
    entityType: "door_order",
    entityId: orderId7,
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
        direction: d.direction
      }))
    }
  });
  return {
    orderId: orderId7,
    doors: createdDoors,
    isExisting: false
  };
}
async function listOrderDoors(reader, orderId7) {
  return await reader.select().from(orderDoors).where(eq24(orderDoors.orderId, orderId7)).orderBy(asc4(orderDoors.doorNumber));
}
async function inspectHistoricalOrderDoors(reader, orderId7) {
  const [order] = await reader.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    totalDoors: doorOrders.totalDoors,
    dimensions: doorOrders.dimensions,
    selections: doorOrders.selections,
    commercialStatus: doorOrders.commercialStatus,
    status: doorOrders.status
  }).from(doorOrders).where(eq24(doorOrders.id, orderId7)).limit(1);
  if (!order) {
    throw new OrderDoorDomainError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  }
  const existing = await listOrderDoors(reader, orderId7);
  const issues = [];
  const wos = await reader.select({
    id: workOrders.id,
    woNumber: workOrders.woNumber,
    doors: workOrders.doors,
    totalDoors: workOrders.totalDoors,
    status: workOrders.status
  }).from(workOrders).where(eq24(workOrders.orderId, orderId7));
  const candidateSpecs = [];
  let calculatedQty = 0;
  let hasWoDoors = false;
  for (const wo of wos) {
    if (Array.isArray(wo.doors) && wo.doors.length > 0) {
      hasWoDoors = true;
      for (const item of wo.doors) {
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
          specialReqs: item.specialReqs
        });
      }
    }
  }
  if (existing.length > 0) {
    issues.push(`\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 ${existing.length} \u0628\u0627\u0628 \u0628\u0627\u0644\u0641\u0639\u0644 \u0644\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628`);
  }
  if (!hasWoDoors) {
    issues.push("\u0644\u0627 \u062A\u0648\u062C\u062F \u0645\u0635\u0641\u0648\u0641\u0629 \u0623\u0628\u0648\u0627\u0628 \u0645\u0639\u0631\u0641\u0629 \u0641\u064A \u0623\u0648\u0627\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u0627\u0644\u0645\u0631\u062A\u0628\u0637\u0629");
  } else if (order.totalDoors != null && calculatedQty !== order.totalDoors) {
    issues.push(
      `\u0639\u062F\u0645 \u062A\u0637\u0627\u0628\u0642 \u0641\u064A \u0627\u0644\u0643\u0645\u064A\u0627\u062A: \u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0637\u0644\u0628 (${order.totalDoors}) \u0644\u0627 \u064A\u0633\u0627\u0648\u064A \u0645\u062C\u0645\u0648\u0639 \u0623\u0628\u0648\u0627\u0628 \u0623\u0648\u0627\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 (${calculatedQty})`
    );
  }
  const isConsistent = issues.length === 0 && candidateSpecs.length > 0;
  const canSafelyRegister = isConsistent && existing.length === 0;
  return {
    orderId: orderId7,
    canonicalNumber: order.canonicalNumber,
    totalDoors: order.totalDoors,
    existingRegisteredDoors: existing.length,
    hasWorkOrderDoors: hasWoDoors,
    workOrderDoorItemsCount: candidateSpecs.length,
    calculatedDoorQuantity: calculatedQty,
    isConsistent,
    canSafelyRegister,
    candidateSpecs,
    issues
  };
}

// server/workOrders.router.ts
var WORK_ORDER_LINK_MESSAGES = {
  missing: { code: "NOT_FOUND", message: "\u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" },
  cancelled: { code: "CONFLICT", message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0631\u0628\u0637 \u0623\u0645\u0631 \u062A\u0634\u063A\u064A\u0644 \u0628\u0637\u0644\u0628 \u0645\u0644\u063A\u0649" },
  rejected: {
    code: "CONFLICT",
    message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0631\u0628\u0637 \u0623\u0645\u0631 \u062A\u0634\u063A\u064A\u0644 \u0628\u0637\u0644\u0628 \u062A\u062C\u0627\u0631\u064A \u0645\u0631\u0641\u0648\u0636"
  }
};
function workOrderLinkRefusal(order) {
  if (!order) return "missing";
  if (order.status === "cancelled" || order.commercialStatus === "cancelled") {
    return "cancelled";
  }
  if (order.commercialStatus === "rejected") return "rejected";
  return null;
}
function isUnlinkedOrderInsertError(error) {
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    if (record.errno === 1452 || record.code === "ER_NO_REFERENCED_ROW_2") return true;
    if ("cause" in record) queue.push(record.cause);
  }
  return false;
}
function refusalError(refusal) {
  const failure = WORK_ORDER_LINK_MESSAGES[refusal];
  return new TRPCError16({ code: failure.code, message: failure.message });
}
function mapDeptToTeam(deptId) {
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
      return deptId;
  }
}
function mayPerformTeamAction(staffRoles, targetDeptId) {
  if (staffRoles.includes("admin") || staffRoles.includes("production_manager")) {
    return true;
  }
  if (staffRoles.includes(targetDeptId)) {
    return true;
  }
  const mapped = mapDeptToTeam(targetDeptId);
  if (staffRoles.includes(mapped)) {
    return true;
  }
  if (targetDeptId === "door_line" && (staffRoles.includes("laminating") || staffRoles.includes("cutting") || staffRoles.includes("auto_line"))) {
    return true;
  }
  if (targetDeptId === "accessories" && (staffRoles.includes("auto_line") || staffRoles.includes("frame_architrave"))) {
    return true;
  }
  if (targetDeptId === "qc" && (staffRoles.includes("packing") || staffRoles.includes("production_manager"))) {
    return true;
  }
  return false;
}
function evaluatePredecessors(targetDeptId, tasks) {
  const mappedTeam = mapDeptToTeam(targetDeptId);
  const getStatus = (teamId) => tasks.find((t2) => t2.deptId === teamId || mapDeptToTeam(t2.deptId) === teamId)?.status;
  if (mappedTeam === "cutting") {
    const lamStatus = getStatus("laminating");
    if (lamStatus && lamStatus !== "completed") {
      return {
        ok: false,
        reason: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0628\u062F\u0621 \u0623\u0648 \u0625\u062A\u0645\u0627\u0645 \u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0642\u0635 \u0642\u0628\u0644 \u0627\u0643\u062A\u0645\u0627\u0644 \u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u062A\u0644\u0628\u064A\u0633"
      };
    }
  }
  if (mappedTeam === "auto_line") {
    const cutStatus = getStatus("cutting");
    if (cutStatus && cutStatus !== "completed") {
      return {
        ok: false,
        reason: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0628\u062F\u0621 \u0623\u0648 \u0625\u062A\u0645\u0627\u0645 \u062E\u0637 \u0627\u0644\u0633\u064A \u0625\u0646 \u0633\u064A \u0642\u0628\u0644 \u0627\u0643\u062A\u0645\u0627\u0644 \u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0642\u0635"
      };
    }
  }
  if (mappedTeam === "frame_architrave") {
    return { ok: true };
  }
  if (mappedTeam === "packing") {
    const autoStatus = getStatus("auto_line");
    const frameStatus = getStatus("frame_architrave");
    const autoMissingOrDone = !autoStatus || autoStatus === "completed";
    const frameMissingOrDone = !frameStatus || frameStatus === "completed";
    if (!autoMissingOrDone && !frameMissingOrDone) {
      return {
        ok: false,
        reason: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0628\u062F\u0621 \u0623\u0648 \u0625\u062A\u0645\u0627\u0645 \u0627\u0644\u062A\u063A\u0644\u064A\u0641 \u0642\u0628\u0644 \u0627\u0643\u062A\u0645\u0627\u0644 \u0645\u0633\u0627\u0631\u064A \u0627\u0644\u0633\u064A \u0625\u0646 \u0633\u064A \u0648\u0627\u0644\u062D\u0644\u0642 \u0648\u0627\u0644\u0628\u0631\u0648\u0631"
      };
    }
    if (!autoMissingOrDone) {
      return {
        ok: false,
        reason: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0628\u062F\u0621 \u0623\u0648 \u0625\u062A\u0645\u0627\u0645 \u0627\u0644\u062A\u063A\u0644\u064A\u0641 \u0642\u0628\u0644 \u0627\u0643\u062A\u0645\u0627\u0644 \u0645\u0633\u0627\u0631 \u0627\u0644\u0633\u064A \u0625\u0646 \u0633\u064A (Auto Line)"
      };
    }
    if (!frameMissingOrDone) {
      return {
        ok: false,
        reason: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0628\u062F\u0621 \u0623\u0648 \u0625\u062A\u0645\u0627\u0645 \u0627\u0644\u062A\u063A\u0644\u064A\u0641 \u0642\u0628\u0644 \u0627\u0643\u062A\u0645\u0627\u0644 \u0645\u0633\u0627\u0631 \u0627\u0644\u062D\u0644\u0642 \u0648\u0627\u0644\u0628\u0631\u0648\u0631"
      };
    }
  }
  return { ok: true };
}
var DEMO_WORK_ORDER_SEED_DISABLED = "\u0628\u0630\u0631 \u0623\u0648\u0627\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u0645\u062A\u0648\u0642\u0641. \u0644\u0627 \u064A\u0648\u062C\u062F \u0637\u0644\u0628 \u062A\u062C\u0631\u064A\u0628\u064A \u064A\u0645\u0643\u0646 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646\u0647 \u062F\u0648\u0646 \u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621";
var woStatusEnum = z18.enum([
  "draft",
  "issued",
  "in_progress",
  "completed",
  "on_hold",
  "cancelled"
]);
var woPriorityEnum = z18.enum(["normal", "urgent", "vip"]);
var workOrdersRouter = router({
  // ── جلب كل أوامر التشغيل ──────────────────────────────────
  list: adminProcedure.query(async () => {
    return db.query.workOrders.findMany({
      orderBy: [desc15(schema_exports.workOrders.createdAt)]
    });
  }),
  // ── إنشاء أمر تشغيل جديد ────────────────────────────────
  create: adminProcedure.input(
    z18.object({
      orderId: z18.number().int().positive(),
      woNumber: z18.string().min(1),
      poNumber: z18.string().min(1),
      distributorName: z18.string().min(1),
      distributorPhone: z18.string().default(""),
      issuedAt: z18.number(),
      startDate: z18.string(),
      dueDate: z18.string(),
      status: woStatusEnum,
      priority: woPriorityEnum,
      orderType: z18.enum(["standard", "custom"]),
      totalDoors: z18.number().int().min(1),
      totalValue: z18.number().min(0),
      doors: z18.any(),
      deptTasks: z18.any(),
      supervisorName: z18.string().default(""),
      notes: z18.string().optional(),
      progressPercent: z18.number().int().min(0).max(100).default(0)
    })
  ).mutation(async ({ input, ctx }) => {
    const now = Date.now();
    try {
      await db.transaction(async (tx) => {
        const [order] = await tx.select({
          id: schema_exports.doorOrders.id,
          canonicalNumber: schema_exports.doorOrders.canonicalNumber,
          status: schema_exports.doorOrders.status,
          totalDoors: schema_exports.doorOrders.totalDoors,
          commercialStatus: schema_exports.doorOrders.commercialStatus
        }).from(schema_exports.doorOrders).where(eq25(schema_exports.doorOrders.id, input.orderId)).for("update").limit(1);
        const refusal = workOrderLinkRefusal(order ?? null);
        if (refusal) throw refusalError(refusal);
        const [existingRelease] = await tx.select({ id: schema_exports.commercialReleases.id }).from(schema_exports.commercialReleases).where(eq25(schema_exports.commercialReleases.doorOrderId, input.orderId)).for("update").limit(1);
        if (existingRelease) {
          throw new TRPCError16({
            code: "CONFLICT",
            message: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0646\u0634\u0627\u0621 \u0623\u0645\u0631 \u062A\u0634\u063A\u064A\u0644 \u062C\u062F\u064A\u062F \u0644\u0637\u0644\u0628 \u0635\u062F\u0631 \u0644\u0647 \u0625\u0630\u0646 \u0635\u0631\u0641 \u062A\u062C\u0627\u0631\u064A"
          });
        }
        await tx.insert(schema_exports.workOrders).values({
          orderId: input.orderId,
          woNumber: input.woNumber,
          poNumber: input.poNumber,
          distributorName: input.distributorName,
          distributorPhone: input.distributorPhone,
          issuedAt: input.issuedAt,
          startDate: input.startDate,
          dueDate: input.dueDate,
          status: input.status,
          priority: input.priority,
          orderType: input.orderType,
          totalDoors: input.totalDoors,
          totalValue: input.totalValue,
          doors: input.doors,
          deptTasks: input.deptTasks,
          supervisorName: input.supervisorName,
          notes: input.notes ?? null,
          progressPercent: input.progressPercent,
          createdAt: now,
          updatedAt: now
        });
        if (Array.isArray(input.doors) && input.doors.length > 0) {
          await ensureOrderDoors(tx, input.orderId, input.doors, {
            actorStaffUserId: ctx?.staff?.userId,
            canonicalNumber: order?.canonicalNumber || void 0,
            now,
            lockedOrder: order ? {
              id: order.id,
              canonicalNumber: order.canonicalNumber,
              commercialStatus: order.commercialStatus,
              status: order.status,
              totalDoors: input.totalDoors
            } : void 0
          });
        }
      });
    } catch (error) {
      if (error instanceof TRPCError16) throw error;
      if (error instanceof OrderDoorDomainError) {
        throw new TRPCError16({ code: error.code, message: error.message });
      }
      if (isUnlinkedOrderInsertError(error)) throw refusalError("missing");
      throw error;
    }
    return { success: true };
  }),
  // ── تحديث تقدم الأقسام ───────────────────────────────────
  updateProgress: adminProcedure.input(
    z18.object({
      id: z18.number(),
      deptTasks: z18.any(),
      progressPercent: z18.number().int().min(0).max(100),
      status: woStatusEnum
    })
  ).mutation(async ({ input }) => {
    await db.update(schema_exports.workOrders).set({
      deptTasks: input.deptTasks,
      progressPercent: input.progressPercent,
      status: input.status,
      updatedAt: Date.now()
    }).where(eq25(schema_exports.workOrders.id, input.id));
    return { success: true };
  }),
  // ── تحديث الحالة فقط ─────────────────────────────────────
  updateStatus: adminProcedure.input(z18.object({ id: z18.number(), status: woStatusEnum })).mutation(async ({ input }) => {
    await db.update(schema_exports.workOrders).set({ status: input.status, updatedAt: Date.now() }).where(eq25(schema_exports.workOrders.id, input.id));
    return { success: true };
  }),
  // ── إلغاء أمر التشغيل مع تسجيل السبب والقائم بالإلغاء ووقتها ────
  // ── طابور أرضية المصنع (الفرق الخمسة) ─────────────────────────
  floorQueue: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing"
  ]).input(
    z18.object({
      teamId: z18.enum([
        "all",
        "laminating",
        "cutting",
        "auto_line",
        "frame_architrave",
        "packing"
      ]).optional().default("all"),
      status: z18.enum(["all", "issued", "in_progress", "completed"]).optional().default("all"),
      search: z18.string().optional()
    }).optional()
  ).query(async ({ input, ctx }) => {
    const rows = await db.query.workOrders.findMany({
      where: ne3(schema_exports.workOrders.status, "cancelled"),
      orderBy: [desc15(schema_exports.workOrders.createdAt)]
    });
    const userRoles = ctx.staff.roles;
    const requestedTeam = input?.teamId ?? "all";
    const statusFilter = input?.status ?? "all";
    const searchQuery = input?.search?.trim().toLowerCase() ?? "";
    const ordersResult = [];
    for (const wo of rows) {
      if (searchQuery) {
        const matches = wo.woNumber.toLowerCase().includes(searchQuery) || wo.poNumber.toLowerCase().includes(searchQuery) || wo.distributorName.toLowerCase().includes(searchQuery);
        if (!matches) continue;
      }
      const tasksRaw = Array.isArray(wo.deptTasks) ? wo.deptTasks : [];
      if (tasksRaw.length === 0) continue;
      const allDeptTasks = tasksRaw.map((t2) => ({ deptId: t2.deptId, status: t2.status }));
      const matchedTasks = [];
      for (const t2 of tasksRaw) {
        const mappedTeam = mapDeptToTeam(t2.deptId);
        if (requestedTeam !== "all" && mappedTeam !== requestedTeam && t2.deptId !== requestedTeam) {
          continue;
        }
        if (statusFilter !== "all" && t2.status !== statusFilter) {
          continue;
        }
        const canAct = mayPerformTeamAction(userRoles, t2.deptId);
        matchedTasks.push({
          deptId: t2.deptId,
          teamId: mappedTeam,
          status: t2.status,
          quantity: t2.quantity ?? wo.totalDoors,
          completedQty: t2.completedQty ?? 0,
          unit: t2.unit ?? "\u0628\u0627\u0628",
          specs: t2.specs ?? "",
          assignedTo: t2.assignedTo ?? "",
          startDate: t2.startDate ?? wo.startDate,
          dueDate: t2.dueDate ?? wo.dueDate,
          notes: t2.notes ?? "",
          canAct
        });
      }
      if (matchedTasks.length > 0) {
        ordersResult.push({
          id: wo.id,
          orderId: wo.orderId,
          woNumber: wo.woNumber,
          poNumber: wo.poNumber,
          distributorName: wo.distributorName,
          distributorPhone: wo.distributorPhone,
          priority: wo.priority,
          status: wo.status,
          totalDoors: wo.totalDoors,
          progressPercent: wo.progressPercent,
          startDate: wo.startDate,
          dueDate: wo.dueDate,
          doors: Array.isArray(wo.doors) ? wo.doors : [],
          allDeptTasks,
          tasks: matchedTasks,
          createdAt: Number(wo.createdAt)
        });
      }
    }
    return { orders: ordersResult };
  }),
  // ── بدء مهمة فريق في أرضية المصنع ───────────────────────────
  startTask: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing"
  ]).input(
    z18.object({
      workOrderId: z18.number().int().positive(),
      deptId: z18.string().min(1)
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    if (!mayPerformTeamAction(ctx.staff.roles, input.deptId)) {
      throw new TRPCError16({
        code: "FORBIDDEN",
        message: "\u0644\u064A\u0633\u062A \u0644\u062F\u064A\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0628\u062F\u0621 \u0645\u0647\u0627\u0645 \u0647\u0630\u0627 \u0627\u0644\u0641\u0631\u064A\u0642"
      });
    }
    return await db.transaction(async (tx) => {
      const [wo] = await tx.select().from(schema_exports.workOrders).where(eq25(schema_exports.workOrders.id, input.workOrderId)).for("update").limit(1);
      if (!wo) {
        throw new TRPCError16({ code: "NOT_FOUND", message: "\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
      }
      if (wo.status === "cancelled") {
        throw new TRPCError16({ code: "CONFLICT", message: "\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u0645\u0644\u063A\u0649" });
      }
      const tasks = Array.isArray(wo.deptTasks) ? [...wo.deptTasks] : [];
      const taskIndex = tasks.findIndex((t2) => t2.deptId === input.deptId);
      if (taskIndex === -1) {
        throw new TRPCError16({ code: "NOT_FOUND", message: "\u0627\u0644\u0645\u0647\u0645\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644" });
      }
      const targetTask = { ...tasks[taskIndex] };
      if (targetTask.status === "completed") {
        throw new TRPCError16({
          code: "CONFLICT",
          message: "\u0627\u0644\u0645\u0647\u0645\u0629 \u0645\u0643\u062A\u0645\u0644\u0629 \u0628\u0627\u0644\u0641\u0639\u0644 \u0648\u0644\u0627 \u064A\u0645\u0643\u0646 \u0628\u062F\u0621 \u0627\u0644\u0639\u0645\u0644 \u0639\u0644\u064A\u0647\u0627 \u0645\u062C\u062F\u062F\u0627\u064B"
        });
      }
      if (targetTask.status === "cancelled") {
        throw new TRPCError16({ code: "CONFLICT", message: "\u0627\u0644\u0645\u0647\u0645\u0629 \u0645\u0644\u063A\u0627\u0629" });
      }
      const predecessor = evaluatePredecessors(targetTask.deptId, tasks);
      if (!predecessor.ok) {
        throw new TRPCError16({
          code: "PRECONDITION_FAILED",
          message: predecessor.reason
        });
      }
      targetTask.status = "in_progress";
      tasks[taskIndex] = targetTask;
      const completedCount = tasks.filter((t2) => t2.status === "completed").length;
      const inProgressCount = tasks.filter((t2) => t2.status === "in_progress").length;
      const progressPercent = Math.min(
        100,
        Math.round((completedCount + inProgressCount * 0.3) / tasks.length * 100)
      );
      const nextWoStatus = wo.status === "issued" || wo.status === "draft" ? "in_progress" : wo.status;
      await tx.update(schema_exports.workOrders).set({
        deptTasks: tasks,
        progressPercent,
        status: nextWoStatus,
        updatedAt: Date.now()
      }).where(eq25(schema_exports.workOrders.id, input.workOrderId));
      return { success: true, status: "in_progress", progressPercent };
    });
  }),
  // ── إتمام مهمة فريق في أرضية المصنع ─────────────────────────
  completeTask: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing"
  ]).input(
    z18.object({
      workOrderId: z18.number().int().positive(),
      deptId: z18.string().min(1),
      completedQty: z18.number().int().min(0).optional(),
      notes: z18.string().optional()
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    if (!mayPerformTeamAction(ctx.staff.roles, input.deptId)) {
      throw new TRPCError16({
        code: "FORBIDDEN",
        message: "\u0644\u064A\u0633\u062A \u0644\u062F\u064A\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0625\u062A\u0645\u0627\u0645 \u0645\u0647\u0627\u0645 \u0647\u0630\u0627 \u0627\u0644\u0641\u0631\u064A\u0642"
      });
    }
    return await db.transaction(async (tx) => {
      const [wo] = await tx.select().from(schema_exports.workOrders).where(eq25(schema_exports.workOrders.id, input.workOrderId)).for("update").limit(1);
      if (!wo) {
        throw new TRPCError16({ code: "NOT_FOUND", message: "\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
      }
      if (wo.status === "cancelled") {
        throw new TRPCError16({ code: "CONFLICT", message: "\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u0645\u0644\u063A\u0649" });
      }
      const tasks = Array.isArray(wo.deptTasks) ? [...wo.deptTasks] : [];
      const taskIndex = tasks.findIndex((t2) => t2.deptId === input.deptId);
      if (taskIndex === -1) {
        throw new TRPCError16({ code: "NOT_FOUND", message: "\u0627\u0644\u0645\u0647\u0645\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644" });
      }
      const targetTask = { ...tasks[taskIndex] };
      if (targetTask.status === "completed") {
        throw new TRPCError16({ code: "CONFLICT", message: "\u0627\u0644\u0645\u0647\u0645\u0629 \u0645\u0643\u062A\u0645\u0644\u0629 \u0628\u0627\u0644\u0641\u0639\u0644" });
      }
      if (targetTask.status === "cancelled") {
        throw new TRPCError16({ code: "CONFLICT", message: "\u0627\u0644\u0645\u0647\u0645\u0629 \u0645\u0644\u063A\u0627\u0629" });
      }
      const predecessor = evaluatePredecessors(targetTask.deptId, tasks);
      if (!predecessor.ok) {
        throw new TRPCError16({
          code: "PRECONDITION_FAILED",
          message: predecessor.reason
        });
      }
      targetTask.status = "completed";
      targetTask.completedQty = input.completedQty ?? targetTask.quantity ?? wo.totalDoors;
      if (input.notes && input.notes.trim()) {
        targetTask.notes = targetTask.notes ? `${targetTask.notes} | ${input.notes.trim()}` : input.notes.trim();
      }
      tasks[taskIndex] = targetTask;
      const completedCount = tasks.filter((t2) => t2.status === "completed").length;
      const allCompleted = completedCount === tasks.length;
      const progressPercent = allCompleted ? 100 : Math.round(completedCount / tasks.length * 100);
      const nextWoStatus = allCompleted ? "completed" : "in_progress";
      await tx.update(schema_exports.workOrders).set({
        deptTasks: tasks,
        progressPercent,
        status: nextWoStatus,
        updatedAt: Date.now()
      }).where(eq25(schema_exports.workOrders.id, input.workOrderId));
      return { success: true, status: "completed", progressPercent, allCompleted };
    });
  }),
  cancel: adminProcedure.input(
    z18.object({
      id: z18.number(),
      cancelReason: z18.string().min(1, "\u0633\u0628\u0628 \u0627\u0644\u0625\u0644\u063A\u0627\u0621 \u0645\u0637\u0644\u0648\u0628"),
      cancelledBy: z18.string().min(1, "\u0627\u0633\u0645 \u0627\u0644\u0642\u0627\u0626\u0645 \u0628\u0627\u0644\u0625\u0644\u063A\u0627\u0621 \u0645\u0637\u0644\u0648\u0628")
    })
  ).mutation(async ({ input }) => {
    await db.update(schema_exports.workOrders).set({
      status: "cancelled",
      cancelReason: input.cancelReason,
      cancelledBy: input.cancelledBy,
      cancelledAt: Date.now(),
      updatedAt: Date.now()
    }).where(eq25(schema_exports.workOrders.id, input.id));
    return { success: true };
  }),
  // Demonstration rows are refused. There is no verifiable demo-order marker,
  // so this procedure must not read or write customer orders.
  seed: adminProcedure.input(
    z18.object({
      testOrderId: z18.number().int().positive()
    }).strict().optional()
  ).mutation(() => {
    if (process.env.NODE_ENV === "production") {
      throw new TRPCError16({
        code: "FORBIDDEN",
        message: "\u0628\u0630\u0631 \u0623\u0648\u0627\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D \u0641\u064A \u0628\u064A\u0626\u0629 \u0627\u0644\u0625\u0646\u062A\u0627\u062C"
      });
    }
    throw new TRPCError16({
      code: "PRECONDITION_FAILED",
      message: DEMO_WORK_ORDER_SEED_DISABLED
    });
  })
});

// server/decisionLog.router.ts
import { z as z19 } from "zod/v4";
import { desc as desc16, eq as eq26 } from "drizzle-orm";
var decisionEnum = z19.enum(["approved", "rejected", "revision_requested"]);
var decisionLogRouter = router({
  // ── جلب كل سجلات القرارات ─────────────────────────────────
  list: adminProcedure.query(async () => {
    return db.query.decisionLog.findMany({
      orderBy: [desc16(schema_exports.decisionLog.createdAt)]
    });
  }),
  // ── إضافة سجل قرار جديد ──────────────────────────────────
  add: adminProcedure.input(
    z19.object({
      orderNumber: z19.string().min(1),
      distributor: z19.string().min(1),
      company: z19.string().min(1),
      city: z19.string().default(""),
      orderTotal: z19.number().int().min(0),
      decision: decisionEnum,
      reason: z19.string().optional(),
      decidedBy: z19.string().min(1),
      decidedAt: z19.string().min(1),
      responseTime: z19.number().int().min(0),
      items: z19.any(),
      notified: z19.boolean().default(false),
      followUp: z19.string().optional()
    })
  ).mutation(async ({ input }) => {
    const now = Date.now();
    await db.insert(schema_exports.decisionLog).values({
      orderNumber: input.orderNumber,
      distributor: input.distributor,
      company: input.company,
      city: input.city,
      orderTotal: input.orderTotal,
      decision: input.decision,
      reason: input.reason ?? null,
      decidedBy: input.decidedBy,
      decidedAt: input.decidedAt,
      responseTime: input.responseTime,
      items: input.items ?? [],
      notified: input.notified,
      followUp: input.followUp ?? null,
      createdAt: now,
      updatedAt: now
    });
    return { success: true };
  }),
  // ── تحديث حقل الإشعار ────────────────────────────────────
  markNotified: adminProcedure.input(z19.object({ id: z19.number() })).mutation(async ({ input }) => {
    await db.update(schema_exports.decisionLog).set({ notified: true, updatedAt: Date.now() }).where(eq26(schema_exports.decisionLog.id, input.id));
    return { success: true };
  }),
  // ── بيانات تجريبية ───────────────────────────────────────
  seed: adminProcedure.mutation(async () => {
    const now = Date.now();
    const samples = [
      {
        orderNumber: "SND-2026-0091",
        distributor: "\u0623\u062D\u0645\u062F \u0627\u0644\u0632\u0647\u0631\u0627\u0646\u064A",
        company: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0646\u062E\u0628\u0629",
        city: "\u0627\u0644\u0631\u064A\u0627\u0636",
        orderTotal: 19100,
        decision: "approved",
        decidedBy: "\u0645\u062D\u0645\u062F \u0627\u0644\u0639\u062A\u064A\u0628\u064A (\u0627\u0644\u0645\u062F\u064A\u0631 \u0627\u0644\u0639\u0627\u0645)",
        decidedAt: "2026-04-28 09:22",
        responseTime: 8,
        items: [
          { name: "\u0628\u0627\u0628 \u062E\u0634\u0628\u064A \u0643\u0644\u0627\u0633\u064A\u0643\u064A", qty: 4 },
          { name: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0639\u0635\u0631\u064A", qty: 3 }
        ],
        notified: true
      },
      {
        orderNumber: "SND-2026-0090",
        distributor: "\u0645\u062D\u0645\u062F \u0627\u0644\u0639\u0645\u0631\u064A",
        company: "\u0645\u0624\u0633\u0633\u0629 \u0627\u0644\u0628\u0646\u0627\u0621 \u0627\u0644\u062D\u062F\u064A\u062B",
        city: "\u062C\u062F\u0629",
        orderTotal: 9600,
        decision: "revision_requested",
        reason: "\u064A\u0631\u062C\u0649 \u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0644\u0648\u0646 \u0642\u0628\u0644 \u0628\u062F\u0621 \u0627\u0644\u0625\u0646\u062A\u0627\u062C",
        decidedBy: "\u0645\u062D\u0645\u062F \u0627\u0644\u0639\u062A\u064A\u0628\u064A (\u0627\u0644\u0645\u062F\u064A\u0631 \u0627\u0644\u0639\u0627\u0645)",
        decidedAt: "2026-04-28 08:55",
        responseTime: 13,
        items: [{ name: "\u0628\u0627\u0628 \u062E\u0627\u0631\u062C\u064A \u0641\u0627\u062E\u0631", qty: 2 }],
        notified: true,
        followUp: "\u0623\u0643\u062F \u0627\u0644\u0645\u0648\u0632\u0639 \u0627\u0644\u0644\u0648\u0646 \u2014 \u062A\u0645 \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629 \u0644\u0627\u062D\u0642\u0627\u064B"
      },
      {
        orderNumber: "SND-2026-0086",
        distributor: "\u0646\u0648\u0631\u0629 \u0627\u0644\u0634\u0647\u0631\u064A",
        company: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u062A\u0637\u0648\u064A\u0631 \u0627\u0644\u0639\u0642\u0627\u0631\u064A",
        city: "\u0627\u0644\u0631\u064A\u0627\u0636",
        orderTotal: 34500,
        decision: "approved",
        decidedBy: "\u0633\u0627\u0631\u0629 \u0627\u0644\u0642\u062D\u0637\u0627\u0646\u064A (\u0645\u062F\u064A\u0631 \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A)",
        decidedAt: "2026-04-27 14:10",
        responseTime: 22,
        items: [
          { name: "\u0628\u0627\u0628 \u062E\u0634\u0628\u064A \u0643\u0644\u0627\u0633\u064A\u0643\u064A", qty: 10 },
          { name: "\u0628\u0627\u0628 \u062E\u0627\u0631\u062C\u064A \u0641\u0627\u062E\u0631", qty: 1 }
        ],
        notified: true
      },
      {
        orderNumber: "SND-2026-0085",
        distributor: "\u062E\u0627\u0644\u062F \u0627\u0644\u063A\u0627\u0645\u062F\u064A",
        company: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0625\u0639\u0645\u0627\u0631",
        city: "\u0627\u0644\u062F\u0645\u0627\u0645",
        orderTotal: 8400,
        decision: "rejected",
        reason: "\u0627\u0644\u0637\u0627\u0642\u0629 \u0627\u0644\u0625\u0646\u062A\u0627\u062C\u064A\u0629 \u0645\u0645\u062A\u0644\u0626\u0629 \u0644\u0647\u0630\u0647 \u0627\u0644\u0641\u062A\u0631\u0629",
        decidedBy: "\u0645\u062D\u0645\u062F \u0627\u0644\u0639\u062A\u064A\u0628\u064A (\u0627\u0644\u0645\u062F\u064A\u0631 \u0627\u0644\u0639\u0627\u0645)",
        decidedAt: "2026-04-27 11:30",
        responseTime: 45,
        items: [{ name: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0639\u0635\u0631\u064A", qty: 4 }],
        notified: true
      },
      {
        orderNumber: "SND-2026-0084",
        distributor: "\u0641\u0647\u062F \u0627\u0644\u0642\u062D\u0637\u0627\u0646\u064A",
        company: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0641\u064A\u0635\u0644",
        city: "\u0645\u0643\u0629",
        orderTotal: 25600,
        decision: "approved",
        decidedBy: "\u0633\u0627\u0631\u0629 \u0627\u0644\u0642\u062D\u0637\u0627\u0646\u064A (\u0645\u062F\u064A\u0631 \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A)",
        decidedAt: "2026-04-26 16:45",
        responseTime: 5,
        items: [{ name: "\u0628\u0627\u0628 \u062E\u0634\u0628\u064A \u0643\u0644\u0627\u0633\u064A\u0643\u064A", qty: 8 }],
        notified: true
      },
      {
        orderNumber: "SND-2026-0083",
        distributor: "\u0633\u0639\u062F \u0627\u0644\u0645\u0627\u0644\u0643\u064A",
        company: "\u0634\u0631\u0643\u0629 \u062A\u0637\u0648\u064A\u0631 \u0627\u0644\u062E\u0644\u064A\u062C",
        city: "\u0623\u0628\u0647\u0627",
        orderTotal: 12e3,
        decision: "revision_requested",
        reason: "\u064A\u0631\u062C\u0649 \u0625\u0631\u0641\u0627\u0642 \u0645\u062E\u0637\u0637 \u0627\u0644\u0645\u0634\u0631\u0648\u0639",
        decidedBy: "\u0645\u062D\u0645\u062F \u0627\u0644\u0639\u062A\u064A\u0628\u064A (\u0627\u0644\u0645\u062F\u064A\u0631 \u0627\u0644\u0639\u0627\u0645)",
        decidedAt: "2026-04-26 09:00",
        responseTime: 30,
        items: [
          { name: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0627\u0642\u062A\u0635\u0627\u062F\u064A", qty: 6 },
          { name: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0639\u0635\u0631\u064A", qty: 2 }
        ],
        notified: true,
        followUp: "\u0644\u0645 \u064A\u0631\u062F \u0627\u0644\u0645\u0648\u0632\u0639 \u0628\u0639\u062F"
      },
      {
        orderNumber: "SND-2026-0082",
        distributor: "\u0639\u0628\u062F\u0627\u0644\u0644\u0647 \u0627\u0644\u0632\u0647\u0631\u0627\u0646\u064A",
        company: "\u0645\u0624\u0633\u0633\u0629 \u0627\u0644\u0648\u0641\u0627\u0621",
        city: "\u0627\u0644\u0631\u064A\u0627\u0636",
        orderTotal: 6300,
        decision: "rejected",
        reason: "\u062A\u0623\u062E\u0631 \u0627\u0644\u0645\u0648\u0632\u0639 \u0641\u064A \u0633\u062F\u0627\u062F \u0645\u0633\u062A\u062D\u0642\u0627\u062A \u0633\u0627\u0628\u0642\u0629",
        decidedBy: "\u0645\u062D\u0645\u062F \u0627\u0644\u0639\u062A\u064A\u0628\u064A (\u0627\u0644\u0645\u062F\u064A\u0631 \u0627\u0644\u0639\u0627\u0645)",
        decidedAt: "2026-04-25 13:20",
        responseTime: 60,
        items: [{ name: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0627\u0642\u062A\u0635\u0627\u062F\u064A", qty: 3 }],
        notified: true
      },
      {
        orderNumber: "SND-2026-0081",
        distributor: "\u0631\u064A\u0645 \u0627\u0644\u0639\u0646\u0632\u064A",
        company: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0631\u064A\u0645 \u0644\u0644\u062F\u064A\u0643\u0648\u0631",
        city: "\u062C\u062F\u0629",
        orderTotal: 18900,
        decision: "approved",
        decidedBy: "\u0633\u0627\u0631\u0629 \u0627\u0644\u0642\u062D\u0637\u0627\u0646\u064A (\u0645\u062F\u064A\u0631 \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A)",
        decidedAt: "2026-04-25 10:05",
        responseTime: 12,
        items: [
          { name: "\u0628\u0627\u0628 \u062E\u0634\u0628\u064A \u0643\u0644\u0627\u0633\u064A\u0643\u064A", qty: 5 },
          { name: "\u0628\u0627\u0628 \u062E\u0627\u0631\u062C\u064A \u0641\u0627\u062E\u0631", qty: 1 }
        ],
        notified: true
      },
      {
        orderNumber: "SND-2026-0080",
        distributor: "\u062A\u0631\u0643\u064A \u0627\u0644\u062D\u0631\u0628\u064A",
        company: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u062D\u0631\u0628\u064A",
        city: "\u0627\u0644\u0637\u0627\u0626\u0641",
        orderTotal: 7200,
        decision: "approved",
        decidedBy: "\u0645\u062D\u0645\u062F \u0627\u0644\u0639\u062A\u064A\u0628\u064A (\u0627\u0644\u0645\u062F\u064A\u0631 \u0627\u0644\u0639\u0627\u0645)",
        decidedAt: "2026-04-24 15:30",
        responseTime: 18,
        items: [{ name: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0639\u0635\u0631\u064A", qty: 3 }],
        notified: true
      },
      {
        orderNumber: "SND-2026-0079",
        distributor: "\u0645\u0646\u0649 \u0627\u0644\u0634\u0645\u0631\u064A",
        company: "\u0645\u0624\u0633\u0633\u0629 \u0627\u0644\u0634\u0645\u0631\u064A",
        city: "\u062D\u0627\u0626\u0644",
        orderTotal: 4800,
        decision: "rejected",
        reason: "\u0627\u0644\u0645\u0642\u0627\u0633\u0627\u062A \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u0629",
        decidedBy: "\u0633\u0627\u0631\u0629 \u0627\u0644\u0642\u062D\u0637\u0627\u0646\u064A (\u0645\u062F\u064A\u0631 \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A)",
        decidedAt: "2026-04-24 11:00",
        responseTime: 25,
        items: [{ name: "\u0628\u0627\u0628 \u062E\u0627\u0631\u062C\u064A \u0641\u0627\u062E\u0631", qty: 1 }],
        notified: true
      }
    ];
    for (const r of samples) {
      await db.insert(schema_exports.decisionLog).values({
        orderNumber: r.orderNumber,
        distributor: r.distributor,
        company: r.company,
        city: r.city,
        orderTotal: r.orderTotal,
        decision: r.decision,
        reason: r.reason ?? null,
        decidedBy: r.decidedBy,
        decidedAt: r.decidedAt,
        responseTime: r.responseTime,
        items: r.items,
        notified: r.notified,
        followUp: r.followUp ?? null,
        createdAt: now,
        updatedAt: now
      });
    }
    return { success: true };
  })
});

// server/postOrderReview.router.ts
import { z as z20 } from "zod/v4";
import { eq as eq27, desc as desc17 } from "drizzle-orm";
import { TRPCError as TRPCError17 } from "@trpc/server";
var porStatusEnum = z20.enum(["pending_review", "reviewed", "closed"]);
var postOrderReviewRouter = router({
  // ── جلب كل المراجعات ─────────────────────────────────────
  list: adminProcedure.query(async () => {
    return db.query.postOrderReviews.findMany({
      orderBy: [desc17(schema_exports.postOrderReviews.createdAt)]
    });
  }),
  // ── تحديث حالة المراجعة ──────────────────────────────────
  updateStatus: adminProcedure.input(z20.object({ id: z20.number(), status: porStatusEnum })).mutation(async ({ input }) => {
    await db.update(schema_exports.postOrderReviews).set({ status: input.status, updatedAt: Date.now() }).where(eq27(schema_exports.postOrderReviews.id, input.id));
    return { success: true };
  }),
  // ── إضافة مقترح تحسين ────────────────────────────────────
  addImprovement: adminProcedure.input(z20.object({ id: z20.number(), improvement: z20.string().min(1) })).mutation(async ({ input }) => {
    const existing = await db.query.postOrderReviews.findFirst({
      where: eq27(schema_exports.postOrderReviews.id, input.id)
    });
    if (!existing) throw new TRPCError17({ code: "NOT_FOUND" });
    const current = Array.isArray(existing.improvements) ? existing.improvements : [];
    await db.update(schema_exports.postOrderReviews).set({
      improvements: [...current, input.improvement],
      updatedAt: Date.now()
    }).where(eq27(schema_exports.postOrderReviews.id, input.id));
    return { success: true };
  }),
  // ── بيانات تجريبية ───────────────────────────────────────
  seed: adminProcedure.mutation(async () => {
    const now = Date.now();
    const samples = [
      {
        orderNumber: "ORD-2026-0457",
        distributorName: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0623\u0645\u0644 \u0627\u0644\u0639\u0642\u0627\u0631\u064A\u0629",
        totalDoors: 80,
        completedAt: "2026-05-20",
        plannedDays: 12,
        actualDays: 11,
        clientRating: 5,
        clientFeedback: "\u0645\u0645\u062A\u0627\u0632 \u062C\u062F\u0627\u064B\u060C \u0627\u0644\u0623\u0628\u0648\u0627\u0628 \u0648\u0635\u0644\u062A \u0641\u064A \u0627\u0644\u0648\u0642\u062A \u0627\u0644\u0645\u062D\u062F\u062F \u0648\u0628\u062C\u0648\u062F\u0629 \u0639\u0627\u0644\u064A\u0629",
        errors: [],
        improvements: ["\u062A\u062D\u0633\u064A\u0646 \u062A\u0633\u0645\u064A\u0629 \u0627\u0644\u0637\u0631\u0648\u062F \u0628\u0634\u0643\u0644 \u0623\u0648\u0636\u062D"],
        status: "reviewed"
      },
      {
        orderNumber: "ORD-2026-0453",
        distributorName: "\u0645\u062C\u0645\u0648\u0639\u0629 \u0627\u0644\u0631\u0627\u0634\u062F \u0627\u0644\u0639\u0642\u0627\u0631\u064A\u0629",
        totalDoors: 120,
        completedAt: "2026-05-18",
        plannedDays: 14,
        actualDays: 17,
        clientRating: 3,
        clientFeedback: "\u0627\u0644\u062A\u0623\u062E\u064A\u0631 \u0641\u064A \u0627\u0644\u062A\u0633\u0644\u064A\u0645 \u0623\u062B\u0651\u0631 \u0639\u0644\u0649 \u062C\u062F\u0648\u0644 \u0627\u0644\u0645\u0634\u0631\u0648\u0639",
        errors: [
          {
            category: "\u062A\u062E\u0637\u064A\u0637 \u0627\u0644\u0625\u0646\u062A\u0627\u062C",
            description: "\u062A\u0623\u062E\u0631 3 \u0623\u064A\u0627\u0645 \u0628\u0633\u0628\u0628 \u0646\u0642\u0635 \u0641\u064A \u0645\u0627\u062F\u0629 \u0627\u0644\u062D\u0627\u0641\u0629 ABS",
            severity: "high"
          },
          {
            category: "\u0641\u062D\u0635 \u0627\u0644\u062C\u0648\u062F\u0629",
            description: "\u0625\u0639\u0627\u062F\u0629 \u062A\u0635\u0646\u064A\u0639 4 \u0623\u0628\u0648\u0627\u0628 \u0628\u0633\u0628\u0628 \u0639\u064A\u0648\u0628 \u0641\u064A \u0627\u0644\u0637\u0644\u0627\u0621",
            severity: "medium"
          }
        ],
        improvements: [
          "\u062A\u0623\u0645\u064A\u0646 \u0645\u062E\u0632\u0648\u0646 \u0627\u062D\u062A\u064A\u0627\u0637\u064A \u0645\u0646 \u0627\u0644\u062D\u0648\u0627\u0641",
          "\u062A\u0639\u0632\u064A\u0632 \u0641\u062D\u0635 \u0627\u0644\u062C\u0648\u062F\u0629 \u0641\u064A \u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0625\u0646\u062A\u0627\u062C"
        ],
        status: "pending_review"
      },
      {
        orderNumber: "ORD-2026-0449",
        distributorName: "\u0634\u0631\u0643\u0629 \u0627\u0644\u0645\u062F\u0627\u0631 \u0644\u0644\u062A\u0637\u0648\u064A\u0631",
        totalDoors: 36,
        completedAt: "2026-05-12",
        plannedDays: 8,
        actualDays: 8,
        clientRating: 4,
        clientFeedback: "\u062C\u064A\u062F\u060C \u0644\u0643\u0646 \u0628\u0639\u0636 \u0627\u0644\u0623\u0628\u0648\u0627\u0628 \u0643\u0627\u0646\u062A \u062A\u062D\u062A\u0627\u062C \u0636\u0628\u0637 \u0641\u064A \u0627\u0644\u0645\u0641\u0635\u0644\u0627\u062A",
        errors: [
          {
            category: "\u062A\u062C\u0645\u064A\u0639",
            description: "\u0636\u0628\u0637 \u0627\u0644\u0645\u0641\u0635\u0644\u0627\u062A \u063A\u064A\u0631 \u062F\u0642\u064A\u0642 \u0641\u064A 3 \u0623\u0628\u0648\u0627\u0628",
            severity: "low"
          }
        ],
        improvements: ["\u0645\u0631\u0627\u062C\u0639\u0629 \u0645\u0639\u0627\u064A\u064A\u0631 \u0636\u0628\u0637 \u0627\u0644\u0645\u0641\u0635\u0644\u0627\u062A \u0641\u064A \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0646\u0647\u0627\u0626\u064A"],
        status: "closed"
      }
    ];
    for (const r of samples) {
      await db.insert(schema_exports.postOrderReviews).values({
        orderNumber: r.orderNumber,
        distributorName: r.distributorName,
        totalDoors: r.totalDoors,
        completedAt: r.completedAt,
        plannedDays: r.plannedDays,
        actualDays: r.actualDays,
        clientRating: r.clientRating,
        clientFeedback: r.clientFeedback,
        errors: r.errors,
        improvements: r.improvements,
        status: r.status,
        createdAt: now,
        updatedAt: now
      });
    }
    return { success: true };
  })
});

// server/dailySummary.router.ts
import { z as z21 } from "zod/v4";
import { eq as eq28, desc as desc18 } from "drizzle-orm";
var DEFAULT_SCHEDULE = {
  sendTime: "20:00",
  activeDays: ["sun", "mon", "tue", "wed", "thu"],
  enabledSections: ["orders", "decisions", "production", "complaints"]
};
var dailySummaryRouter = router({
  // ─── Recipients ──────────────────────────────────────────────────────────────
  getRecipients: adminProcedure.query(async () => {
    return db.query.summaryRecipients.findMany({
      orderBy: [desc18(schema_exports.summaryRecipients.createdAt)]
    });
  }),
  addRecipient: adminProcedure.input(
    z21.object({
      name: z21.string().min(1),
      role: z21.string().default(""),
      phone: z21.string().default(""),
      email: z21.string().default(""),
      channels: z21.array(z21.enum(["whatsapp", "email"]))
    })
  ).mutation(async ({ input }) => {
    const now = Date.now();
    await db.insert(schema_exports.summaryRecipients).values({
      name: input.name,
      role: input.role,
      phone: input.phone,
      email: input.email,
      channels: input.channels,
      active: true,
      createdAt: now,
      updatedAt: now
    });
    return { success: true };
  }),
  toggleRecipient: adminProcedure.input(z21.object({ id: z21.number().int(), active: z21.boolean() })).mutation(async ({ input }) => {
    await db.update(schema_exports.summaryRecipients).set({ active: input.active, updatedAt: Date.now() }).where(eq28(schema_exports.summaryRecipients.id, input.id));
    return { success: true };
  }),
  deleteRecipient: adminProcedure.input(z21.object({ id: z21.number().int() })).mutation(async ({ input }) => {
    await db.delete(schema_exports.summaryRecipients).where(eq28(schema_exports.summaryRecipients.id, input.id));
    return { success: true };
  }),
  // ─── Schedule ─────────────────────────────────────────────────────────────────
  getSchedule: adminProcedure.query(async () => {
    const row = await db.query.summarySchedule.findFirst();
    if (!row) return DEFAULT_SCHEDULE;
    return {
      sendTime: row.sendTime,
      activeDays: Array.isArray(row.activeDays) ? row.activeDays : DEFAULT_SCHEDULE.activeDays,
      enabledSections: Array.isArray(row.enabledSections) ? row.enabledSections : DEFAULT_SCHEDULE.enabledSections
    };
  }),
  saveSchedule: adminProcedure.input(
    z21.object({
      sendTime: z21.string().regex(/^\d{2}:\d{2}$/),
      activeDays: z21.array(z21.string()),
      enabledSections: z21.array(z21.string())
    })
  ).mutation(async ({ input }) => {
    const now = Date.now();
    const existing = await db.query.summarySchedule.findFirst();
    if (existing) {
      await db.update(schema_exports.summarySchedule).set({
        sendTime: input.sendTime,
        activeDays: input.activeDays,
        enabledSections: input.enabledSections,
        updatedAt: now
      }).where(eq28(schema_exports.summarySchedule.id, existing.id));
    } else {
      await db.insert(schema_exports.summarySchedule).values({
        sendTime: input.sendTime,
        activeDays: input.activeDays,
        enabledSections: input.enabledSections,
        updatedAt: now
      });
    }
    return { success: true };
  }),
  // ─── Send History ─────────────────────────────────────────────────────────────
  getHistory: adminProcedure.query(async () => {
    return db.query.summarySendHistory.findMany({
      orderBy: [desc18(schema_exports.summarySendHistory.sentAt)],
      limit: 10
    });
  }),
  recordSend: adminProcedure.input(
    z21.object({
      recipientsCount: z21.number().int(),
      channels: z21.string(),
      status: z21.enum(["success", "partial", "skipped", "failed"]),
      snapshotStats: z21.record(z21.string(), z21.unknown()).optional()
    })
  ).mutation(async ({ input }) => {
    const now = Date.now();
    await db.insert(schema_exports.summarySendHistory).values({
      sentAt: now,
      recipientsCount: input.recipientsCount,
      channels: input.channels,
      status: input.status,
      snapshotStats: input.snapshotStats ?? null,
      createdAt: now
    });
    return { success: true };
  }),
  // ─── Today's Stats ─────────────────────────────────────────────────────────────
  getTodayStats: adminProcedure.query(async () => {
    const now = Date.now();
    const riyadhDate = new Date(now + 3 * 36e5);
    const todayStr = riyadhDate.toISOString().slice(0, 10);
    const todayStartMs = (/* @__PURE__ */ new Date(todayStr + "T00:00:00+03:00")).getTime();
    const [
      doorOrderRows,
      decisionRows,
      workOrderRows,
      complaintRows,
      distOrderRows
    ] = await Promise.all([
      db.query.doorOrders.findMany({
        columns: { status: true, totalPrice: true, createdAt: true }
      }),
      db.query.decisionLog.findMany({
        columns: { decision: true, responseTime: true, createdAt: true }
      }),
      db.query.workOrders.findMany({
        columns: { status: true, progressPercent: true }
      }),
      db.query.complaints.findMany({
        columns: { status: true, resolvedAt: true, createdAt: true }
      }),
      db.query.distributorOrders.findMany({
        columns: { totalAmount: true, createdAt: true }
      })
    ]);
    const todayDoorOrders = doorOrderRows.filter(
      (o) => o.createdAt >= todayStartMs
    );
    const newOrders = todayDoorOrders.filter((o) => o.status === "new").length;
    const pendingOrders = doorOrderRows.filter(
      (o) => o.status === "new" || o.status === "reviewing"
    ).length;
    const todayDecisions = decisionRows.filter(
      (d) => d.createdAt >= todayStartMs
    );
    const approvedOrders = todayDecisions.filter(
      (d) => d.decision === "approved"
    ).length;
    const rejectedOrders = todayDecisions.filter(
      (d) => d.decision === "rejected"
    ).length;
    const totalDecisions = todayDecisions.length;
    const avgResponseMin = totalDecisions > 0 ? Math.round(
      todayDecisions.reduce((s, d) => s + d.responseTime, 0) / totalDecisions
    ) : 0;
    const inProgressWorkOrders = workOrderRows.filter(
      (w) => w.status === "in_progress"
    );
    const activeStages = inProgressWorkOrders.length;
    const productionRate = inProgressWorkOrders.length > 0 ? Math.round(
      inProgressWorkOrders.reduce((s, w) => s + w.progressPercent, 0) / inProgressWorkOrders.length
    ) : workOrderRows.length > 0 ? Math.round(
      workOrderRows.reduce((s, w) => s + w.progressPercent, 0) / workOrderRows.length
    ) : 0;
    const openComplaints = complaintRows.filter(
      (c) => c.status === "open" || c.status === "under_review"
    ).length;
    const resolvedComplaints = complaintRows.filter(
      (c) => c.resolvedAt != null && c.resolvedAt >= todayStartMs
    ).length;
    const dailyRevenue = Math.round(
      distOrderRows.filter((o) => o.createdAt >= todayStartMs).reduce((s, o) => s + (o.totalAmount ?? 0), 0)
    );
    return {
      newOrders,
      approvedOrders,
      rejectedOrders,
      pendingOrders,
      totalDecisions,
      avgResponseMin,
      productionRate,
      activeStages,
      openComplaints,
      resolvedComplaints,
      dailyRevenue
    };
  })
});

// server/accounting.router.ts
import { z as z22 } from "zod/v4";
import { eq as eq29, desc as desc19, gte, lte, and as and20, sql as sql6 } from "drizzle-orm";
var fromHalala2 = (h) => (h / 100).toFixed(2);
var toHalala2 = (r) => Math.round(r * 100);
function formatEntryNumber(counter, year) {
  return `JE-${year}-${String(counter).padStart(6, "0")}`;
}
var DEFAULT_ACCOUNTS = [
  // ── الأصول ───────────────────────────────────────────────────────────────
  {
    code: "1000",
    name: "\u0627\u0644\u0623\u0635\u0648\u0644",
    nameEn: "Assets",
    type: "asset",
    normalBalance: "debit",
    parentCode: null,
    isSystem: true
  },
  {
    code: "1100",
    name: "\u0627\u0644\u0623\u0635\u0648\u0644 \u0627\u0644\u0645\u062A\u062F\u0627\u0648\u0644\u0629",
    nameEn: "Current Assets",
    type: "asset",
    normalBalance: "debit",
    parentCode: "1000",
    isSystem: true
  },
  {
    code: "1110",
    name: "\u0627\u0644\u0646\u0642\u062F \u0648\u0627\u0644\u0628\u0646\u0643",
    nameEn: "Cash & Bank",
    type: "asset",
    normalBalance: "debit",
    parentCode: "1100",
    isSystem: true
  },
  {
    code: "1120",
    name: "\u0627\u0644\u0630\u0645\u0645 \u0627\u0644\u0645\u062F\u064A\u0646\u0629 \u2014 \u0627\u0644\u0639\u0645\u0644\u0627\u0621",
    nameEn: "Accounts Receivable",
    type: "asset",
    normalBalance: "debit",
    parentCode: "1100",
    isSystem: true
  },
  {
    code: "1130",
    name: "\u0627\u0644\u0645\u062E\u0632\u0648\u0646",
    nameEn: "Inventory",
    type: "asset",
    normalBalance: "debit",
    parentCode: "1100",
    isSystem: false
  },
  {
    code: "1200",
    name: "\u0627\u0644\u0623\u0635\u0648\u0644 \u0627\u0644\u062B\u0627\u0628\u062A\u0629",
    nameEn: "Fixed Assets",
    type: "asset",
    normalBalance: "debit",
    parentCode: "1000",
    isSystem: false
  },
  {
    code: "1210",
    name: "\u0627\u0644\u0622\u0644\u0627\u062A \u0648\u0627\u0644\u0645\u0639\u062F\u0627\u062A",
    nameEn: "Machinery & Equipment",
    type: "asset",
    normalBalance: "debit",
    parentCode: "1200",
    isSystem: false
  },
  {
    code: "1220",
    name: "\u0645\u062C\u0645\u0639 \u0627\u0644\u0625\u0647\u0644\u0627\u0643",
    nameEn: "Accumulated Depreciation",
    type: "asset",
    normalBalance: "credit",
    parentCode: "1200",
    isSystem: false
  },
  // ── الخصوم ───────────────────────────────────────────────────────────────
  {
    code: "2000",
    name: "\u0627\u0644\u062E\u0635\u0648\u0645",
    nameEn: "Liabilities",
    type: "liability",
    normalBalance: "credit",
    parentCode: null,
    isSystem: true
  },
  {
    code: "2100",
    name: "\u0627\u0644\u062E\u0635\u0648\u0645 \u0627\u0644\u0645\u062A\u062F\u0627\u0648\u0644\u0629",
    nameEn: "Current Liabilities",
    type: "liability",
    normalBalance: "credit",
    parentCode: "2000",
    isSystem: true
  },
  {
    code: "2110",
    name: "\u0627\u0644\u0630\u0645\u0645 \u0627\u0644\u062F\u0627\u0626\u0646\u0629 \u2014 \u0627\u0644\u0645\u0648\u0631\u062F\u0648\u0646",
    nameEn: "Accounts Payable",
    type: "liability",
    normalBalance: "credit",
    parentCode: "2100",
    isSystem: false
  },
  {
    code: "2120",
    name: "\u0636\u0631\u064A\u0628\u0629 \u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u0636\u0627\u0641\u0629 \u0627\u0644\u0645\u0633\u062A\u062D\u0642\u0629",
    nameEn: "VAT Payable",
    type: "liability",
    normalBalance: "credit",
    parentCode: "2100",
    isSystem: true
  },
  // ── حقوق الملكية ──────────────────────────────────────────────────────────
  {
    code: "3000",
    name: "\u062D\u0642\u0648\u0642 \u0627\u0644\u0645\u0644\u0643\u064A\u0629",
    nameEn: "Equity",
    type: "equity",
    normalBalance: "credit",
    parentCode: null,
    isSystem: false
  },
  {
    code: "3100",
    name: "\u0631\u0623\u0633 \u0627\u0644\u0645\u0627\u0644",
    nameEn: "Capital",
    type: "equity",
    normalBalance: "credit",
    parentCode: "3000",
    isSystem: false
  },
  {
    code: "3200",
    name: "\u0627\u0644\u0623\u0631\u0628\u0627\u062D \u0627\u0644\u0645\u062D\u062A\u062C\u0632\u0629",
    nameEn: "Retained Earnings",
    type: "equity",
    normalBalance: "credit",
    parentCode: "3000",
    isSystem: false
  },
  // ── الإيرادات ─────────────────────────────────────────────────────────────
  {
    code: "4000",
    name: "\u0627\u0644\u0625\u064A\u0631\u0627\u062F\u0627\u062A",
    nameEn: "Revenue",
    type: "revenue",
    normalBalance: "credit",
    parentCode: null,
    isSystem: true
  },
  {
    code: "4100",
    name: "\u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0645\u0628\u064A\u0639\u0627\u062A \u0627\u0644\u0623\u0628\u0648\u0627\u0628",
    nameEn: "Door Sales Revenue",
    type: "revenue",
    normalBalance: "credit",
    parentCode: "4000",
    isSystem: true
  },
  {
    code: "4110",
    name: "\u0645\u0628\u064A\u0639\u0627\u062A \u0627\u0644\u0645\u0648\u0632\u0639\u064A\u0646",
    nameEn: "Distributor Sales",
    type: "revenue",
    normalBalance: "credit",
    parentCode: "4100",
    isSystem: false
  },
  {
    code: "4120",
    name: "\u0645\u0628\u064A\u0639\u0627\u062A \u0627\u0644\u062A\u062C\u0632\u0626\u0629",
    nameEn: "Retail Sales",
    type: "revenue",
    normalBalance: "credit",
    parentCode: "4100",
    isSystem: false
  },
  // ── المصروفات ─────────────────────────────────────────────────────────────
  {
    code: "5000",
    name: "\u0627\u0644\u0645\u0635\u0631\u0648\u0641\u0627\u062A",
    nameEn: "Expenses",
    type: "expense",
    normalBalance: "debit",
    parentCode: null,
    isSystem: false
  },
  {
    code: "5100",
    name: "\u062A\u0643\u0644\u0641\u0629 \u0627\u0644\u0628\u0636\u0627\u0639\u0629 \u0627\u0644\u0645\u0628\u0627\u0639\u0629",
    nameEn: "Cost of Goods Sold",
    type: "expense",
    normalBalance: "debit",
    parentCode: "5000",
    isSystem: false
  },
  {
    code: "5200",
    name: "\u0645\u0635\u0627\u0631\u064A\u0641 \u0627\u0644\u062A\u0634\u063A\u064A\u0644",
    nameEn: "Operating Expenses",
    type: "expense",
    normalBalance: "debit",
    parentCode: "5000",
    isSystem: false
  },
  {
    code: "5300",
    name: "\u0645\u0635\u0627\u0631\u064A\u0641 \u0627\u0644\u0625\u062F\u0627\u0631\u0629 \u0648\u0627\u0644\u0639\u0645\u0648\u0645\u064A\u0629",
    nameEn: "General & Admin Expenses",
    type: "expense",
    normalBalance: "debit",
    parentCode: "5000",
    isSystem: false
  }
];
var accountingRouter = router({
  // ── دليل الحسابات ──────────────────────────────────────────────────────────
  getAccounts: adminProcedure.query(async () => {
    return db.query.accounts.findMany({ orderBy: [schema_exports.accounts.code] });
  }),
  seedDefaultAccounts: adminProcedure.mutation(async () => {
    const now = Date.now();
    for (const acc of DEFAULT_ACCOUNTS) {
      await db.insert(schema_exports.accounts).values({
        ...acc,
        parentCode: acc.parentCode ?? void 0,
        createdAt: now
      }).onDuplicateKeyUpdate({ set: { name: acc.name } });
    }
    return { success: true, count: DEFAULT_ACCOUNTS.length };
  }),
  createAccount: adminProcedure.input(
    z22.object({
      code: z22.string().min(2).max(10),
      name: z22.string().min(1),
      nameEn: z22.string().default(""),
      type: z22.enum(["asset", "liability", "equity", "revenue", "expense"]),
      normalBalance: z22.enum(["debit", "credit"]),
      parentCode: z22.string().optional()
    })
  ).mutation(async ({ input }) => {
    await db.insert(schema_exports.accounts).values({
      ...input,
      isSystem: false,
      isActive: true,
      createdAt: Date.now()
    });
    return { success: true };
  }),
  toggleAccount: adminProcedure.input(z22.object({ id: z22.number().int(), isActive: z22.boolean() })).mutation(async ({ input }) => {
    await db.update(schema_exports.accounts).set({ isActive: input.isActive }).where(eq29(schema_exports.accounts.id, input.id));
    return { success: true };
  }),
  // ── القيود اليومية ─────────────────────────────────────────────────────────
  getJournalEntries: adminProcedure.input(
    z22.object({
      sourceType: z22.enum(["invoice", "payment", "manual", "vat_settlement"]).optional(),
      limit: z22.number().int().max(100).default(50)
    }).optional()
  ).query(async ({ input }) => {
    const entries = await db.query.journalEntries.findMany({
      orderBy: [desc19(schema_exports.journalEntries.createdAt)],
      limit: input?.limit ?? 50
    });
    const ids = entries.map((e) => e.id);
    if (ids.length === 0) return [];
    const lines = await db.query.journalLines.findMany({
      where: (t2) => sql6`${t2.journalEntryId} IN (${sql6.join(
        ids.map((id) => sql6`${id}`),
        sql6`, `
      )})`,
      orderBy: [schema_exports.journalLines.sequence]
    });
    const linesByEntry = {};
    lines.forEach((l) => {
      (linesByEntry[l.journalEntryId] ??= []).push(l);
    });
    return entries.filter((e) => !input?.sourceType || e.sourceType === input.sourceType).map((e) => ({
      ...e,
      lines: linesByEntry[e.id] ?? [],
      totalDebitRiyals: fromHalala2(e.totalDebitHalala),
      totalCreditRiyals: fromHalala2(e.totalCreditHalala)
    }));
  }),
  // ── إنشاء قيد يدوي ─────────────────────────────────────────────────────────
  createManualEntry: adminProcedure.input(
    z22.object({
      entryDate: z22.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      description: z22.string().min(1),
      lines: z22.array(
        z22.object({
          accountCode: z22.string().min(2),
          accountName: z22.string().min(1),
          debitRiyals: z22.number().nonnegative().default(0),
          creditRiyals: z22.number().nonnegative().default(0),
          description: z22.string().default("")
        })
      ).min(2)
    })
  ).mutation(async ({ input }) => {
    const totalDebit = input.lines.reduce((s, l) => s + l.debitRiyals, 0);
    const totalCredit = input.lines.reduce((s, l) => s + l.creditRiyals, 0);
    if (Math.abs(totalDebit - totalCredit) > 1e-3) {
      throw new Error(
        "\u0627\u0644\u0642\u064A\u062F \u063A\u064A\u0631 \u0645\u062A\u0648\u0627\u0632\u0646: \u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u0645\u062F\u064A\u0646 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0633\u0627\u0648\u064A \u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u062F\u0627\u0626\u0646"
      );
    }
    const now = Date.now();
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    const countResult = await db.select({ cnt: sql6`COUNT(*)` }).from(schema_exports.journalEntries);
    const counter = (countResult[0]?.cnt ?? 0) + 1;
    const entryNumber = formatEntryNumber(counter, year);
    const totalDebitHalala = toHalala2(totalDebit);
    const totalCreditHalala = toHalala2(totalCredit);
    const [result] = await db.insert(schema_exports.journalEntries).values({
      entryNumber,
      entryDate: input.entryDate,
      description: input.description,
      sourceType: "manual",
      totalDebitHalala,
      totalCreditHalala,
      isPosted: true,
      createdAt: now,
      updatedAt: now
    });
    const entryId = Number(result.insertId);
    await db.insert(schema_exports.journalLines).values(
      input.lines.map((l, i) => ({
        journalEntryId: entryId,
        accountCode: l.accountCode,
        accountName: l.accountName,
        debitHalala: toHalala2(l.debitRiyals),
        creditHalala: toHalala2(l.creditRiyals),
        description: l.description,
        sequence: i + 1
      }))
    );
    return { success: true, entryNumber };
  }),
  // ── تسجيل قيد الفاتورة الضريبية (Invoice → Journal Entry) ─────────────────
  postInvoiceEntry: adminProcedure.input(z22.object({ invoiceId: z22.number().int() })).mutation(async ({ input }) => {
    const existing = await db.query.journalEntries.findFirst({
      where: (t2) => and20(eq29(t2.sourceType, "invoice"), eq29(t2.sourceId, input.invoiceId))
    });
    if (existing) throw new Error("\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0642\u064A\u062F \u0644\u0647\u0630\u0647 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0633\u0628\u0642\u0627\u064B");
    const inv = await db.query.taxInvoices.findFirst({
      where: (t2) => eq29(t2.id, input.invoiceId)
    });
    if (!inv) throw new Error("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    if (inv.status === "cancelled")
      throw new Error("\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u0642\u064A\u062F \u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0644\u063A\u0627\u0629");
    const now = Date.now();
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    const countResult = await db.select({ cnt: sql6`COUNT(*)` }).from(schema_exports.journalEntries);
    const counter = (countResult[0]?.cnt ?? 0) + 1;
    const entryNumber = formatEntryNumber(counter, year);
    const [result] = await db.insert(schema_exports.journalEntries).values({
      entryNumber,
      entryDate: inv.issueDate,
      description: `\u0641\u0627\u062A\u0648\u0631\u0629 \u0636\u0631\u064A\u0628\u064A\u0629 \u0631\u0642\u0645 ${inv.invoiceNumber} \u2014 ${inv.buyerName}`,
      sourceType: "invoice",
      sourceId: input.invoiceId,
      totalDebitHalala: inv.totalHalala,
      totalCreditHalala: inv.totalHalala,
      isPosted: true,
      createdAt: now,
      updatedAt: now
    });
    const entryId = Number(result.insertId);
    await db.insert(schema_exports.journalLines).values([
      {
        journalEntryId: entryId,
        accountCode: "1120",
        accountName: "\u0627\u0644\u0630\u0645\u0645 \u0627\u0644\u0645\u062F\u064A\u0646\u0629 \u2014 \u0627\u0644\u0639\u0645\u0644\u0627\u0621",
        debitHalala: inv.totalHalala,
        creditHalala: 0,
        description: inv.invoiceNumber,
        sequence: 1
      },
      {
        journalEntryId: entryId,
        accountCode: "4100",
        accountName: "\u0625\u064A\u0631\u0627\u062F\u0627\u062A \u0645\u0628\u064A\u0639\u0627\u062A \u0627\u0644\u0623\u0628\u0648\u0627\u0628",
        debitHalala: 0,
        creditHalala: inv.subtotalHalala,
        description: inv.invoiceNumber,
        sequence: 2
      },
      {
        journalEntryId: entryId,
        accountCode: "2120",
        accountName: "\u0636\u0631\u064A\u0628\u0629 \u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u0636\u0627\u0641\u0629 \u0627\u0644\u0645\u0633\u062A\u062D\u0642\u0629",
        debitHalala: 0,
        creditHalala: inv.vatAmountHalala,
        description: `\u0636\u0631\u064A\u0628\u0629 ${inv.invoiceNumber}`,
        sequence: 3
      }
    ]);
    return { success: true, entryNumber };
  }),
  // ── تسجيل قيد استلام دفعة (Payment Received) ──────────────────────────────
  postPaymentEntry: adminProcedure.input(z22.object({ invoiceId: z22.number().int() })).mutation(async ({ input }) => {
    const existing = await db.query.journalEntries.findFirst({
      where: (t2) => and20(eq29(t2.sourceType, "payment"), eq29(t2.sourceId, input.invoiceId))
    });
    if (existing) throw new Error("\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0642\u064A\u062F \u0627\u0644\u062F\u0641\u0639 \u0644\u0647\u0630\u0647 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0645\u0633\u0628\u0642\u0627\u064B");
    const inv = await db.query.taxInvoices.findFirst({
      where: (t2) => eq29(t2.id, input.invoiceId)
    });
    if (!inv) throw new Error("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    if (inv.paymentStatus !== "paid")
      throw new Error("\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u0644\u0645 \u062A\u064F\u062F\u0641\u0639 \u0628\u0639\u062F");
    const now = Date.now();
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    const countResult = await db.select({ cnt: sql6`COUNT(*)` }).from(schema_exports.journalEntries);
    const counter = (countResult[0]?.cnt ?? 0) + 1;
    const entryNumber = formatEntryNumber(counter, year);
    const [result] = await db.insert(schema_exports.journalEntries).values({
      entryNumber,
      entryDate: inv.issueDate,
      description: `\u0627\u0633\u062A\u0644\u0627\u0645 \u062F\u0641\u0639\u0629 \u2014 \u0641\u0627\u062A\u0648\u0631\u0629 ${inv.invoiceNumber} \u2014 ${inv.buyerName}`,
      sourceType: "payment",
      sourceId: input.invoiceId,
      totalDebitHalala: inv.totalHalala,
      totalCreditHalala: inv.totalHalala,
      isPosted: true,
      createdAt: now,
      updatedAt: now
    });
    const entryId = Number(result.insertId);
    await db.insert(schema_exports.journalLines).values([
      {
        journalEntryId: entryId,
        accountCode: "1110",
        accountName: "\u0627\u0644\u0646\u0642\u062F \u0648\u0627\u0644\u0628\u0646\u0643",
        debitHalala: inv.totalHalala,
        creditHalala: 0,
        description: `\u062F\u0641\u0639\u0629 ${inv.invoiceNumber}`,
        sequence: 1
      },
      {
        journalEntryId: entryId,
        accountCode: "1120",
        accountName: "\u0627\u0644\u0630\u0645\u0645 \u0627\u0644\u0645\u062F\u064A\u0646\u0629 \u2014 \u0627\u0644\u0639\u0645\u0644\u0627\u0621",
        debitHalala: 0,
        creditHalala: inv.totalHalala,
        description: `\u062A\u0633\u0648\u064A\u0629 ${inv.invoiceNumber}`,
        sequence: 2
      }
    ]);
    return { success: true, entryNumber };
  }),
  // ── تقرير ضريبة القيمة المضافة ─────────────────────────────────────────────
  getVatReport: adminProcedure.input(
    z22.object({
      startDate: z22.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      // YYYY-MM-DD
      endDate: z22.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    })
  ).query(async ({ input }) => {
    const invoices = await db.query.taxInvoices.findMany({
      where: (t2) => and20(
        gte(t2.issueDate, input.startDate),
        lte(t2.issueDate, input.endDate)
      )
    });
    const issued = invoices.filter((i) => i.status !== "cancelled");
    const outputVatHalala = issued.reduce((s, i) => s + i.vatAmountHalala, 0);
    const salesHalala = issued.reduce((s, i) => s + i.subtotalHalala, 0);
    const totalWithVatHalala = issued.reduce((s, i) => s + i.totalHalala, 0);
    const paidInvoices = issued.filter((i) => i.paymentStatus === "paid");
    const collectedVatHalala = paidInvoices.reduce(
      (s, i) => s + i.vatAmountHalala,
      0
    );
    const purchaseRows = await db.query.purchaseInvoices.findMany({
      where: (p) => and20(
        gte(p.issueDate, input.startDate),
        lte(p.issueDate, input.endDate)
      )
    });
    const inputVatHalala = purchaseRows.reduce(
      (s, p) => s + p.vatAmountHalala,
      0
    );
    const netVatPayableHalala = outputVatHalala - inputVatHalala;
    const standardInvoices = issued.filter((i) => i.invoiceType === "standard");
    const simplifiedInvoices = issued.filter(
      (i) => i.invoiceType === "simplified"
    );
    return {
      period: { startDate: input.startDate, endDate: input.endDate },
      summary: {
        invoiceCount: issued.length,
        salesRiyals: fromHalala2(salesHalala),
        outputVatRiyals: fromHalala2(outputVatHalala),
        totalWithVatRiyals: fromHalala2(totalWithVatHalala),
        inputVatRiyals: fromHalala2(inputVatHalala),
        netVatPayableRiyals: fromHalala2(Math.max(0, netVatPayableHalala)),
        netVatRefundRiyals: netVatPayableHalala < 0 ? fromHalala2(Math.abs(netVatPayableHalala)) : "0.00",
        collectedVatRiyals: fromHalala2(collectedVatHalala),
        uncollectedVatRiyals: fromHalala2(
          outputVatHalala - collectedVatHalala
        ),
        purchaseCount: purchaseRows.length
      },
      byType: {
        standard: {
          count: standardInvoices.length,
          salesRiyals: fromHalala2(
            standardInvoices.reduce((s, i) => s + i.subtotalHalala, 0)
          ),
          vatRiyals: fromHalala2(
            standardInvoices.reduce((s, i) => s + i.vatAmountHalala, 0)
          )
        },
        simplified: {
          count: simplifiedInvoices.length,
          salesRiyals: fromHalala2(
            simplifiedInvoices.reduce((s, i) => s + i.subtotalHalala, 0)
          ),
          vatRiyals: fromHalala2(
            simplifiedInvoices.reduce((s, i) => s + i.vatAmountHalala, 0)
          )
        }
      },
      invoices: issued.map((i) => ({
        invoiceNumber: i.invoiceNumber,
        issueDate: i.issueDate,
        buyerName: i.buyerName,
        buyerVatNumber: i.buyerVatNumber,
        invoiceType: i.invoiceType,
        salesRiyals: fromHalala2(i.subtotalHalala),
        vatRiyals: fromHalala2(i.vatAmountHalala),
        totalRiyals: fromHalala2(i.totalHalala),
        paymentStatus: i.paymentStatus,
        status: i.status
      }))
    };
  }),
  // ── أرصدة الحسابات الرئيسية ─────────────────────────────────────────────────
  getAccountBalances: adminProcedure.query(async () => {
    const lines = await db.query.journalLines.findMany();
    const balances = {};
    for (const l of lines) {
      if (!balances[l.accountCode])
        balances[l.accountCode] = { debit: 0, credit: 0 };
      balances[l.accountCode].debit += l.debitHalala;
      balances[l.accountCode].credit += l.creditHalala;
    }
    const accs = await db.query.accounts.findMany({
      orderBy: [schema_exports.accounts.code]
    });
    return accs.map((a) => {
      const b = balances[a.code] ?? { debit: 0, credit: 0 };
      const net = a.normalBalance === "debit" ? b.debit - b.credit : b.credit - b.debit;
      return {
        ...a,
        debitHalala: b.debit,
        creditHalala: b.credit,
        balanceHalala: net,
        balanceRiyals: fromHalala2(Math.abs(net)),
        isNegative: net < 0
      };
    });
  })
});

// server/purchases.router.ts
import { z as z23 } from "zod/v4";
import { eq as eq30, desc as desc20, sql as sql7 } from "drizzle-orm";
var fromHalala3 = (h) => (h / 100).toFixed(2);
var toHalala3 = (r) => Math.round(r * 100);
var CATEGORY_LABELS = {
  materials: "\u0645\u0648\u0627\u062F \u062E\u0627\u0645",
  equipment: "\u0645\u0639\u062F\u0627\u062A \u0648\u0622\u0644\u0627\u062A",
  services: "\u062E\u062F\u0645\u0627\u062A",
  utilities: "\u0645\u0631\u0627\u0641\u0642 (\u0643\u0647\u0631\u0628\u0627\u0621/\u0645\u0627\u0621/\u0625\u0646\u062A\u0631\u0646\u062A)",
  other: "\u0623\u062E\u0631\u0649"
};
var purchasesRouter = router({
  // ── قائمة فواتير المشتريات ─────────────────────────────────────────────────
  list: adminProcedure.input(
    z23.object({
      startDate: z23.string().optional(),
      endDate: z23.string().optional(),
      paymentStatus: z23.enum(["unpaid", "paid"]).optional(),
      category: z23.enum(["materials", "equipment", "services", "utilities", "other"]).optional()
    }).optional()
  ).query(async ({ input }) => {
    const rows = await db.select().from(purchaseInvoices).orderBy(desc20(purchaseInvoices.issueDate));
    let result = rows;
    if (input?.startDate)
      result = result.filter((r) => r.issueDate >= input.startDate);
    if (input?.endDate)
      result = result.filter((r) => r.issueDate <= input.endDate);
    if (input?.paymentStatus)
      result = result.filter((r) => r.paymentStatus === input.paymentStatus);
    if (input?.category)
      result = result.filter((r) => r.category === input.category);
    return result.map((r) => ({
      ...r,
      subtotalRiyals: fromHalala3(r.subtotalHalala),
      vatAmountRiyals: fromHalala3(r.vatAmountHalala),
      totalRiyals: fromHalala3(r.totalHalala),
      categoryLabel: CATEGORY_LABELS[r.category ?? "other"] ?? r.category
    }));
  }),
  // ── جلب فاتورة واحدة ─────────────────────────────────────────────────────
  getById: adminProcedure.input(z23.object({ id: z23.number() })).query(async ({ input }) => {
    const rows = await db.select().from(purchaseInvoices).where(eq30(purchaseInvoices.id, input.id));
    if (!rows[0]) throw new Error("\u0641\u0627\u062A\u0648\u0631\u0629 \u0627\u0644\u0634\u0631\u0627\u0621 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629");
    const r = rows[0];
    return {
      ...r,
      subtotalRiyals: fromHalala3(r.subtotalHalala),
      vatAmountRiyals: fromHalala3(r.vatAmountHalala),
      totalRiyals: fromHalala3(r.totalHalala)
    };
  }),
  // ── إضافة فاتورة شراء جديدة ───────────────────────────────────────────────
  create: adminProcedure.input(
    z23.object({
      invoiceNumber: z23.string().min(1),
      supplierName: z23.string().min(1),
      supplierVatNumber: z23.string().length(15).optional(),
      issueDate: z23.string().min(10).max(10),
      // YYYY-MM-DD
      subtotalRiyals: z23.number().nonnegative(),
      vatAmountRiyals: z23.number().nonnegative(),
      category: z23.enum(["materials", "equipment", "services", "utilities", "other"]).default("materials"),
      description: z23.string().min(1),
      notes: z23.string().optional()
    })
  ).mutation(async ({ input }) => {
    const subtotalHalala = toHalala3(input.subtotalRiyals);
    const vatAmountHalala = toHalala3(input.vatAmountRiyals);
    const totalHalala = subtotalHalala + vatAmountHalala;
    const now = Date.now();
    const [result] = await db.insert(purchaseInvoices).values({
      invoiceNumber: input.invoiceNumber,
      supplierName: input.supplierName,
      supplierVatNumber: input.supplierVatNumber,
      issueDate: input.issueDate,
      subtotalHalala,
      vatAmountHalala,
      totalHalala,
      category: input.category,
      description: input.description,
      paymentStatus: "unpaid",
      notes: input.notes,
      createdAt: now,
      updatedAt: now
    });
    const purchaseId = Number(result.insertId);
    try {
      const year = (/* @__PURE__ */ new Date()).getFullYear();
      const jeCountResult = await db.select({ cnt: sql7`COUNT(*)` }).from(journalEntries);
      const jeCounter = (jeCountResult[0]?.cnt ?? 0) + 1;
      const jeNumber = `JE-${year}-${String(jeCounter).padStart(6, "0")}`;
      const expenseAccountMap = {
        materials: { code: "5100", name: "\u062A\u0643\u0644\u0641\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u062E\u0627\u0645" },
        equipment: { code: "5200", name: "\u0645\u0635\u0631\u0648\u0641\u0627\u062A \u0627\u0644\u0645\u0639\u062F\u0627\u062A \u0648\u0627\u0644\u0623\u0635\u0648\u0644" },
        services: { code: "5300", name: "\u0645\u0635\u0631\u0648\u0641\u0627\u062A \u0627\u0644\u062E\u062F\u0645\u0627\u062A" },
        utilities: { code: "5400", name: "\u0645\u0635\u0631\u0648\u0641\u0627\u062A \u0627\u0644\u0645\u0631\u0627\u0641\u0642" },
        other: { code: "5900", name: "\u0645\u0635\u0631\u0648\u0641\u0627\u062A \u0623\u062E\u0631\u0649" }
      };
      const expenseAcc = expenseAccountMap[input.category] ?? expenseAccountMap.other;
      const [jeResult] = await db.insert(journalEntries).values({
        entryNumber: jeNumber,
        entryDate: input.issueDate,
        description: `\u0641\u0627\u062A\u0648\u0631\u0629 \u0634\u0631\u0627\u0621 \u2014 ${input.supplierName} \u2014 ${input.invoiceNumber}`,
        sourceType: "manual",
        sourceId: purchaseId,
        totalDebitHalala: totalHalala,
        totalCreditHalala: totalHalala,
        isPosted: true,
        createdAt: now,
        updatedAt: now
      });
      const jeId = Number(jeResult.insertId);
      const lines = [
        // Dr مصروف/أصل
        {
          journalEntryId: jeId,
          accountCode: expenseAcc.code,
          accountName: expenseAcc.name,
          debitHalala: subtotalHalala,
          creditHalala: 0,
          description: input.invoiceNumber,
          sequence: 1
        },
        // Dr ضريبة مدخلات قابلة للاسترداد
        {
          journalEntryId: jeId,
          accountCode: "1130",
          accountName: "\u0636\u0631\u064A\u0628\u0629 \u0627\u0644\u0642\u064A\u0645\u0629 \u0627\u0644\u0645\u0636\u0627\u0641\u0629 \u0627\u0644\u0642\u0627\u0628\u0644\u0629 \u0644\u0644\u0627\u0633\u062A\u0631\u062F\u0627\u062F",
          debitHalala: vatAmountHalala,
          creditHalala: 0,
          description: `\u0636\u0631\u064A\u0628\u0629 ${input.invoiceNumber}`,
          sequence: 2
        },
        // Cr حسابات الدائنين
        {
          journalEntryId: jeId,
          accountCode: "2110",
          accountName: "\u062D\u0633\u0627\u0628\u0627\u062A \u062F\u0627\u0626\u0646\u0629 \u2014 \u0627\u0644\u0645\u0648\u0631\u062F\u0648\u0646",
          debitHalala: 0,
          creditHalala: totalHalala,
          description: input.supplierName,
          sequence: 3
        }
      ];
      const filteredLines = vatAmountHalala > 0 ? lines : [lines[0], lines[2]];
      await db.insert(journalLines).values(filteredLines);
    } catch {
    }
    return { success: true, id: purchaseId };
  }),
  // ── تحديث حالة الدفع ─────────────────────────────────────────────────────
  updatePaymentStatus: adminProcedure.input(
    z23.object({ id: z23.number(), paymentStatus: z23.enum(["unpaid", "paid"]) })
  ).mutation(async ({ input }) => {
    await db.update(purchaseInvoices).set({ paymentStatus: input.paymentStatus, updatedAt: Date.now() }).where(eq30(purchaseInvoices.id, input.id));
    if (input.paymentStatus === "paid") {
      try {
        const rows = await db.select().from(purchaseInvoices).where(eq30(purchaseInvoices.id, input.id));
        const inv = rows[0];
        if (inv) {
          const year = (/* @__PURE__ */ new Date()).getFullYear();
          const jeCountResult = await db.select({ cnt: sql7`COUNT(*)` }).from(journalEntries);
          const jeCounter = (jeCountResult[0]?.cnt ?? 0) + 1;
          const jeNumber = `JE-${year}-${String(jeCounter).padStart(6, "0")}`;
          const now = Date.now();
          const [jeResult] = await db.insert(journalEntries).values({
            entryNumber: jeNumber,
            entryDate: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
            description: `\u062F\u0641\u0639 \u0641\u0627\u062A\u0648\u0631\u0629 \u0634\u0631\u0627\u0621 \u2014 ${inv.supplierName} \u2014 ${inv.invoiceNumber}`,
            sourceType: "payment",
            sourceId: inv.id,
            totalDebitHalala: inv.totalHalala,
            totalCreditHalala: inv.totalHalala,
            isPosted: true,
            createdAt: now,
            updatedAt: now
          });
          const jeId = Number(jeResult.insertId);
          await db.insert(journalLines).values([
            {
              journalEntryId: jeId,
              accountCode: "2110",
              accountName: "\u062D\u0633\u0627\u0628\u0627\u062A \u062F\u0627\u0626\u0646\u0629 \u2014 \u0627\u0644\u0645\u0648\u0631\u062F\u0648\u0646",
              debitHalala: inv.totalHalala,
              creditHalala: 0,
              description: inv.invoiceNumber,
              sequence: 1
            },
            {
              journalEntryId: jeId,
              accountCode: "1110",
              accountName: "\u0627\u0644\u0646\u0642\u062F\u064A\u0629 \u0648\u0627\u0644\u0628\u0646\u0648\u0643",
              debitHalala: 0,
              creditHalala: inv.totalHalala,
              description: inv.supplierName,
              sequence: 2
            }
          ]);
        }
      } catch {
      }
    }
    return { success: true };
  }),
  // ── حذف فاتورة ───────────────────────────────────────────────────────────
  delete: adminProcedure.input(z23.object({ id: z23.number() })).mutation(async ({ input }) => {
    await db.delete(purchaseInvoices).where(eq30(purchaseInvoices.id, input.id));
    return { success: true };
  }),
  // ── ملخص ضريبة المدخلات (للـ VAT Report) ────────────────────────────────
  getInputVatSummary: adminProcedure.input(z23.object({ startDate: z23.string(), endDate: z23.string() })).query(async ({ input }) => {
    const rows = await db.select().from(purchaseInvoices);
    const filtered = rows.filter(
      (r) => r.issueDate >= input.startDate && r.issueDate <= input.endDate
    );
    const totalSubtotalHalala = filtered.reduce(
      (s, r) => s + r.subtotalHalala,
      0
    );
    const totalVatHalala = filtered.reduce(
      (s, r) => s + r.vatAmountHalala,
      0
    );
    const totalHalala = filtered.reduce((s, r) => s + r.totalHalala, 0);
    return {
      count: filtered.length,
      purchasesRiyals: fromHalala3(totalSubtotalHalala),
      inputVatRiyals: fromHalala3(totalVatHalala),
      totalRiyals: fromHalala3(totalHalala),
      invoices: filtered.map((r) => ({
        id: r.id,
        invoiceNumber: r.invoiceNumber,
        supplierName: r.supplierName,
        issueDate: r.issueDate,
        category: r.category,
        vatRiyals: fromHalala3(r.vatAmountHalala),
        totalRiyals: fromHalala3(r.totalHalala),
        paymentStatus: r.paymentStatus
      }))
    };
  })
});

// server/products.router.ts
import { z as z24 } from "zod/v4";
import { eq as eq31, asc as asc5, desc as desc21 } from "drizzle-orm";
var CDN = "https://d2xsxph8kpxj0f.cloudfront.net/310419663029533510/SRrXkzo3YQ7qW8GU5VPaHC";
var CLASSIC_DOOR = `${CDN}/product-classic-door-BVsWk2zwi8AhwPnCA2bPST.webp`;
var MODERN_DOOR = `${CDN}/product-modern-door-ZUHyARH6878fCSEmyEDhqJ.webp`;
var HERO_DOOR = `${CDN}/hero-door-XRVFQ3nypbQtd5qxWnjggQ.webp`;
var B2B_IMAGE = `${CDN}/b2b-meeting-mwGMjJwsNUmxPJQPyMhAHb.webp`;
var WORKSHOP_IMAGE = `${CDN}/workshop-craftsmanship-5Wnk3rHkNrAWAYJQbFcK9c.webp`;
var SEED_PRODUCTS = [
  {
    sku: "SND-INT-OAK-001",
    name: "\u0628\u0627\u0628 \u0643\u0644\u0627\u0633\u064A\u0643\u064A \u0645\u0646 \u062E\u0634\u0628 \u0627\u0644\u0633\u0646\u062F\u064A\u0627\u0646",
    nameEn: "Classic Oak Interior Door",
    category: "interior",
    subcategory: "interior",
    woodType: "oak",
    basePrice: 1200,
    distributorPrice: 960,
    tiers: [
      { min: 1, max: 4, price: 1200, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 980, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 850, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: CLASSIC_DOOR,
    images: [CLASSIC_DOOR, HERO_DOOR, WORKSHOP_IMAGE, MODERN_DOOR],
    sizes: ["90\xD7210", "80\xD7200", "100\xD7220"],
    colors: ["\u0628\u0644\u0648\u0637 \u0637\u0628\u064A\u0639\u064A", "\u062C\u0648\u0632\u064A \u062F\u0627\u0643\u0646", "\u0623\u0628\u064A\u0636 \u0645\u0637\u0641\u064A"],
    stock: 45,
    badge: "\u0627\u0644\u0623\u0643\u062B\u0631 \u0645\u0628\u064A\u0639\u0627\u064B",
    badgeColor: "copper",
    features: [
      "\u062E\u0634\u0628 \u0633\u0646\u062F\u064A\u0627\u0646 \u0637\u0628\u064A\u0639\u064A 100%",
      "\u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u0631\u0637\u0648\u0628\u0629",
      "\u0636\u0645\u0627\u0646 10 \u0633\u0646\u0648\u0627\u062A",
      "\u062A\u0634\u0637\u064A\u0628 \u0645\u0645\u062A\u0627\u0632"
    ],
    description: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0643\u0644\u0627\u0633\u064A\u0643\u064A \u0645\u0635\u0646\u0648\u0639 \u0645\u0646 \u062E\u0634\u0628 \u0627\u0644\u0633\u0646\u062F\u064A\u0627\u0646 \u0627\u0644\u0637\u0628\u064A\u0639\u064A \u0628\u0646\u0633\u0628\u0629 100%. \u064A\u062A\u0645\u064A\u0632 \u0628\u062A\u0635\u0645\u064A\u0645 \u0623\u0646\u064A\u0642 \u064A\u062C\u0645\u0639 \u0628\u064A\u0646 \u0627\u0644\u0637\u0627\u0628\u0639 \u0627\u0644\u062A\u0642\u0644\u064A\u062F\u064A \u0648\u0627\u0644\u0645\u062A\u0627\u0646\u0629 \u0627\u0644\u0639\u0627\u0644\u064A\u0629. \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u0631\u0637\u0648\u0628\u0629 \u0648\u0645\u0639\u0627\u0644\u062C \u0628\u0637\u0628\u0642\u0627\u062A \u062D\u0645\u0627\u064A\u0629 \u0645\u062A\u0639\u062F\u062F\u0629 \u0644\u0636\u0645\u0627\u0646 \u0639\u0645\u0631 \u0627\u0641\u062A\u0631\u0627\u0636\u064A \u0637\u0648\u064A\u0644. \u0645\u062B\u0627\u0644\u064A \u0644\u0644\u063A\u0631\u0641 \u0627\u0644\u062F\u0627\u062E\u0644\u064A\u0629 \u0648\u0627\u0644\u0635\u0627\u0644\u0627\u062A.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u0633\u0646\u062F\u064A\u0627\u0646 \u0637\u0628\u064A\u0639\u064A \u0635\u0644\u0628" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "45 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "210 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "90 \u0633\u0645" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "38 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u062A\u0634\u0637\u064A\u0628", value: "\u0648\u0631\u0646\u064A\u0634 \u0645\u0627\u0626\u064A \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062E\u062F\u0634" },
      { label: "\u0646\u0648\u0639 \u0627\u0644\u0625\u0637\u0627\u0631", value: "\u0625\u0637\u0627\u0631 \u062E\u0634\u0628\u064A \u0635\u0644\u0628" },
      { label: "\u0645\u0642\u0627\u0648\u0645\u0629 \u0627\u0644\u0631\u0637\u0648\u0628\u0629", value: "\u0646\u0639\u0645 - \u0645\u0639\u0627\u0644\u062C" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "10 \u0633\u0646\u0648\u0627\u062A" },
      { label: "\u0628\u0644\u062F \u0627\u0644\u0645\u0646\u0634\u0623", value: "\u0627\u0644\u0645\u0645\u0644\u0643\u0629 \u0627\u0644\u0639\u0631\u0628\u064A\u0629 \u0627\u0644\u0633\u0639\u0648\u062F\u064A\u0629" }
    ],
    dimensions: "210 \xD7 90 \u0633\u0645",
    rating: 4.9,
    reviewCount: 128,
    inStock: true,
    isNew: false,
    isBestseller: true,
    isCertified: false,
    tags: ["\u0643\u0644\u0627\u0633\u064A\u0643\u064A", "\u062F\u0627\u062E\u0644\u064A", "\u0633\u0646\u062F\u064A\u0627\u0646"],
    weight: "38 \u0643\u062C\u0645",
    warranty: "10 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-INT-WAL-002",
    name: "\u0628\u0627\u0628 \u0639\u0635\u0631\u064A \u0628\u0642\u0634\u0631\u0629 \u0627\u0644\u062C\u0648\u0632",
    nameEn: "Modern Walnut Veneer Door",
    category: "interior",
    subcategory: "interior",
    woodType: "walnut",
    basePrice: 1450,
    distributorPrice: 1160,
    tiers: [
      { min: 1, max: 4, price: 1450, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 1180, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 1020, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: MODERN_DOOR,
    images: [MODERN_DOOR, HERO_DOOR, CLASSIC_DOOR, WORKSHOP_IMAGE],
    sizes: ["90\xD7210", "80\xD7200"],
    colors: ["\u062C\u0648\u0632 \u0637\u0628\u064A\u0639\u064A", "\u062C\u0648\u0632 \u062F\u0627\u0643\u0646"],
    stock: 32,
    badge: "\u062C\u062F\u064A\u062F",
    badgeColor: "oak",
    features: [
      "\u0642\u0634\u0631\u0629 \u062C\u0648\u0632 \u0637\u0628\u064A\u0639\u064A\u0629",
      "\u062A\u0635\u0645\u064A\u0645 \u0645\u064A\u0646\u064A\u0645\u0627\u0644\u0633\u062A",
      "\u0639\u0632\u0644 \u0635\u0648\u062A\u064A \u0645\u062D\u0633\u0651\u0646",
      "\u0633\u0637\u062D \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062E\u062F\u0634"
    ],
    description: "\u0628\u0627\u0628 \u0639\u0635\u0631\u064A \u0628\u062A\u0635\u0645\u064A\u0645 \u0645\u064A\u0646\u064A\u0645\u0627\u0644\u0633\u062A \u0623\u0646\u064A\u0642 \u0645\u063A\u0637\u0649 \u0628\u0642\u0634\u0631\u0629 \u0627\u0644\u062C\u0648\u0632 \u0627\u0644\u0637\u0628\u064A\u0639\u064A\u0629. \u064A\u0648\u0641\u0631 \u0639\u0632\u0644\u0627\u064B \u0635\u0648\u062A\u064A\u0627\u064B \u0645\u062D\u0633\u0651\u0646\u0627\u064B \u0628\u0641\u0636\u0644 \u0637\u0628\u0642\u0627\u062A\u0647 \u0627\u0644\u0645\u062A\u0639\u062F\u062F\u0629. \u0633\u0637\u062D\u0647 \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062E\u062F\u0634 \u0645\u0645\u0627 \u064A\u062C\u0639\u0644\u0647 \u0645\u062B\u0627\u0644\u064A\u0627\u064B \u0644\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0627\u0644\u064A\u0648\u0645\u064A \u0627\u0644\u0645\u0643\u062B\u0641 \u0641\u064A \u0627\u0644\u0645\u0646\u0627\u0632\u0644 \u0648\u0627\u0644\u0645\u0643\u0627\u062A\u0628.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u0642\u0634\u0631\u0629 \u062C\u0648\u0632 \u0637\u0628\u064A\u0639\u064A\u0629 \u0639\u0644\u0649 MDF" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "40 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "210 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "90 \u0633\u0645" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "35 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u062A\u0634\u0637\u064A\u0628", value: "\u0644\u0627\u0643\u0631 \u0645\u0637\u0641\u064A" },
      { label: "\u0627\u0644\u0639\u0632\u0644 \u0627\u0644\u0635\u0648\u062A\u064A", value: "32 \u062F\u064A\u0633\u064A\u0628\u0644" },
      { label: "\u0645\u0642\u0627\u0648\u0645\u0629 \u0627\u0644\u062E\u062F\u0634", value: "\u0646\u0639\u0645 - \u0637\u0628\u0642\u0629 \u062D\u0645\u0627\u064A\u0629" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "10 \u0633\u0646\u0648\u0627\u062A" },
      { label: "\u0628\u0644\u062F \u0627\u0644\u0645\u0646\u0634\u0623", value: "\u0627\u0644\u0645\u0645\u0644\u0643\u0629 \u0627\u0644\u0639\u0631\u0628\u064A\u0629 \u0627\u0644\u0633\u0639\u0648\u062F\u064A\u0629" }
    ],
    dimensions: "210 \xD7 90 \u0633\u0645",
    rating: 4.7,
    reviewCount: 54,
    inStock: true,
    isNew: true,
    isBestseller: false,
    isCertified: false,
    tags: ["\u0639\u0635\u0631\u064A", "\u062F\u0627\u062E\u0644\u064A", "\u062C\u0648\u0632"],
    weight: "35 \u0643\u062C\u0645",
    warranty: "10 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-INT-OAK-003",
    name: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0628\u0625\u0637\u0627\u0631 \u0645\u0632\u062F\u0648\u062C",
    nameEn: "Double Frame Interior Door",
    category: "interior",
    subcategory: "interior",
    woodType: "oak",
    basePrice: 1650,
    distributorPrice: 1320,
    tiers: [
      { min: 1, max: 4, price: 1650, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 1350, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 1180, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: CLASSIC_DOOR,
    images: [CLASSIC_DOOR, MODERN_DOOR, HERO_DOOR, B2B_IMAGE],
    sizes: ["120\xD7210", "140\xD7210"],
    colors: ["\u0628\u0644\u0648\u0637 \u0637\u0628\u064A\u0639\u064A", "\u0623\u0628\u064A\u0636"],
    stock: 18,
    badge: "",
    badgeColor: "",
    features: [
      "\u0625\u0637\u0627\u0631 \u0645\u0632\u062F\u0648\u062C \u0641\u0627\u062E\u0631",
      "\u0632\u062C\u0627\u062C \u0645\u0635\u0646\u0641\u0631 \u0627\u062E\u062A\u064A\u0627\u0631\u064A",
      "\u062E\u0634\u0628 \u0633\u0646\u062F\u064A\u0627\u0646 \u0635\u0644\u0628",
      "\u062A\u0635\u0645\u064A\u0645 \u0645\u062E\u0635\u0635"
    ],
    description: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0641\u0627\u062E\u0631 \u0628\u0625\u0637\u0627\u0631 \u0645\u0632\u062F\u0648\u062C \u0645\u0646 \u062E\u0634\u0628 \u0627\u0644\u0633\u0646\u062F\u064A\u0627\u0646 \u0627\u0644\u0635\u0644\u0628. \u064A\u062A\u0648\u0641\u0631 \u0628\u062E\u064A\u0627\u0631 \u0632\u062C\u0627\u062C \u0645\u0635\u0646\u0641\u0631 \u064A\u0636\u064A\u0641 \u0644\u0645\u0633\u0629 \u0639\u0635\u0631\u064A\u0629. \u0645\u062B\u0627\u0644\u064A \u0644\u0644\u0635\u0627\u0644\u0627\u062A \u0627\u0644\u0643\u0628\u064A\u0631\u0629 \u0648\u063A\u0631\u0641 \u0627\u0644\u0645\u0639\u064A\u0634\u0629 \u062D\u064A\u062B \u064A\u0645\u0646\u062D \u0625\u062D\u0633\u0627\u0633\u0627\u064B \u0628\u0627\u0644\u0641\u062E\u0627\u0645\u0629 \u0648\u0627\u0644\u0631\u062D\u0627\u0628\u0629.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u0633\u0646\u062F\u064A\u0627\u0646 \u0635\u0644\u0628" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "45 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "210 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "120 \u0633\u0645 (\u0645\u0632\u062F\u0648\u062C)" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "52 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u062A\u0634\u0637\u064A\u0628", value: "\u0648\u0631\u0646\u064A\u0634 \u0644\u0627\u0645\u0639" },
      { label: "\u0627\u0644\u0632\u062C\u0627\u062C", value: "\u0645\u0635\u0646\u0641\u0631 \u0627\u062E\u062A\u064A\u0627\u0631\u064A 6 \u0645\u0645" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "10 \u0633\u0646\u0648\u0627\u062A" }
    ],
    dimensions: "210 \xD7 120 \u0633\u0645",
    rating: 4.6,
    reviewCount: 37,
    inStock: true,
    isNew: false,
    isBestseller: false,
    isCertified: false,
    tags: ["\u0625\u0637\u0627\u0631 \u0645\u0632\u062F\u0648\u062C", "\u062F\u0627\u062E\u0644\u064A", "\u0633\u0646\u062F\u064A\u0627\u0646"],
    weight: "52 \u0643\u062C\u0645",
    warranty: "10 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-INT-TEK-004",
    name: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0633\u0627\u062C \u0637\u0628\u064A\u0639\u064A",
    nameEn: "Natural Teak Interior Door",
    category: "interior",
    subcategory: "interior",
    woodType: "teak",
    basePrice: 1900,
    distributorPrice: 1520,
    tiers: [
      { min: 1, max: 4, price: 1900, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 1550, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 1350, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: MODERN_DOOR,
    images: [MODERN_DOOR, CLASSIC_DOOR, WORKSHOP_IMAGE, HERO_DOOR],
    sizes: ["90\xD7210", "80\xD7210"],
    colors: ["\u0633\u0627\u062C \u0637\u0628\u064A\u0639\u064A", "\u0633\u0627\u062C \u062F\u0627\u0643\u0646"],
    stock: 25,
    badge: "",
    badgeColor: "",
    features: [
      "\u062E\u0634\u0628 \u0633\u0627\u062C \u0623\u0635\u0644\u064A",
      "\u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062D\u0634\u0631\u0627\u062A \u0637\u0628\u064A\u0639\u064A\u0627\u064B",
      "\u0636\u0645\u0627\u0646 15 \u0633\u0646\u0629",
      "\u0644\u0645\u0633\u0629 \u0646\u0647\u0627\u0626\u064A\u0629 \u0637\u0628\u064A\u0639\u064A\u0629"
    ],
    description: "\u0628\u0627\u0628 \u062F\u0627\u062E\u0644\u064A \u0641\u0627\u062E\u0631 \u0645\u0646 \u062E\u0634\u0628 \u0627\u0644\u0633\u0627\u062C \u0627\u0644\u0623\u0635\u0644\u064A \u0627\u0644\u0645\u0639\u0631\u0648\u0641 \u0628\u0645\u0642\u0627\u0648\u0645\u062A\u0647 \u0627\u0644\u0637\u0628\u064A\u0639\u064A\u0629 \u0644\u0644\u062D\u0634\u0631\u0627\u062A \u0648\u0627\u0644\u0631\u0637\u0648\u0628\u0629. \u064A\u062A\u0645\u064A\u0632 \u0628\u0644\u0645\u0633\u0629 \u0646\u0647\u0627\u0626\u064A\u0629 \u0637\u0628\u064A\u0639\u064A\u0629 \u062A\u0628\u0631\u0632 \u062C\u0645\u0627\u0644 \u0623\u0644\u064A\u0627\u0641 \u0627\u0644\u062E\u0634\u0628. \u064A\u0623\u062A\u064A \u0645\u0639 \u0636\u0645\u0627\u0646 15 \u0633\u0646\u0629 \u0645\u0645\u0627 \u064A\u0639\u0643\u0633 \u062B\u0642\u062A\u0646\u0627 \u0641\u064A \u062C\u0648\u062F\u062A\u0647.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u0633\u0627\u062C \u0637\u0628\u064A\u0639\u064A \u0623\u0635\u0644\u064A" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "45 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "210 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "90 \u0633\u0645" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "40 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u062A\u0634\u0637\u064A\u0628", value: "\u0632\u064A\u062A \u0637\u0628\u064A\u0639\u064A" },
      { label: "\u0645\u0642\u0627\u0648\u0645\u0629 \u0627\u0644\u062D\u0634\u0631\u0627\u062A", value: "\u0637\u0628\u064A\u0639\u064A\u0629" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "15 \u0633\u0646\u0629" }
    ],
    dimensions: "210 \xD7 90 \u0633\u0645",
    rating: 4.8,
    reviewCount: 82,
    inStock: true,
    isNew: false,
    isBestseller: false,
    isCertified: false,
    tags: ["\u0633\u0627\u062C", "\u062F\u0627\u062E\u0644\u064A", "\u0641\u0627\u062E\u0631"],
    weight: "40 \u0643\u062C\u0645",
    warranty: "15 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-EXT-MAH-005",
    name: "\u0628\u0627\u0628 \u0631\u0626\u064A\u0633\u064A \u0641\u0627\u062E\u0631 \u0645\u062D\u0641\u0648\u0631",
    nameEn: "Luxury Carved Main Entrance Door",
    category: "exterior",
    subcategory: "exterior",
    woodType: "mahogany",
    basePrice: 2800,
    distributorPrice: 2240,
    tiers: [
      { min: 1, max: 4, price: 2800, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 2350, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 2100, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: CLASSIC_DOOR,
    images: [CLASSIC_DOOR, HERO_DOOR, WORKSHOP_IMAGE, B2B_IMAGE],
    sizes: ["100\xD7220", "110\xD7220"],
    colors: ["\u0645\u0627\u0647\u0648\u062C\u0646\u064A \u0637\u0628\u064A\u0639\u064A", "\u0645\u0627\u0647\u0648\u062C\u0646\u064A \u062F\u0627\u0643\u0646", "\u0643\u0631\u0632"],
    stock: 12,
    badge: "\u062D\u0635\u0631\u064A",
    badgeColor: "copper",
    features: [
      "\u0646\u0642\u0634 \u064A\u062F\u0648\u064A \u0641\u0627\u062E\u0631",
      "\u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u0639\u0648\u0627\u0645\u0644 \u0627\u0644\u062C\u0648\u064A\u0629",
      "\u0642\u0641\u0644 \u0623\u0645\u0627\u0646 \u0645\u062A\u0639\u062F\u062F \u0627\u0644\u0646\u0642\u0627\u0637",
      "\u0637\u0644\u0627\u0621 UV"
    ],
    description: "\u0628\u0627\u0628 \u0631\u0626\u064A\u0633\u064A \u0641\u0627\u062E\u0631 \u0645\u0646 \u062E\u0634\u0628 \u0627\u0644\u0645\u0627\u0647\u0648\u062C\u0646\u064A \u0628\u0646\u0642\u0648\u0634 \u064A\u062F\u0648\u064A\u0629 \u0641\u0646\u064A\u0629. \u0645\u0635\u0645\u0645 \u062E\u0635\u064A\u0635\u0627\u064B \u0644\u0644\u0645\u062F\u0627\u062E\u0644 \u0627\u0644\u0631\u0626\u064A\u0633\u064A\u0629 \u0648\u064A\u062A\u0645\u064A\u0632 \u0628\u0642\u0641\u0644 \u0623\u0645\u0627\u0646 \u0645\u062A\u0639\u062F\u062F \u0627\u0644\u0646\u0642\u0627\u0637 \u0648\u0637\u0644\u0627\u0621 UV \u0644\u062D\u0645\u0627\u064A\u062A\u0647 \u0645\u0646 \u0623\u0634\u0639\u0629 \u0627\u0644\u0634\u0645\u0633. \u062A\u062D\u0641\u0629 \u0641\u0646\u064A\u0629 \u062A\u062C\u0645\u0639 \u0628\u064A\u0646 \u0627\u0644\u0623\u0645\u0627\u0646 \u0648\u0627\u0644\u062C\u0645\u0627\u0644.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u0645\u0627\u0647\u0648\u062C\u0646\u064A \u0635\u0644\u0628" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "55 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "220 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "100 \u0633\u0645" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "55 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u062A\u0634\u0637\u064A\u0628", value: "\u0637\u0644\u0627\u0621 UV \u0645\u062A\u0639\u062F\u062F \u0627\u0644\u0637\u0628\u0642\u0627\u062A" },
      { label: "\u0627\u0644\u0646\u0642\u0634", value: "\u064A\u062F\u0648\u064A \u0641\u0646\u064A" },
      { label: "\u0627\u0644\u0642\u0641\u0644", value: "\u0623\u0645\u0627\u0646 \u0645\u062A\u0639\u062F\u062F \u0627\u0644\u0646\u0642\u0627\u0637" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "12 \u0633\u0646\u0629" }
    ],
    dimensions: "220 \xD7 100 \u0633\u0645",
    rating: 4.9,
    reviewCount: 43,
    inStock: true,
    isNew: false,
    isBestseller: false,
    isCertified: false,
    tags: ["\u062E\u0627\u0631\u062C\u064A", "\u0645\u062D\u0641\u0648\u0631", "\u0645\u0627\u0647\u0648\u062C\u0646\u064A", "\u0641\u0627\u062E\u0631"],
    weight: "55 \u0643\u062C\u0645",
    warranty: "12 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-EXT-TEK-006",
    name: "\u0628\u0627\u0628 \u062E\u0627\u0631\u062C\u064A \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u0639\u0648\u0627\u0645\u0644 \u0627\u0644\u062C\u0648\u064A\u0629",
    nameEn: "Weather-Resistant Exterior Door",
    category: "exterior",
    subcategory: "exterior",
    woodType: "teak",
    basePrice: 2200,
    distributorPrice: 1760,
    tiers: [
      { min: 1, max: 4, price: 2200, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 1850, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 1650, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: MODERN_DOOR,
    images: [MODERN_DOOR, HERO_DOOR, CLASSIC_DOOR, WORKSHOP_IMAGE],
    sizes: ["95\xD7215", "90\xD7210"],
    colors: ["\u0633\u0627\u062C \u0645\u0639\u0627\u0644\u062C", "\u0628\u0646\u064A \u062F\u0627\u0643\u0646"],
    stock: 28,
    badge: "",
    badgeColor: "",
    features: [
      "\u0645\u0639\u0627\u0644\u062C\u0629 \u0636\u062F \u0627\u0644\u0631\u0637\u0648\u0628\u0629",
      "\u0636\u0645\u0627\u0646 12 \u0633\u0646\u0629",
      "\u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u0623\u0634\u0639\u0629 \u0641\u0648\u0642 \u0627\u0644\u0628\u0646\u0641\u0633\u062C\u064A\u0629",
      "\u0633\u0647\u0644 \u0627\u0644\u0635\u064A\u0627\u0646\u0629"
    ],
    description: "\u0628\u0627\u0628 \u062E\u0627\u0631\u062C\u064A \u0645\u0646 \u062E\u0634\u0628 \u0627\u0644\u0633\u0627\u062C \u0627\u0644\u0645\u0639\u0627\u0644\u062C \u0636\u062F \u0627\u0644\u0631\u0637\u0648\u0628\u0629 \u0648\u0627\u0644\u0623\u0634\u0639\u0629 \u0641\u0648\u0642 \u0627\u0644\u0628\u0646\u0641\u0633\u062C\u064A\u0629. \u0645\u0635\u0645\u0645 \u0644\u062A\u062D\u0645\u0644 \u0627\u0644\u0638\u0631\u0648\u0641 \u0627\u0644\u0645\u0646\u0627\u062E\u064A\u0629 \u0627\u0644\u0642\u0627\u0633\u064A\u0629 \u0645\u0639 \u0627\u0644\u062D\u0641\u0627\u0638 \u0639\u0644\u0649 \u0645\u0638\u0647\u0631\u0647 \u0627\u0644\u0623\u0646\u064A\u0642 \u0644\u0633\u0646\u0648\u0627\u062A \u0637\u0648\u064A\u0644\u0629. \u0633\u0647\u0644 \u0627\u0644\u0635\u064A\u0627\u0646\u0629 \u0648\u064A\u0623\u062A\u064A \u0645\u0639 \u0636\u0645\u0627\u0646 12 \u0633\u0646\u0629.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u0633\u0627\u062C \u0645\u0639\u0627\u0644\u062C" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "50 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "215 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "95 \u0633\u0645" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "48 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u062A\u0634\u0637\u064A\u0628", value: "\u0637\u0644\u0627\u0621 \u0628\u062D\u0631\u064A \u0645\u0642\u0627\u0648\u0645" },
      { label: "\u062D\u0645\u0627\u064A\u0629 UV", value: "\u0646\u0639\u0645" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "12 \u0633\u0646\u0629" }
    ],
    dimensions: "215 \xD7 95 \u0633\u0645",
    rating: 4.7,
    reviewCount: 61,
    inStock: true,
    isNew: false,
    isBestseller: false,
    isCertified: false,
    tags: ["\u062E\u0627\u0631\u062C\u064A", "\u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u0637\u0642\u0633", "\u0633\u0627\u062C"],
    weight: "48 \u0643\u062C\u0645",
    warranty: "12 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-EXT-OAK-007",
    name: "\u0628\u0627\u0628 \u062E\u0627\u0631\u062C\u064A \u0628\u0646\u0627\u0641\u0630\u0629 \u062C\u0627\u0646\u0628\u064A\u0629",
    nameEn: "Exterior Door with Sidelite",
    category: "exterior",
    subcategory: "exterior",
    woodType: "oak",
    basePrice: 3200,
    distributorPrice: 2560,
    tiers: [
      { min: 1, max: 4, price: 3200, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 2700, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 2400, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: CLASSIC_DOOR,
    images: [CLASSIC_DOOR, MODERN_DOOR, HERO_DOOR, B2B_IMAGE],
    sizes: ["130\xD7220"],
    colors: ["\u0628\u0644\u0648\u0637 \u0637\u0628\u064A\u0639\u064A", "\u0628\u064A\u062C"],
    stock: 0,
    badge: "",
    badgeColor: "",
    features: ["\u0646\u0627\u0641\u0630\u0629 \u062C\u0627\u0646\u0628\u064A\u0629 \u0645\u0632\u062F\u0648\u062C\u0629", "\u0632\u062C\u0627\u062C \u0645\u0642\u0633\u0649", "\u0633\u0646\u062F\u064A\u0627\u0646 \u0635\u0644\u0628", "\u0639\u0632\u0644 \u062D\u0631\u0627\u0631\u064A"],
    description: "\u0628\u0627\u0628 \u062E\u0627\u0631\u062C\u064A \u0623\u0646\u064A\u0642 \u0645\u0639 \u0646\u0627\u0641\u0630\u0629 \u062C\u0627\u0646\u0628\u064A\u0629 \u0645\u0632\u062F\u0648\u062C\u0629 \u0645\u0646 \u0627\u0644\u0632\u062C\u0627\u062C \u0627\u0644\u0645\u0642\u0633\u0649. \u064A\u0648\u0641\u0631 \u0625\u0636\u0627\u0621\u0629 \u0637\u0628\u064A\u0639\u064A\u0629 \u0644\u0644\u0645\u062F\u062E\u0644 \u0645\u0639 \u0627\u0644\u062D\u0641\u0627\u0638 \u0639\u0644\u0649 \u0627\u0644\u062E\u0635\u0648\u0635\u064A\u0629 \u0648\u0627\u0644\u0639\u0632\u0644 \u0627\u0644\u062D\u0631\u0627\u0631\u064A. \u0645\u0635\u0646\u0648\u0639 \u0645\u0646 \u062E\u0634\u0628 \u0627\u0644\u0633\u0646\u062F\u064A\u0627\u0646 \u0627\u0644\u0635\u0644\u0628 \u0628\u062A\u0635\u0645\u064A\u0645 \u064A\u062C\u0645\u0639 \u0628\u064A\u0646 \u0627\u0644\u0648\u0638\u064A\u0641\u064A\u0629 \u0648\u0627\u0644\u062C\u0645\u0627\u0644.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u0633\u0646\u062F\u064A\u0627\u0646 \u0635\u0644\u0628" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "50 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "220 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "130 \u0633\u0645 (\u0645\u0639 \u0627\u0644\u0646\u0648\u0627\u0641\u0630)" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "62 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u0632\u062C\u0627\u062C", value: "\u0645\u0642\u0633\u0649 8 \u0645\u0645" },
      { label: "\u0627\u0644\u0639\u0632\u0644 \u0627\u0644\u062D\u0631\u0627\u0631\u064A", value: "\u0646\u0639\u0645" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "10 \u0633\u0646\u0648\u0627\u062A" }
    ],
    dimensions: "220 \xD7 130 \u0633\u0645",
    rating: 4.5,
    reviewCount: 29,
    inStock: false,
    isNew: false,
    isBestseller: false,
    isCertified: false,
    tags: ["\u062E\u0627\u0631\u062C\u064A", "\u0646\u0627\u0641\u0630\u0629 \u062C\u0627\u0646\u0628\u064A\u0629", "\u0633\u0646\u062F\u064A\u0627\u0646"],
    weight: "62 \u0643\u062C\u0645",
    warranty: "10 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-FIR-OAK-008",
    name: "\u0628\u0627\u0628 \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062D\u0631\u064A\u0642 60 \u062F\u0642\u064A\u0642\u0629",
    nameEn: "60-Minute Fire Door",
    category: "fire",
    subcategory: "fire",
    woodType: "oak",
    basePrice: 1800,
    distributorPrice: 1440,
    tiers: [
      { min: 1, max: 4, price: 1800, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 1500, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 1350, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: MODERN_DOOR,
    images: [MODERN_DOOR, CLASSIC_DOOR, B2B_IMAGE, WORKSHOP_IMAGE],
    sizes: ["90\xD7210", "80\xD7200"],
    colors: ["\u0623\u0628\u064A\u0636", "\u0628\u064A\u062C", "\u0631\u0645\u0627\u062F\u064A"],
    stock: 40,
    badge: "\u0645\u0639\u062A\u0645\u062F",
    badgeColor: "red",
    features: [
      "\u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062D\u0631\u064A\u0642 60 \u062F\u0642\u064A\u0642\u0629",
      "\u0634\u0647\u0627\u062F\u0629 UL \u0645\u0639\u062A\u0645\u062F\u0629",
      "\u0625\u063A\u0644\u0627\u0642 \u0630\u0627\u062A\u064A",
      "\u0645\u0627\u0646\u0639 \u062F\u062E\u0627\u0646"
    ],
    description: "\u0628\u0627\u0628 \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062D\u0631\u064A\u0642 \u0644\u0645\u062F\u0629 60 \u062F\u0642\u064A\u0642\u0629 \u062D\u0627\u0635\u0644 \u0639\u0644\u0649 \u0634\u0647\u0627\u062F\u0629 UL \u0627\u0644\u0645\u0639\u062A\u0645\u062F\u0629 \u062F\u0648\u0644\u064A\u0627\u064B. \u0645\u0632\u0648\u062F \u0628\u0646\u0638\u0627\u0645 \u0625\u063A\u0644\u0627\u0642 \u0630\u0627\u062A\u064A \u0648\u0645\u0627\u0646\u0639 \u062F\u062E\u0627\u0646. \u0645\u062B\u0627\u0644\u064A \u0644\u0644\u0645\u0628\u0627\u0646\u064A \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629 \u0648\u0627\u0644\u0633\u0643\u0646\u064A\u0629 \u0627\u0644\u062A\u064A \u062A\u062A\u0637\u0644\u0628 \u0645\u0639\u0627\u064A\u064A\u0631 \u0627\u0644\u0633\u0644\u0627\u0645\u0629 \u0627\u0644\u0639\u0627\u0644\u064A\u0629.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u0633\u0646\u062F\u064A\u0627\u0646 \u0645\u0639 \u062D\u0634\u0648 \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062D\u0631\u064A\u0642" },
      { label: "\u0645\u0642\u0627\u0648\u0645\u0629 \u0627\u0644\u062D\u0631\u064A\u0642", value: "60 \u062F\u0642\u064A\u0642\u0629" },
      { label: "\u0627\u0644\u0634\u0647\u0627\u062F\u0627\u062A", value: "UL, EN 1634-1" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "50 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "210 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "90 \u0633\u0645" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "45 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u0625\u063A\u0644\u0627\u0642", value: "\u0630\u0627\u062A\u064A \u0647\u064A\u062F\u0631\u0648\u0644\u064A\u0643\u064A" },
      { label: "\u0645\u0627\u0646\u0639 \u0627\u0644\u062F\u062E\u0627\u0646", value: "\u0646\u0639\u0645 - \u0645\u062F\u0645\u062C" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "10 \u0633\u0646\u0648\u0627\u062A" }
    ],
    dimensions: "210 \xD7 90 \u0633\u0645",
    rating: 4.9,
    reviewCount: 95,
    inStock: true,
    isNew: false,
    isBestseller: false,
    isCertified: true,
    tags: ["\u062D\u0631\u064A\u0642", "\u0645\u0639\u062A\u0645\u062F", "\u0623\u0645\u0627\u0646"],
    weight: "45 \u0643\u062C\u0645",
    warranty: "10 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-FIR-OAK-009",
    name: "\u0628\u0627\u0628 \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062D\u0631\u064A\u0642 90 \u062F\u0642\u064A\u0642\u0629",
    nameEn: "90-Minute Fire Door",
    category: "fire",
    subcategory: "fire",
    woodType: "oak",
    basePrice: 2400,
    distributorPrice: 1920,
    tiers: [
      { min: 1, max: 4, price: 2400, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 2e3, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 1800, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: CLASSIC_DOOR,
    images: [CLASSIC_DOOR, MODERN_DOOR, B2B_IMAGE, WORKSHOP_IMAGE],
    sizes: ["90\xD7210", "100\xD7220"],
    colors: ["\u0623\u0628\u064A\u0636", "\u0631\u0645\u0627\u062F\u064A"],
    stock: 22,
    badge: "\u0645\u0639\u062A\u0645\u062F",
    badgeColor: "red",
    features: [
      "\u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062D\u0631\u064A\u0642 90 \u062F\u0642\u064A\u0642\u0629",
      "\u0634\u0647\u0627\u062F\u0629 ISO \u0645\u0639\u062A\u0645\u062F\u0629",
      "\u0625\u063A\u0644\u0627\u0642 \u0630\u0627\u062A\u064A \u0645\u0632\u062F\u0648\u062C",
      "\u0639\u0632\u0644 \u062D\u0631\u0627\u0631\u064A \u0639\u0627\u0644\u064A"
    ],
    description: "\u0628\u0627\u0628 \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062D\u0631\u064A\u0642 \u0644\u0645\u062F\u0629 90 \u062F\u0642\u064A\u0642\u0629 \u0628\u0623\u0639\u0644\u0649 \u0645\u0639\u0627\u064A\u064A\u0631 \u0627\u0644\u0633\u0644\u0627\u0645\u0629. \u062D\u0627\u0635\u0644 \u0639\u0644\u0649 \u0634\u0647\u0627\u062F\u0629 ISO \u0648\u0645\u0632\u0648\u062F \u0628\u0646\u0638\u0627\u0645 \u0625\u063A\u0644\u0627\u0642 \u0630\u0627\u062A\u064A \u0645\u0632\u062F\u0648\u062C \u0648\u0639\u0632\u0644 \u062D\u0631\u0627\u0631\u064A \u0639\u0627\u0644\u064A. \u0627\u0644\u062E\u064A\u0627\u0631 \u0627\u0644\u0623\u0645\u062B\u0644 \u0644\u0644\u0645\u0646\u0634\u0622\u062A \u0627\u0644\u062A\u064A \u062A\u062A\u0637\u0644\u0628 \u0623\u0642\u0635\u0649 \u062F\u0631\u062C\u0627\u062A \u0627\u0644\u062D\u0645\u0627\u064A\u0629.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u0633\u0646\u062F\u064A\u0627\u0646 \u0645\u0639 \u062D\u0634\u0648 \u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u062D\u0631\u064A\u0642" },
      { label: "\u0645\u0642\u0627\u0648\u0645\u0629 \u0627\u0644\u062D\u0631\u064A\u0642", value: "90 \u062F\u0642\u064A\u0642\u0629" },
      { label: "\u0627\u0644\u0634\u0647\u0627\u062F\u0627\u062A", value: "ISO 3008, EN 1634-1" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "55 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "210 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "90 \u0633\u0645" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "52 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u0625\u063A\u0644\u0627\u0642", value: "\u0630\u0627\u062A\u064A \u0645\u0632\u062F\u0648\u062C" },
      { label: "\u0627\u0644\u0639\u0632\u0644 \u0627\u0644\u062D\u0631\u0627\u0631\u064A", value: "\u0639\u0627\u0644\u064A" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "10 \u0633\u0646\u0648\u0627\u062A" }
    ],
    dimensions: "210 \xD7 90 \u0633\u0645",
    rating: 4.9,
    reviewCount: 67,
    inStock: true,
    isNew: false,
    isBestseller: false,
    isCertified: true,
    tags: ["\u062D\u0631\u064A\u0642", "\u0645\u0639\u062A\u0645\u062F", "\u0623\u0645\u0627\u0646", "90 \u062F\u0642\u064A\u0642\u0629"],
    weight: "52 \u0643\u062C\u0645",
    warranty: "10 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-ACO-WAL-010",
    name: "\u0628\u0627\u0628 \u0639\u0627\u0632\u0644 \u0644\u0644\u0635\u0648\u062A - \u062F\u0631\u062C\u0629 \u0627\u062D\u062A\u0631\u0627\u0641\u064A\u0629",
    nameEn: "Professional Acoustic Door",
    category: "acoustic",
    subcategory: "acoustic",
    woodType: "walnut",
    basePrice: 2100,
    distributorPrice: 1680,
    tiers: [
      { min: 1, max: 4, price: 2100, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 1750, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 1550, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: MODERN_DOOR,
    images: [MODERN_DOOR, CLASSIC_DOOR, HERO_DOOR, WORKSHOP_IMAGE],
    sizes: ["90\xD7210", "100\xD7210"],
    colors: ["\u062C\u0648\u0632 \u062F\u0627\u0643\u0646", "\u0631\u0645\u0627\u062F\u064A \u0645\u0637\u0641\u064A"],
    stock: 15,
    badge: "\u0627\u062D\u062A\u0631\u0627\u0641\u064A",
    badgeColor: "oak",
    features: [
      "\u0639\u0632\u0644 \u0635\u0648\u062A\u064A 45 \u062F\u064A\u0633\u064A\u0628\u0644",
      "\u0645\u0646\u0627\u0633\u0628 \u0644\u0644\u0627\u0633\u062A\u0648\u062F\u064A\u0648\u0647\u0627\u062A",
      "\u0637\u0628\u0642\u0627\u062A \u0645\u062A\u0639\u062F\u062F\u0629",
      "\u0645\u0627\u0646\u0639 \u0635\u0648\u062A \u0645\u0637\u0627\u0637\u064A"
    ],
    description: "\u0628\u0627\u0628 \u0639\u0627\u0632\u0644 \u0644\u0644\u0635\u0648\u062A \u0628\u062F\u0631\u062C\u0629 \u0627\u062D\u062A\u0631\u0627\u0641\u064A\u0629 \u064A\u0648\u0641\u0631 \u0639\u0632\u0644\u0627\u064B \u0635\u0648\u062A\u064A\u0627\u064B \u064A\u0635\u0644 \u0625\u0644\u0649 45 \u062F\u064A\u0633\u064A\u0628\u0644. \u0645\u0635\u0645\u0645 \u062E\u0635\u064A\u0635\u0627\u064B \u0644\u0644\u0627\u0633\u062A\u0648\u062F\u064A\u0648\u0647\u0627\u062A \u0648\u063A\u0631\u0641 \u0627\u0644\u0627\u062C\u062A\u0645\u0627\u0639\u0627\u062A \u0648\u0627\u0644\u0645\u0643\u0627\u062A\u0628 \u0627\u0644\u062A\u0646\u0641\u064A\u0630\u064A\u0629. \u064A\u062A\u0643\u0648\u0646 \u0645\u0646 \u0637\u0628\u0642\u0627\u062A \u0645\u062A\u0639\u062F\u062F\u0629 \u0645\u0639 \u0645\u0627\u0646\u0639 \u0635\u0648\u062A \u0645\u0637\u0627\u0637\u064A \u0645\u062D\u064A\u0637\u064A.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u062C\u0648\u0632 \u0645\u0639 \u062D\u0634\u0648 \u0639\u0627\u0632\u0644" },
      { label: "\u0627\u0644\u0639\u0632\u0644 \u0627\u0644\u0635\u0648\u062A\u064A", value: "45 \u062F\u064A\u0633\u064A\u0628\u0644 (STC 45)" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "55 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "210 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "90 \u0633\u0645" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "48 \u0643\u062C\u0645" },
      { label: "\u0645\u0627\u0646\u0639 \u0627\u0644\u0635\u0648\u062A", value: "\u0645\u0637\u0627\u0637\u064A \u0645\u062D\u064A\u0637\u064A" },
      { label: "\u0627\u0644\u0637\u0628\u0642\u0627\u062A", value: "5 \u0637\u0628\u0642\u0627\u062A \u0639\u0627\u0632\u0644\u0629" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "10 \u0633\u0646\u0648\u0627\u062A" }
    ],
    dimensions: "210 \xD7 90 \u0633\u0645",
    rating: 4.8,
    reviewCount: 44,
    inStock: true,
    isNew: false,
    isBestseller: false,
    isCertified: false,
    tags: ["\u0639\u0627\u0632\u0644 \u0644\u0644\u0635\u0648\u062A", "\u0627\u0633\u062A\u0648\u062F\u064A\u0648", "\u0627\u062D\u062A\u0631\u0627\u0641\u064A"],
    weight: "48 \u0643\u062C\u0645",
    warranty: "10 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-ACO-PIN-011",
    name: "\u0628\u0627\u0628 \u0639\u0627\u0632\u0644 \u0644\u0644\u0635\u0648\u062A - \u0644\u0644\u0645\u0646\u0627\u0632\u0644",
    nameEn: "Residential Acoustic Door",
    category: "acoustic",
    subcategory: "acoustic",
    woodType: "pine",
    basePrice: 1550,
    distributorPrice: 1240,
    tiers: [
      { min: 1, max: 4, price: 1550, label: "1-4 \u0623\u0628\u0648\u0627\u0628" },
      { min: 5, max: 9, price: 1280, label: "5-9 \u0623\u0628\u0648\u0627\u0628" },
      { min: 10, max: null, price: 1100, label: "10+ \u0623\u0628\u0648\u0627\u0628" }
    ],
    image: CLASSIC_DOOR,
    images: [CLASSIC_DOOR, MODERN_DOOR, HERO_DOOR, WORKSHOP_IMAGE],
    sizes: ["90\xD7210", "80\xD7200"],
    colors: ["\u0623\u0628\u064A\u0636", "\u0628\u064A\u062C", "\u0631\u0645\u0627\u062F\u064A \u0641\u0627\u062A\u062D"],
    stock: 35,
    badge: "",
    badgeColor: "",
    features: [
      "\u0639\u0632\u0644 \u0635\u0648\u062A\u064A 38 \u062F\u064A\u0633\u064A\u0628\u0644",
      "\u0645\u0646\u0627\u0633\u0628 \u0644\u0644\u063A\u0631\u0641 \u0627\u0644\u0633\u0643\u0646\u064A\u0629",
      "\u062A\u0635\u0645\u064A\u0645 \u0623\u0646\u064A\u0642",
      "\u0633\u0647\u0644 \u0627\u0644\u062A\u0631\u0643\u064A\u0628"
    ],
    description: "\u0628\u0627\u0628 \u0639\u0627\u0632\u0644 \u0644\u0644\u0635\u0648\u062A \u0645\u0635\u0645\u0645 \u0644\u0644\u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u0627\u0644\u0633\u0643\u0646\u064A \u0628\u0639\u0632\u0644 \u0635\u0648\u062A\u064A 38 \u062F\u064A\u0633\u064A\u0628\u0644. \u064A\u0648\u0641\u0631 \u0627\u0644\u0647\u062F\u0648\u0621 \u0648\u0627\u0644\u062E\u0635\u0648\u0635\u064A\u0629 \u0644\u0644\u063A\u0631\u0641 \u0627\u0644\u0633\u0643\u0646\u064A\u0629 \u0628\u062A\u0635\u0645\u064A\u0645 \u0623\u0646\u064A\u0642 \u0648\u0633\u0639\u0631 \u0645\u0646\u0627\u0633\u0628. \u0633\u0647\u0644 \u0627\u0644\u062A\u0631\u0643\u064A\u0628 \u0648\u0645\u062A\u0648\u0641\u0631 \u0628\u0639\u062F\u0629 \u0623\u0644\u0648\u0627\u0646.",
    specs: [
      { label: "\u0646\u0648\u0639 \u0627\u0644\u062E\u0634\u0628", value: "\u0635\u0646\u0648\u0628\u0631 \u0645\u0639 \u062D\u0634\u0648 \u0639\u0627\u0632\u0644" },
      { label: "\u0627\u0644\u0639\u0632\u0644 \u0627\u0644\u0635\u0648\u062A\u064A", value: "38 \u062F\u064A\u0633\u064A\u0628\u0644 (STC 38)" },
      { label: "\u0627\u0644\u0633\u0645\u0627\u0643\u0629", value: "45 \u0645\u0645" },
      { label: "\u0627\u0644\u0627\u0631\u062A\u0641\u0627\u0639", value: "210 \u0633\u0645" },
      { label: "\u0627\u0644\u0639\u0631\u0636", value: "90 \u0633\u0645" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "38 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "8 \u0633\u0646\u0648\u0627\u062A" }
    ],
    dimensions: "210 \xD7 90 \u0633\u0645",
    rating: 4.6,
    reviewCount: 33,
    inStock: true,
    isNew: false,
    isBestseller: false,
    isCertified: false,
    tags: ["\u0639\u0627\u0632\u0644 \u0644\u0644\u0635\u0648\u062A", "\u0633\u0643\u0646\u064A", "\u0635\u0646\u0648\u0628\u0631"],
    weight: "38 \u0643\u062C\u0645",
    warranty: "8 \u0633\u0646\u0648\u0627\u062A"
  },
  {
    sku: "SND-ACC-STL-012",
    name: "\u0637\u0642\u0645 \u0645\u0642\u0627\u0628\u0636 \u0648\u0623\u0642\u0641\u0627\u0644 \u0641\u0627\u062E\u0631\u0629",
    nameEn: "Luxury Hardware Set",
    category: "accessories",
    subcategory: "accessories",
    woodType: "oak",
    basePrice: 380,
    distributorPrice: 304,
    tiers: [
      { min: 1, max: 4, price: 380, label: "1-4 \u0637\u0642\u0645" },
      { min: 5, max: 9, price: 310, label: "5-9 \u0637\u0642\u0645" },
      { min: 10, max: null, price: 270, label: "10+ \u0637\u0642\u0645" }
    ],
    image: MODERN_DOOR,
    images: [MODERN_DOOR, CLASSIC_DOOR, WORKSHOP_IMAGE, B2B_IMAGE],
    sizes: ["\u0642\u064A\u0627\u0633\u064A"],
    colors: ["\u0641\u0636\u064A \u0645\u0635\u0642\u0648\u0644", "\u0630\u0647\u0628\u064A \u0645\u0637\u0641\u064A", "\u0623\u0633\u0648\u062F \u0645\u0637\u0641\u064A"],
    stock: 120,
    badge: "\u0645\u062C\u0645\u0648\u0639\u0629",
    badgeColor: "copper",
    features: ["\u0633\u062A\u0627\u0646\u0644\u0633 \u0633\u062A\u064A\u0644 304", "\u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u0635\u062F\u0623", "\u0636\u0645\u0627\u0646 5 \u0633\u0646\u0648\u0627\u062A", "\u0633\u0647\u0644 \u0627\u0644\u062A\u0631\u0643\u064A\u0628"],
    description: "\u0637\u0642\u0645 \u0645\u0642\u0627\u0628\u0636 \u0648\u0623\u0642\u0641\u0627\u0644 \u0641\u0627\u062E\u0631\u0629 \u0645\u0646 \u0627\u0644\u0633\u062A\u0627\u0646\u0644\u0633 \u0633\u062A\u064A\u0644 304 \u0627\u0644\u0645\u0642\u0627\u0648\u0645 \u0644\u0644\u0635\u062F\u0623. \u064A\u0634\u0645\u0644 \u0627\u0644\u0637\u0642\u0645 \u0645\u0642\u0628\u0636\u060C \u0642\u0641\u0644\u060C \u0648\u0645\u0641\u0635\u0644\u0627\u062A \u0628\u062A\u0635\u0645\u064A\u0645 \u0639\u0635\u0631\u064A \u0623\u0646\u064A\u0642. \u0633\u0647\u0644 \u0627\u0644\u062A\u0631\u0643\u064A\u0628 \u0648\u0645\u062A\u0648\u0627\u0641\u0642 \u0645\u0639 \u062C\u0645\u064A\u0639 \u0623\u0646\u0648\u0627\u0639 \u0627\u0644\u0623\u0628\u0648\u0627\u0628.",
    specs: [
      { label: "\u0627\u0644\u0645\u0627\u062F\u0629", value: "\u0633\u062A\u0627\u0646\u0644\u0633 \u0633\u062A\u064A\u0644 304" },
      { label: "\u0627\u0644\u062A\u0634\u0637\u064A\u0628", value: "\u0645\u0635\u0642\u0648\u0644 / \u0645\u0637\u0641\u064A" },
      { label: "\u0645\u062D\u062A\u0648\u064A\u0627\u062A \u0627\u0644\u0637\u0642\u0645", value: "\u0645\u0642\u0628\u0636 + \u0642\u0641\u0644 + \u0645\u0641\u0635\u0644\u0627\u062A" },
      { label: "\u0627\u0644\u062A\u0648\u0627\u0641\u0642", value: "\u062C\u0645\u064A\u0639 \u0623\u0646\u0648\u0627\u0639 \u0627\u0644\u0623\u0628\u0648\u0627\u0628" },
      { label: "\u0627\u0644\u0648\u0632\u0646", value: "2.5 \u0643\u062C\u0645" },
      { label: "\u0627\u0644\u0636\u0645\u0627\u0646", value: "5 \u0633\u0646\u0648\u0627\u062A" }
    ],
    dimensions: "\u0645\u062A\u0639\u062F\u062F \u0627\u0644\u0623\u062D\u062C\u0627\u0645",
    rating: 4.7,
    reviewCount: 156,
    inStock: true,
    isNew: false,
    isBestseller: false,
    isCertified: false,
    tags: ["\u0645\u0633\u062A\u0644\u0632\u0645\u0627\u062A", "\u0645\u0642\u0627\u0628\u0636", "\u0623\u0642\u0641\u0627\u0644", "\u0633\u062A\u0627\u0646\u0644\u0633"],
    weight: "2.5 \u0643\u062C\u0645",
    warranty: "5 \u0633\u0646\u0648\u0627\u062A"
  }
];
var ProductCreateInput = z24.object({
  sku: z24.string().min(1),
  name: z24.string().min(1),
  nameEn: z24.string().default(""),
  category: z24.string().min(1),
  subcategory: z24.string().default(""),
  woodType: z24.string().default("oak"),
  basePrice: z24.number().int().min(0),
  distributorPrice: z24.number().int().min(0),
  stock: z24.number().int().min(0).default(0),
  description: z24.string().default(""),
  image: z24.string().default(""),
  sizes: z24.array(z24.string()).default([]),
  colors: z24.array(z24.string()).default([]),
  tiers: z24.any().optional(),
  images: z24.array(z24.string()).optional(),
  badge: z24.string().optional(),
  badgeColor: z24.string().optional(),
  features: z24.array(z24.string()).optional(),
  specs: z24.any().optional(),
  dimensions: z24.string().optional(),
  inStock: z24.boolean().default(true),
  isNew: z24.boolean().default(false),
  isBestseller: z24.boolean().default(false),
  isCertified: z24.boolean().default(false),
  tags: z24.array(z24.string()).optional(),
  weight: z24.string().optional(),
  warranty: z24.string().optional(),
  options: z24.any().optional()
});
var ProductUpdateInput = ProductCreateInput.partial().extend({
  id: z24.number().int()
});
function parseJson(val, fallback) {
  if (val === null || val === void 0) return fallback;
  if (typeof val === "string") {
    try {
      return JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  return val;
}
function mapRow(row) {
  return {
    id: String(row.id),
    sku: row.sku,
    name: row.name,
    nameEn: row.nameEn,
    category: row.category,
    subcategory: row.subcategory,
    woodType: row.woodType,
    status: row.status,
    basePrice: row.basePrice,
    distributorPrice: row.distributorPrice,
    tiers: parseJson(row.tiers, []),
    image: row.image,
    images: parseJson(row.images, []),
    sizes: parseJson(row.sizes, []),
    colors: parseJson(row.colors, []),
    stock: row.stock,
    badge: row.badge ?? "",
    badgeColor: row.badgeColor || void 0,
    features: parseJson(row.features, []),
    description: row.description,
    specs: parseJson(row.specs, []),
    dimensions: row.dimensions ?? "",
    rating: row.rating,
    reviewCount: row.reviewCount,
    inStock: row.inStock,
    isNew: row.isNew,
    isBestseller: row.isBestseller,
    isCertified: row.isCertified,
    tags: parseJson(row.tags, []),
    weight: row.weight ?? "",
    warranty: row.warranty ?? "",
    options: parseJson(row.options, void 0),
    reviews: [],
    // reviews are static, not stored in DB
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
var productsRouter = router({
  // ── Public: list all active products ──────────────────────────────────────
  list: publicProcedure.query(async () => {
    const rows = await db.select().from(schema_exports.products).where(eq31(schema_exports.products.status, "active")).orderBy(asc5(schema_exports.products.id));
    return rows.map(mapRow);
  }),
  // ── Public: get single product by numeric ID or SKU ───────────────────────
  getById: publicProcedure.input(z24.object({ id: z24.string() })).query(async ({ input }) => {
    const numericId = parseInt(input.id, 10);
    const rows = isNaN(numericId) ? await db.select().from(schema_exports.products).where(eq31(schema_exports.products.sku, input.id)) : await db.select().from(schema_exports.products).where(eq31(schema_exports.products.id, numericId));
    if (!rows.length) return null;
    return mapRow(rows[0]);
  }),
  // ── Admin: list all products (active + archived) ──────────────────────────
  adminList: adminProcedure.query(async () => {
    const rows = await db.select().from(schema_exports.products).orderBy(desc21(schema_exports.products.updatedAt));
    return rows.map(mapRow);
  }),
  // ── Admin: create product ─────────────────────────────────────────────────
  create: adminProcedure.input(ProductCreateInput).mutation(async ({ input }) => {
    const now = Date.now();
    const tiers = input.tiers ?? [
      { min: 1, max: 4, price: input.basePrice, label: "1-4 \u0642\u0637\u0639\u0629" },
      {
        min: 5,
        max: 9,
        price: Math.round(input.basePrice * 0.85),
        label: "5-9 \u0642\u0637\u0639\u0629"
      },
      {
        min: 10,
        max: null,
        price: Math.round(input.basePrice * 0.75),
        label: "10+ \u0642\u0637\u0639\u0629"
      }
    ];
    const [result] = await db.insert(schema_exports.products).values({
      sku: input.sku,
      name: input.name,
      nameEn: input.nameEn,
      category: input.category,
      subcategory: input.subcategory || input.category,
      woodType: input.woodType,
      status: "active",
      basePrice: input.basePrice,
      distributorPrice: input.distributorPrice,
      tiers,
      image: input.image,
      images: input.images ?? [],
      sizes: input.sizes,
      colors: input.colors,
      stock: input.stock,
      badge: input.badge ?? "",
      badgeColor: input.badgeColor ?? "",
      features: input.features ?? [],
      description: input.description,
      specs: input.specs ?? [],
      dimensions: input.dimensions ?? "",
      rating: 0,
      reviewCount: 0,
      inStock: input.stock > 0,
      isNew: input.isNew,
      isBestseller: input.isBestseller,
      isCertified: input.isCertified,
      tags: input.tags ?? [],
      weight: input.weight ?? "",
      warranty: input.warranty ?? "",
      options: input.options ?? null,
      createdAt: now,
      updatedAt: now
    });
    const id = result.insertId;
    const [row] = await db.select().from(schema_exports.products).where(eq31(schema_exports.products.id, id));
    return mapRow(row);
  }),
  // ── Admin: update product ─────────────────────────────────────────────────
  update: adminProcedure.input(ProductUpdateInput).mutation(async ({ input }) => {
    const { id, ...rest } = input;
    const now = Date.now();
    const updateData = { updatedAt: now };
    if (rest.name !== void 0) updateData.name = rest.name;
    if (rest.nameEn !== void 0) updateData.nameEn = rest.nameEn;
    if (rest.category !== void 0) {
      updateData.category = rest.category;
      updateData.subcategory = rest.subcategory || rest.category;
    }
    if (rest.subcategory !== void 0)
      updateData.subcategory = rest.subcategory;
    if (rest.woodType !== void 0) updateData.woodType = rest.woodType;
    if (rest.basePrice !== void 0) {
      updateData.basePrice = rest.basePrice;
      if (rest.tiers === void 0) {
        const [existing] = await db.select().from(schema_exports.products).where(eq31(schema_exports.products.id, id));
        if (existing) {
          const oldTiers = parseJson(existing.tiers, []);
          const oldBase = existing.basePrice || rest.basePrice;
          const ratio = rest.basePrice / oldBase;
          if (oldTiers.length > 0) {
            updateData.tiers = oldTiers.map((t2) => ({
              ...t2,
              price: Math.round(t2.price * ratio)
            }));
          } else {
            updateData.tiers = [
              {
                min: 1,
                max: null,
                price: rest.basePrice,
                label: "\u0633\u0639\u0631 \u0627\u0644\u0648\u062D\u062F\u0629"
              }
            ];
          }
        }
      }
    }
    if (rest.distributorPrice !== void 0)
      updateData.distributorPrice = rest.distributorPrice;
    if (rest.tiers !== void 0) updateData.tiers = rest.tiers;
    if (rest.image !== void 0) updateData.image = rest.image;
    if (rest.images !== void 0) updateData.images = rest.images;
    if (rest.sizes !== void 0) updateData.sizes = rest.sizes;
    if (rest.colors !== void 0) updateData.colors = rest.colors;
    if (rest.stock !== void 0) {
      updateData.stock = rest.stock;
      updateData.inStock = rest.stock > 0;
    }
    if (rest.badge !== void 0) updateData.badge = rest.badge;
    if (rest.badgeColor !== void 0)
      updateData.badgeColor = rest.badgeColor;
    if (rest.features !== void 0) updateData.features = rest.features;
    if (rest.description !== void 0)
      updateData.description = rest.description;
    if (rest.specs !== void 0) updateData.specs = rest.specs;
    if (rest.dimensions !== void 0)
      updateData.dimensions = rest.dimensions;
    if (rest.isNew !== void 0) updateData.isNew = rest.isNew;
    if (rest.isBestseller !== void 0)
      updateData.isBestseller = rest.isBestseller;
    if (rest.isCertified !== void 0)
      updateData.isCertified = rest.isCertified;
    if (rest.tags !== void 0) updateData.tags = rest.tags;
    if (rest.weight !== void 0) updateData.weight = rest.weight;
    if (rest.warranty !== void 0) updateData.warranty = rest.warranty;
    if (rest.options !== void 0) updateData.options = rest.options;
    await db.update(schema_exports.products).set(updateData).where(eq31(schema_exports.products.id, id));
    const [row] = await db.select().from(schema_exports.products).where(eq31(schema_exports.products.id, id));
    return mapRow(row);
  }),
  // ── Admin: update status (archive / activate) ─────────────────────────────
  updateStatus: adminProcedure.input(
    z24.object({ id: z24.number().int(), status: z24.enum(["active", "archived"]) })
  ).mutation(async ({ input }) => {
    await db.update(schema_exports.products).set({ status: input.status, updatedAt: Date.now() }).where(eq31(schema_exports.products.id, input.id));
    return { success: true };
  }),
  // ── Admin: duplicate product ───────────────────────────────────────────────
  duplicate: adminProcedure.input(
    z24.object({
      id: z24.number().int(),
      name: z24.string().min(1),
      sku: z24.string().min(1)
    })
  ).mutation(async ({ input }) => {
    const [src] = await db.select().from(schema_exports.products).where(eq31(schema_exports.products.id, input.id));
    if (!src) throw new Error("Product not found");
    const now = Date.now();
    const [result] = await db.insert(schema_exports.products).values({
      ...src,
      id: void 0,
      sku: input.sku,
      name: input.name,
      nameEn: `Copy of ${src.nameEn || src.name}`,
      status: "active",
      stock: 0,
      inStock: false,
      createdAt: now,
      updatedAt: now
    });
    const newId = result.insertId;
    const [row] = await db.select().from(schema_exports.products).where(eq31(schema_exports.products.id, newId));
    return mapRow(row);
  }),
  // ── Admin: seed 12 products from static data ──────────────────────────────
  seed: adminProcedure.mutation(async () => {
    const existing = await db.select({ sku: schema_exports.products.sku }).from(schema_exports.products);
    const existingSkus = new Set(existing.map((r) => r.sku));
    let inserted = 0;
    const now = Date.now();
    for (const p of SEED_PRODUCTS) {
      if (existingSkus.has(p.sku)) continue;
      await db.insert(schema_exports.products).values({
        sku: p.sku,
        name: p.name,
        nameEn: p.nameEn,
        category: p.category,
        subcategory: p.subcategory,
        woodType: p.woodType,
        status: "active",
        basePrice: p.basePrice,
        distributorPrice: p.distributorPrice,
        tiers: p.tiers,
        image: p.image,
        images: p.images,
        sizes: p.sizes,
        colors: p.colors,
        stock: p.stock,
        badge: p.badge,
        badgeColor: p.badgeColor,
        features: p.features,
        description: p.description,
        specs: p.specs,
        dimensions: p.dimensions,
        rating: p.rating,
        reviewCount: p.reviewCount,
        inStock: p.inStock,
        isNew: p.isNew,
        isBestseller: p.isBestseller,
        isCertified: p.isCertified,
        tags: p.tags,
        weight: p.weight,
        warranty: p.warranty,
        options: null,
        createdAt: now,
        updatedAt: now
      });
      inserted++;
    }
    return { inserted, skipped: SEED_PRODUCTS.length - inserted };
  })
});

// server/production.router.ts
import { z as z25 } from "zod/v4";
import { eq as eq32, desc as desc22 } from "drizzle-orm";
var DEFAULT_LINES = [
  {
    lineId: "door_line",
    nameAr: "\u062E\u0637 \u0627\u0644\u0623\u0628\u0648\u0627\u0628",
    nameEn: "Door Line",
    dailyCapacity: 30
  },
  {
    lineId: "frame_line",
    nameAr: "\u062E\u0637 \u0627\u0644\u0625\u0637\u0627\u0631\u0627\u062A",
    nameEn: "Frame Line",
    dailyCapacity: 40
  },
  {
    lineId: "accessories",
    nameAr: "\u0642\u0633\u0645 \u0627\u0644\u0625\u0643\u0633\u0633\u0648\u0627\u0631\u0627\u062A",
    nameEn: "Accessories",
    dailyCapacity: 60
  },
  {
    lineId: "qc",
    nameAr: "\u0636\u0628\u0637 \u0627\u0644\u062C\u0648\u062F\u0629",
    nameEn: "Quality Control",
    dailyCapacity: 50
  },
  {
    lineId: "packing",
    nameAr: "\u0627\u0644\u062A\u063A\u0644\u064A\u0641",
    nameEn: "Packing",
    dailyCapacity: 35
  }
];
var productionRouter = router({
  // ── جلب إعدادات الطاقة لجميع الخطوط ────────────────────────
  getCapacity: adminProcedure.query(async () => {
    const rows = await db.query.productionLines.findMany();
    if (rows.length === 0) {
      return DEFAULT_LINES.map((l) => ({
        ...l,
        id: 0,
        workDaysPerWeek: 6,
        shiftHours: 8,
        isActive: true,
        notes: null,
        updatedAt: Date.now()
      }));
    }
    return rows;
  }),
  // ── تحديث طاقة خط معين ──────────────────────────────────────
  upsertLine: adminProcedure.input(
    z25.object({
      lineId: z25.string().min(1),
      nameAr: z25.string().min(1),
      nameEn: z25.string().default(""),
      dailyCapacity: z25.number().int().min(1).max(999),
      workDaysPerWeek: z25.number().int().min(1).max(7).default(6),
      shiftHours: z25.number().int().min(1).max(24).default(8),
      isActive: z25.boolean().default(true),
      notes: z25.string().optional()
    })
  ).mutation(async ({ input }) => {
    const now = Date.now();
    const existing = await db.query.productionLines.findFirst({
      where: eq32(schema_exports.productionLines.lineId, input.lineId)
    });
    if (existing) {
      await db.update(schema_exports.productionLines).set({ ...input, notes: input.notes ?? null, updatedAt: now }).where(eq32(schema_exports.productionLines.lineId, input.lineId));
    } else {
      await db.insert(schema_exports.productionLines).values({
        ...input,
        notes: input.notes ?? null,
        updatedAt: now
      });
    }
    return { success: true };
  }),
  // ── حساب موعد التسليم المتوقع ────────────────────────────────
  // الأداة الرئيسية: بناءً على عدد الأبواب والأولوية والطاقة المتاحة
  estimateDelivery: adminProcedure.input(
    z25.object({
      totalDoors: z25.number().int().min(1),
      priority: z25.enum(["normal", "urgent", "vip"]).default("normal"),
      startDate: z25.string().optional()
      // YYYY-MM-DD، الافتراضي اليوم
    })
  ).query(async ({ input }) => {
    const lines = await db.query.productionLines.findMany();
    const getCapacity = (lineId) => {
      const row = lines.find((l) => l.lineId === lineId);
      if (row) return row.isActive ? row.dailyCapacity : 0;
      const def = DEFAULT_LINES.find((l) => l.lineId === lineId);
      return def ? def.dailyCapacity : 20;
    };
    const activeOrders = await db.query.workOrders.findMany();
    const inProgressOrders = activeOrders.filter(
      (o) => o.status === "in_progress" || o.status === "issued"
    );
    const lineLoad = {};
    for (const wo of inProgressOrders) {
      const tasks = Array.isArray(wo.deptTasks) ? wo.deptTasks : [];
      for (const t2 of tasks) {
        if (t2.deptId) {
          lineLoad[t2.deptId] = (lineLoad[t2.deptId] ?? 0) + (t2.quantity - t2.completedQty);
        }
      }
    }
    const priorityFactor = input.priority === "vip" ? 1.5 : input.priority === "urgent" ? 1.25 : 1;
    const stages = [
      "door_line",
      "frame_line",
      "accessories",
      "qc",
      "packing"
    ];
    const bottlenecks = [];
    for (const lineId of stages) {
      const cap = getCapacity(lineId) * priorityFactor;
      if (cap <= 0) continue;
      const currentLoad = lineLoad[lineId] ?? 0;
      const totalUnits = currentLoad + input.totalDoors;
      const daysNeeded = Math.ceil(totalUnits / cap);
      const lineMeta = DEFAULT_LINES.find((l) => l.lineId === lineId);
      bottlenecks.push({
        lineId,
        nameAr: lineMeta?.nameAr ?? lineId,
        daysNeeded
      });
    }
    const maxDays = Math.max(...bottlenecks.map((b) => b.daysNeeded), 1);
    const bottleneck = bottlenecks.find((b) => b.daysNeeded === maxDays);
    const start = input.startDate ? new Date(input.startDate) : /* @__PURE__ */ new Date();
    let workDays = 0;
    const cursor = new Date(start);
    while (workDays < maxDays) {
      cursor.setDate(cursor.getDate() + 1);
      if (cursor.getDay() !== 5) workDays++;
    }
    return {
      totalDoors: input.totalDoors,
      priority: input.priority,
      estimatedWorkDays: maxDays,
      estimatedDeliveryDate: cursor.toISOString().split("T")[0],
      bottleneck: bottleneck ?? null,
      lineBreakdown: bottlenecks
    };
  }),
  // ── بيانات مخطط غانت ──────────────────────────────────────
  ganttData: adminProcedure.query(async () => {
    const orders = await db.query.workOrders.findMany({
      orderBy: [desc22(schema_exports.workOrders.issuedAt)]
    });
    const relevant = orders.filter((o) => o.status !== "cancelled" && o.status !== "completed").slice(0, 30);
    const today = /* @__PURE__ */ new Date();
    const minDate = new Date(today);
    minDate.setDate(today.getDate() - 14);
    const maxDate = new Date(today);
    maxDate.setDate(today.getDate() + 60);
    return {
      orders: relevant.map((o) => ({
        id: o.id,
        woNumber: o.woNumber,
        distributorName: o.distributorName,
        startDate: o.startDate,
        dueDate: o.dueDate,
        status: o.status,
        priority: o.priority,
        progressPercent: o.progressPercent,
        totalDoors: o.totalDoors,
        deptTasks: o.deptTasks
      })),
      chartRange: {
        from: minDate.toISOString().split("T")[0],
        to: maxDate.toISOString().split("T")[0]
      }
    };
  }),
  // ── ملخص الإنتاج (KPIs) ─────────────────────────────────────
  summary: adminProcedure.query(async () => {
    const orders = await db.query.workOrders.findMany();
    const active = orders.filter((o) => o.status === "in_progress");
    const issued = orders.filter((o) => o.status === "issued");
    const onHold = orders.filter((o) => o.status === "on_hold");
    const completed = orders.filter((o) => o.status === "completed");
    const overdue = orders.filter((o) => {
      if (o.status === "completed" || o.status === "cancelled") return false;
      return new Date(o.dueDate) < /* @__PURE__ */ new Date();
    });
    const totalDoorsInProduction = active.reduce((s, o) => s + o.totalDoors, 0);
    const avgProgress = active.length > 0 ? Math.round(
      active.reduce((s, o) => s + o.progressPercent, 0) / active.length
    ) : 0;
    const lineLoad = {};
    for (const o of active) {
      const tasks = Array.isArray(o.deptTasks) ? o.deptTasks : [];
      for (const t2 of tasks) {
        if (t2.deptId && t2.status !== "completed") {
          lineLoad[t2.deptId] = (lineLoad[t2.deptId] ?? 0) + (t2.quantity - (t2.completedQty ?? 0));
        }
      }
    }
    return {
      activeOrders: active.length,
      issuedOrders: issued.length,
      onHoldOrders: onHold.length,
      completedOrders: completed.length,
      overdueOrders: overdue.length,
      totalDoorsInProduction,
      avgProgress,
      lineLoad
    };
  })
});

// server/analytics.router.ts
import { z as z26 } from "zod/v4";
import { and as and22, gte as gte3, lte as lte3 } from "drizzle-orm";
var halalaToRiyals = (h) => Math.round(h / 100);
function tsToYM(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}
function dateToYM(dateStr) {
  return dateStr.slice(0, 7);
}
function ymToQuarter(ym) {
  const [y, m] = ym.split("-").map(Number);
  const q = Math.ceil(m / 3);
  return `${y}-Q${q}`;
}
var MONTH_AR = [
  "\u064A\u0646\u0627\u064A\u0631",
  "\u0641\u0628\u0631\u0627\u064A\u0631",
  "\u0645\u0627\u0631\u0633",
  "\u0623\u0628\u0631\u064A\u0644",
  "\u0645\u0627\u064A\u0648",
  "\u064A\u0648\u0646\u064A\u0648",
  "\u064A\u0648\u0644\u064A\u0648",
  "\u0623\u063A\u0633\u0637\u0633",
  "\u0633\u0628\u062A\u0645\u0628\u0631",
  "\u0623\u0643\u062A\u0648\u0628\u0631",
  "\u0646\u0648\u0641\u0645\u0628\u0631",
  "\u062F\u064A\u0633\u0645\u0628\u0631"
];
function ymToLabel(ym) {
  const [, m] = ym.split("-").map(Number);
  return MONTH_AR[(m - 1) % 12] ?? ym;
}
var analyticsRouter = router({
  // ── 1. مؤشرات KPI الرئيسية ─────────────────────────────────────────────────
  kpis: adminProcedure.query(async () => {
    const [invoices, distOrders, workOrders2, doorOrders2, purchaseInvs, rfqs2] = await Promise.all([
      db.query.taxInvoices.findMany({
        columns: {
          subtotalHalala: true,
          vatAmountHalala: true,
          totalHalala: true,
          status: true,
          paymentStatus: true,
          issueDate: true
        }
      }),
      db.query.distributorOrders.findMany({
        columns: { totalAmount: true, status: true, createdAt: true }
      }),
      db.query.workOrders.findMany({
        columns: {
          status: true,
          dueDate: true,
          updatedAt: true,
          totalDoors: true
        }
      }),
      db.query.doorOrders.findMany({
        columns: { status: true, totalPrice: true, createdAt: true }
      }),
      db.query.purchaseInvoices.findMany({
        columns: { totalHalala: true, paymentStatus: true }
      }),
      db.query.rfqs.findMany({
        columns: { id: true, status: true }
      })
    ]);
    const issuedInvs = invoices.filter((i) => i.status !== "cancelled");
    const totalRevenueRiyals = halalaToRiyals(
      issuedInvs.reduce((s, i) => s + i.subtotalHalala, 0)
    );
    const totalVatRiyals = halalaToRiyals(
      issuedInvs.reduce((s, i) => s + i.vatAmountHalala, 0)
    );
    const paidRevenueRiyals = halalaToRiyals(
      issuedInvs.filter((i) => i.paymentStatus === "paid").reduce((s, i) => s + i.totalHalala, 0)
    );
    const distRevenue = distOrders.filter((o) => o.status !== "cancelled").reduce((s, o) => s + (o.totalAmount ?? 0), 0);
    const totalPurchasesRiyals = halalaToRiyals(
      purchaseInvs.reduce((s, p) => s + p.totalHalala, 0)
    );
    const grossMarginRiyals = totalRevenueRiyals - totalPurchasesRiyals;
    const completedWOs = workOrders2.filter((w) => w.status === "completed");
    let onTimeCount = 0;
    for (const wo of completedWOs) {
      const dueTs = (/* @__PURE__ */ new Date(wo.dueDate + "T23:59:59")).getTime();
      if (wo.updatedAt <= dueTs) onTimeCount++;
    }
    const onTimePct = completedWOs.length > 0 ? Math.round(onTimeCount / completedWOs.length * 100) : null;
    const totalDoorsProduced = workOrders2.filter((w) => w.status === "completed" || w.status === "in_progress").reduce((s, w) => s + (w.totalDoors ?? 0), 0);
    const retailRevenue = doorOrders2.filter((o) => o.status !== "cancelled").reduce((s, o) => s + (o.totalPrice ?? 0), 0);
    return {
      totalRevenueRiyals,
      totalVatRiyals,
      paidRevenueRiyals,
      distRevenueRiyals: Math.round(distRevenue),
      retailRevenueRiyals: Math.round(retailRevenue),
      totalPurchasesRiyals,
      grossMarginRiyals,
      grossMarginPct: totalRevenueRiyals > 0 ? Math.round(grossMarginRiyals / totalRevenueRiyals * 100) : 0,
      totalInvoices: issuedInvs.length,
      completedWorkOrders: completedWOs.length,
      onTimePct,
      onTimeCount,
      totalDoorsProduced,
      openRfqs: rfqs2.filter(
        (r) => r.status === "published" || r.status === "evaluated"
      ).length
    };
  }),
  // ── 2. اتجاه الإيرادات — آخر 12 شهراً ──────────────────────────────────────
  revenueTrend: adminProcedure.input(z26.object({ months: z26.number().int().min(3).max(24).default(12) })).query(async ({ input }) => {
    const [invoices, distOrders, doorOrders2] = await Promise.all([
      db.query.taxInvoices.findMany({
        columns: { subtotalHalala: true, status: true, issueDate: true }
      }),
      db.query.distributorOrders.findMany({
        columns: { totalAmount: true, status: true, createdAt: true }
      }),
      db.query.doorOrders.findMany({
        columns: { totalPrice: true, status: true, createdAt: true }
      })
    ]);
    const now = /* @__PURE__ */ new Date();
    const months = [];
    for (let i = input.months - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
      );
    }
    const invByMonth = {};
    for (const inv of invoices.filter((i) => i.status !== "cancelled")) {
      const ym = dateToYM(inv.issueDate);
      invByMonth[ym] = (invByMonth[ym] ?? 0) + halalaToRiyals(inv.subtotalHalala);
    }
    const distByMonth = {};
    for (const o of distOrders.filter((o2) => o2.status !== "cancelled")) {
      const ym = tsToYM(o.createdAt);
      distByMonth[ym] = (distByMonth[ym] ?? 0) + (o.totalAmount ?? 0);
    }
    const retailByMonth = {};
    for (const o of doorOrders2.filter((o2) => o2.status !== "cancelled")) {
      const ym = tsToYM(o.createdAt);
      retailByMonth[ym] = (retailByMonth[ym] ?? 0) + (o.totalPrice ?? 0);
    }
    return months.map((ym) => ({
      ym,
      label: ymToLabel(ym),
      invoicesRevenue: invByMonth[ym] ?? 0,
      distRevenue: Math.round(distByMonth[ym] ?? 0),
      retailRevenue: Math.round(retailByMonth[ym] ?? 0),
      total: (invByMonth[ym] ?? 0) + Math.round(distByMonth[ym] ?? 0) + Math.round(retailByMonth[ym] ?? 0)
    }));
  }),
  // ── 3. تقارير المبيعات حسب الفترة ──────────────────────────────────────────
  salesByPeriod: adminProcedure.input(
    z26.object({
      period: z26.enum(["monthly", "quarterly", "yearly"]).default("monthly"),
      year: z26.number().int().min(2020).max(2030).default((/* @__PURE__ */ new Date()).getFullYear())
    })
  ).query(async ({ input }) => {
    const [invoices, distOrders] = await Promise.all([
      db.query.taxInvoices.findMany({
        columns: {
          subtotalHalala: true,
          vatAmountHalala: true,
          totalHalala: true,
          status: true,
          paymentStatus: true,
          issueDate: true
        }
      }),
      db.query.distributorOrders.findMany({
        columns: { totalAmount: true, status: true, createdAt: true }
      })
    ]);
    const buckets = {};
    const ensureBucket = (key, label) => {
      if (!buckets[key]) {
        buckets[key] = {
          key,
          label,
          invoiceRevenue: 0,
          distRevenue: 0,
          invoiceCount: 0,
          vatAmount: 0
        };
      }
      return buckets[key];
    };
    for (const inv of invoices.filter((i) => i.status !== "cancelled")) {
      const ym = dateToYM(inv.issueDate);
      const invYear = Number(ym.slice(0, 4));
      if (input.period === "yearly") {
        const b = ensureBucket(String(invYear), String(invYear));
        b.invoiceRevenue += halalaToRiyals(inv.subtotalHalala);
        b.vatAmount += halalaToRiyals(inv.vatAmountHalala);
        b.invoiceCount++;
      } else if (input.period === "quarterly") {
        const qKey = ymToQuarter(ym);
        const qYear = Number(qKey.slice(0, 4));
        if (qYear !== input.year) continue;
        const b = ensureBucket(qKey, qKey.replace("-", " "));
        b.invoiceRevenue += halalaToRiyals(inv.subtotalHalala);
        b.vatAmount += halalaToRiyals(inv.vatAmountHalala);
        b.invoiceCount++;
      } else {
        if (invYear !== input.year) continue;
        const b = ensureBucket(ym, ymToLabel(ym));
        b.invoiceRevenue += halalaToRiyals(inv.subtotalHalala);
        b.vatAmount += halalaToRiyals(inv.vatAmountHalala);
        b.invoiceCount++;
      }
    }
    for (const o of distOrders.filter((o2) => o2.status !== "cancelled")) {
      const ym = tsToYM(o.createdAt);
      const oYear = Number(ym.slice(0, 4));
      if (input.period === "yearly") {
        ensureBucket(String(oYear), String(oYear)).distRevenue += Math.round(
          o.totalAmount ?? 0
        );
      } else if (input.period === "quarterly") {
        const qKey = ymToQuarter(ym);
        const qYear = Number(qKey.slice(0, 4));
        if (qYear !== input.year) continue;
        ensureBucket(qKey, qKey.replace("-", " ")).distRevenue += Math.round(
          o.totalAmount ?? 0
        );
      } else {
        if (oYear !== input.year) continue;
        ensureBucket(ym, ymToLabel(ym)).distRevenue += Math.round(
          o.totalAmount ?? 0
        );
      }
    }
    const sorted = Object.values(buckets).sort((a, b) => a.key.localeCompare(b.key)).map((b) => ({
      ...b,
      total: b.invoiceRevenue + b.distRevenue
    }));
    const grandTotal = sorted.reduce((s, b) => s + b.total, 0);
    const grandInvRevenue = sorted.reduce((s, b) => s + b.invoiceRevenue, 0);
    const grandDistRevenue = sorted.reduce((s, b) => s + b.distRevenue, 0);
    const grandVat = sorted.reduce((s, b) => s + b.vatAmount, 0);
    const grandInvoiceCount = sorted.reduce((s, b) => s + b.invoiceCount, 0);
    return {
      period: input.period,
      year: input.year,
      data: sorted,
      totals: {
        total: grandTotal,
        invoiceRevenue: grandInvRevenue,
        distRevenue: grandDistRevenue,
        vatAmount: grandVat,
        invoiceCount: grandInvoiceCount
      }
    };
  }),
  // ── 4. أداء الموردين ─────────────────────────────────────────────────────────
  supplierPerformance: adminProcedure.query(async () => {
    const [purchaseInvs, supplierQuotes2, rfqInvitations2] = await Promise.all([
      db.query.purchaseInvoices.findMany({
        columns: {
          supplierName: true,
          totalHalala: true,
          vatAmountHalala: true,
          paymentStatus: true,
          category: true,
          issueDate: true
        }
      }),
      db.query.supplierQuotes.findMany({
        columns: {
          supplierId: true,
          rfqId: true,
          totalPrice: true,
          status: true
        }
      }),
      db.query.rfqInvitations.findMany({
        columns: { supplierId: true, status: true }
      })
    ]);
    const supplierMap = {};
    for (const inv of purchaseInvs) {
      const key = inv.supplierName;
      if (!supplierMap[key]) {
        supplierMap[key] = {
          supplierName: key,
          invoiceCount: 0,
          totalSpentRiyals: 0,
          vatRiyals: 0,
          paidCount: 0,
          categories: /* @__PURE__ */ new Set(),
          latestDate: ""
        };
      }
      const s = supplierMap[key];
      s.invoiceCount++;
      s.totalSpentRiyals += halalaToRiyals(inv.totalHalala);
      s.vatRiyals += halalaToRiyals(inv.vatAmountHalala);
      if (inv.paymentStatus === "paid") s.paidCount++;
      if (inv.category) s.categories.add(inv.category);
      if (inv.issueDate > s.latestDate) s.latestDate = inv.issueDate;
    }
    const sorted = Object.values(supplierMap).sort((a, b) => b.totalSpentRiyals - a.totalSpentRiyals).map((s) => ({
      supplierName: s.supplierName,
      invoiceCount: s.invoiceCount,
      totalSpentRiyals: s.totalSpentRiyals,
      avgPerInvoiceRiyals: s.invoiceCount > 0 ? Math.round(s.totalSpentRiyals / s.invoiceCount) : 0,
      vatRiyals: s.vatRiyals,
      paidCount: s.paidCount,
      unpaidCount: s.invoiceCount - s.paidCount,
      categories: Array.from(s.categories),
      latestDate: s.latestDate,
      paymentRate: s.invoiceCount > 0 ? Math.round(s.paidCount / s.invoiceCount * 100) : 0
    }));
    const categoryMap = {};
    for (const inv of purchaseInvs) {
      const cat = inv.category ?? "other";
      categoryMap[cat] = (categoryMap[cat] ?? 0) + halalaToRiyals(inv.totalHalala);
    }
    const categoryBreakdown = Object.entries(categoryMap).map(([category, amountRiyals]) => ({ category, amountRiyals })).sort((a, b) => b.amountRiyals - a.amountRiyals);
    return {
      suppliers: sorted.slice(0, 20),
      // أكثر 20 مورداً
      totalSuppliers: sorted.length,
      categoryBreakdown
    };
  }),
  // ── 5. نسبة الالتزام بالمواعيد (On-Time Delivery) ───────────────────────────
  onTimeDelivery: adminProcedure.input(z26.object({ months: z26.number().int().min(1).max(24).default(12) })).query(async ({ input }) => {
    const cutoff = Date.now() - input.months * 30 * 24 * 36e5;
    const workOrders2 = await db.query.workOrders.findMany({
      columns: {
        status: true,
        dueDate: true,
        updatedAt: true,
        priority: true,
        totalDoors: true,
        distributorName: true
      }
    });
    const recent = workOrders2.filter((w) => w.updatedAt >= cutoff);
    const completed = recent.filter((w) => w.status === "completed");
    const onTime = [];
    const late = [];
    for (const wo of completed) {
      const dueTs = (/* @__PURE__ */ new Date(wo.dueDate + "T23:59:59")).getTime();
      if (wo.updatedAt <= dueTs) onTime.push(wo);
      else late.push(wo);
    }
    const onTimePct = completed.length > 0 ? Math.round(onTime.length / completed.length * 100) : null;
    const byPriority = ["vip", "urgent", "normal"].map((p) => {
      const pOrders = completed.filter((w) => w.priority === p);
      const pOnTime = pOrders.filter((w) => {
        const dueTs = (/* @__PURE__ */ new Date(w.dueDate + "T23:59:59")).getTime();
        return w.updatedAt <= dueTs;
      });
      return {
        priority: p,
        total: pOrders.length,
        onTime: pOnTime.length,
        pct: pOrders.length > 0 ? Math.round(pOnTime.length / pOrders.length * 100) : null
      };
    });
    const now = /* @__PURE__ */ new Date();
    const monthlyTrend = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const monthStart = d.getTime();
      const monthEnd = new Date(
        d.getFullYear(),
        d.getMonth() + 1,
        0,
        23,
        59,
        59
      ).getTime();
      const mCompleted = completed.filter(
        (w) => w.updatedAt >= monthStart && w.updatedAt <= monthEnd
      );
      const mOnTime = mCompleted.filter((w) => {
        const dueTs = (/* @__PURE__ */ new Date(w.dueDate + "T23:59:59")).getTime();
        return w.updatedAt <= dueTs;
      });
      return {
        ym,
        label: ymToLabel(ym),
        completed: mCompleted.length,
        onTime: mOnTime.length,
        pct: mCompleted.length > 0 ? Math.round(mOnTime.length / mCompleted.length * 100) : null
      };
    });
    const currentlyOverdue = workOrders2.filter((w) => {
      if (w.status === "completed" || w.status === "cancelled") return false;
      return new Date(w.dueDate) < /* @__PURE__ */ new Date();
    });
    return {
      totalCompleted: completed.length,
      onTimeCount: onTime.length,
      lateCount: late.length,
      onTimePct,
      byPriority,
      monthlyTrend,
      currentlyOverdue: currentlyOverdue.map((w) => ({
        distributorName: w.distributorName,
        dueDate: w.dueDate,
        daysLate: Math.ceil(
          (Date.now() - new Date(w.dueDate).getTime()) / 864e5
        ),
        priority: w.priority,
        totalDoors: w.totalDoors
      }))
    };
  }),
  // ── 6. مقارنة الإيرادات والمصروفات (P&L Overview) ───────────────────────────
  profitLoss: adminProcedure.input(
    z26.object({
      startDate: z26.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z26.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    })
  ).query(async ({ input }) => {
    const [invoices, purchases] = await Promise.all([
      db.query.taxInvoices.findMany({
        where: (t2) => and22(
          gte3(t2.issueDate, input.startDate),
          lte3(t2.issueDate, input.endDate)
        ),
        columns: {
          subtotalHalala: true,
          vatAmountHalala: true,
          totalHalala: true,
          status: true,
          paymentStatus: true,
          invoiceType: true
        }
      }),
      db.query.purchaseInvoices.findMany({
        columns: {
          subtotalHalala: true,
          totalHalala: true,
          category: true,
          paymentStatus: true,
          issueDate: true
        }
      })
    ]);
    const filteredPurchases = purchases.filter(
      (p) => p.issueDate >= input.startDate && p.issueDate <= input.endDate
    );
    const issued = invoices.filter((i) => i.status !== "cancelled");
    const totalRevenueHalala = issued.reduce(
      (s, i) => s + i.subtotalHalala,
      0
    );
    const totalVatOutHalala = issued.reduce(
      (s, i) => s + i.vatAmountHalala,
      0
    );
    const totalCostHalala = filteredPurchases.reduce(
      (s, p) => s + p.subtotalHalala,
      0
    );
    const totalVatInHalala = filteredPurchases.reduce(
      (s, p) => s + (p.totalHalala - p.subtotalHalala),
      0
    );
    const grossProfitHalala = totalRevenueHalala - totalCostHalala;
    const netVatHalala = totalVatOutHalala - totalVatInHalala;
    const costByCategory = {};
    for (const p of filteredPurchases) {
      const cat = p.category ?? "other";
      costByCategory[cat] = (costByCategory[cat] ?? 0) + halalaToRiyals(p.subtotalHalala);
    }
    return {
      period: { startDate: input.startDate, endDate: input.endDate },
      revenueRiyals: halalaToRiyals(totalRevenueHalala),
      costRiyals: halalaToRiyals(totalCostHalala),
      grossProfitRiyals: halalaToRiyals(grossProfitHalala),
      grossMarginPct: totalRevenueHalala > 0 ? Math.round(grossProfitHalala / totalRevenueHalala * 100) : 0,
      vatOutRiyals: halalaToRiyals(totalVatOutHalala),
      vatInRiyals: halalaToRiyals(totalVatInHalala),
      netVatRiyals: halalaToRiyals(Math.max(0, netVatHalala)),
      invoiceCount: issued.length,
      purchaseCount: filteredPurchases.length,
      costByCategory: Object.entries(costByCategory).map(([category, amountRiyals]) => ({
        category,
        amountRiyals
      })).sort((a, b) => b.amountRiyals - a.amountRiyals)
    };
  }),
  // ── 7. تقارير الكفاءة التشغيلية ───────────────────────────
  efficiency: adminProcedure.query(async () => {
    const [doorOrders2, workOrders2, qcInspectionsList, packingOrdersList, complaintsList] = await Promise.all([
      db.query.doorOrders.findMany(),
      db.query.workOrders.findMany(),
      db.query.qcInspections.findMany(),
      db.query.packingOrders.findMany(),
      db.query.complaints.findMany()
    ]);
    const MS_PER_DAY = 864e5;
    const now = Date.now();
    const approvedOrders = doorOrders2.filter((o) => o.status !== "new" && o.status !== "reviewing");
    const totalApprovedTime = approvedOrders.reduce((sum, o) => sum + (o.updatedAt - o.createdAt), 0);
    const approvalAvgTime = approvedOrders.length > 0 ? Math.round(totalApprovedTime / approvedOrders.length / 36e4) / 10 : 0;
    const approvalUniqueDays = new Set(approvedOrders.map((o) => new Date(o.createdAt).toDateString())).size;
    const approvalThroughput = approvedOrders.length > 0 ? Math.round(approvedOrders.length / Math.max(1, approvalUniqueDays) * 10) / 10 : 0;
    const reviewingOrders = doorOrders2.filter((o) => o.status === "reviewing").length;
    const approvalErrorRate = doorOrders2.length > 0 ? Math.round(reviewingOrders / doorOrders2.length * 1e3) / 10 : 0;
    const completedWOs = workOrders2.filter((w) => w.status === "completed");
    const totalProdTime = completedWOs.reduce((sum, w) => sum + (w.updatedAt - w.createdAt), 0);
    const prodAvgTime = completedWOs.length > 0 ? Math.round(totalProdTime / completedWOs.length / 36e4) / 10 : 0;
    const prodUniqueDays = new Set(completedWOs.map((w) => new Date(w.createdAt).toDateString())).size;
    const prodThroughput = completedWOs.length > 0 ? Math.round(completedWOs.length / Math.max(1, prodUniqueDays) * 10) / 10 : 0;
    const errWOs = workOrders2.filter((w) => w.status === "cancelled" || w.status === "on_hold").length;
    const prodErrorRate = workOrders2.length > 0 ? Math.round(errWOs / workOrders2.length * 1e3) / 10 : 0;
    const completedQCs = qcInspectionsList.filter((q) => q.result !== "pending");
    const totalQcTime = completedQCs.reduce((sum, q) => sum + (q.inspectedAt - q.createdAt), 0);
    const qcAvgTime = completedQCs.length > 0 ? Math.round(totalQcTime / completedQCs.length / 36e4) / 10 : 0;
    const qcUniqueDays = new Set(completedQCs.map((q) => new Date(q.createdAt).toDateString())).size;
    const qcThroughput = completedQCs.length > 0 ? Math.round(completedQCs.length / Math.max(1, qcUniqueDays) * 10) / 10 : 0;
    const failedQCs = completedQCs.filter((q) => q.result === "fail").length;
    const qcErrorRate = completedQCs.length > 0 ? Math.round(failedQCs / completedQCs.length * 1e3) / 10 : 0;
    const completedPackings = packingOrdersList.filter((p) => p.packingStatus === "done");
    const totalPackingTime = completedPackings.reduce((sum, p) => sum + (p.updatedAt - p.createdAt), 0);
    const packingAvgTime = completedPackings.length > 0 ? Math.round(totalPackingTime / completedPackings.length / 36e4) / 10 : 0;
    const packingUniqueDays = new Set(completedPackings.map((p) => new Date(p.createdAt).toDateString())).size;
    const packingThroughput = completedPackings.length > 0 ? Math.round(completedPackings.length / Math.max(1, packingUniqueDays) * 10) / 10 : 0;
    const packingErrorRate = 0;
    const completedDeliveries = packingOrdersList.filter((p) => p.deliveryStatus === "done");
    const totalDeliveryTime = completedDeliveries.reduce((sum, p) => sum + (p.updatedAt - p.createdAt), 0);
    const shippingAvgTime = completedDeliveries.length > 0 ? Math.round(totalDeliveryTime / completedDeliveries.length / 36e4) / 10 : 0;
    const shippingUniqueDays = new Set(completedDeliveries.map((p) => new Date(p.createdAt).toDateString())).size;
    const shippingThroughput = completedDeliveries.length > 0 ? Math.round(completedDeliveries.length / Math.max(1, shippingUniqueDays) * 10) / 10 : 0;
    const shippingErrorRate = 0;
    const weeklyTrend = [];
    const DAY_NAMES_AR = ["\u0627\u0644\u0623\u062D\u062F", "\u0627\u0644\u0627\u062B\u0646\u064A\u0646", "\u0627\u0644\u062B\u0644\u0627\u062B\u0627\u0621", "\u0627\u0644\u0623\u0631\u0628\u0639\u0627\u0621", "\u0627\u0644\u062E\u0645\u064A\u0633", "\u0627\u0644\u062C\u0645\u0639\u0629", "\u0627\u0644\u0633\u0628\u062A"];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * MS_PER_DAY);
      const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const endOfDay = startOfDay + MS_PER_DAY;
      const approvedOnDay = doorOrders2.filter(
        (o) => o.status !== "new" && o.status !== "reviewing" && o.updatedAt >= startOfDay && o.updatedAt < endOfDay
      ).length;
      const prodOnDay = workOrders2.filter(
        (w) => w.status === "completed" && w.updatedAt >= startOfDay && w.updatedAt < endOfDay
      ).length;
      const packedOnDay = packingOrdersList.filter(
        (p) => p.packingStatus === "done" && p.updatedAt >= startOfDay && p.updatedAt < endOfDay
      ).length;
      const deliveredOnDay = packingOrdersList.filter(
        (p) => p.deliveryStatus === "done" && p.updatedAt >= startOfDay && p.updatedAt < endOfDay
      ).length;
      weeklyTrend.push({
        day: DAY_NAMES_AR[d.getDay()],
        "\u0645\u0648\u0627\u0641\u0642\u0629": approvedOnDay,
        "\u0625\u0646\u062A\u0627\u062C": prodOnDay,
        "\u0634\u062D\u0646": packedOnDay,
        "\u062A\u0633\u0644\u064A\u0645": deliveredOnDay
      });
    }
    const monthlyThroughput = [];
    const MONTH_AR2 = [
      "\u064A\u0646\u0627\u064A\u0631",
      "\u0641\u0628\u0631\u0627\u064A\u0631",
      "\u0645\u0627\u0631\u0633",
      "\u0623\u0628\u0631\u064A\u0644",
      "\u0645\u0627\u064A\u0648",
      "\u064A\u0648\u0646\u064A\u0648",
      "\u064A\u0648\u0644\u064A\u0648",
      "\u0623\u063A\u0633\u0637\u0633",
      "\u0633\u0628\u062A\u0645\u0628\u0631",
      "\u0623\u0643\u062A\u0648\u0628\u0631",
      "\u0646\u0648\u0641\u0645\u0628\u0631",
      "\u062F\u064A\u0633\u0645\u0628\u0631"
    ];
    for (let i = 5; i >= 0; i--) {
      const d = /* @__PURE__ */ new Date();
      d.setMonth(d.getMonth() - i, 1);
      d.setHours(0, 0, 0, 0);
      const startOfMonth = d.getTime();
      const nextMonth = new Date(d);
      nextMonth.setMonth(nextMonth.getMonth() + 1);
      const endOfMonth = nextMonth.getTime();
      const completedCount = doorOrders2.filter(
        (o) => (o.status === "delivered" || o.status === "ready") && o.createdAt >= startOfMonth && o.createdAt < endOfMonth
      ).length;
      const cancelledCount = doorOrders2.filter(
        (o) => o.status === "cancelled" && o.createdAt >= startOfMonth && o.createdAt < endOfMonth
      ).length;
      const totalCount = doorOrders2.filter(
        (o) => o.createdAt >= startOfMonth && o.createdAt < endOfMonth
      ).length;
      monthlyThroughput.push({
        month: MONTH_AR2[d.getMonth()],
        "\u0637\u0644\u0628\u0627\u062A": totalCount,
        "\u0645\u0643\u062A\u0645\u0644\u0629": completedCount,
        "\u0645\u0644\u063A\u064A\u0629": cancelledCount
      });
    }
    const labelMap = {
      size: "\u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u0645\u0642\u0627\u0633",
      color: "\u062E\u0637\u0623 \u0641\u064A \u0627\u0644\u0644\u0648\u0646",
      delay: "\u062A\u0623\u062E\u0631 \u0627\u0644\u0634\u062D\u0646",
      damage: "\u0643\u0633\u0631 \u0623\u062B\u0646\u0627\u0621 \u0627\u0644\u0646\u0642\u0644",
      shortage: "\u0646\u0642\u0635 \u0641\u064A \u0627\u0644\u0643\u0645\u064A\u0629",
      quality: "\u062C\u0648\u062F\u0629 \u0627\u0644\u062A\u0635\u0646\u064A\u0639",
      other: "\u0623\u062E\u0631\u0649"
    };
    const colorMap = {
      size: "#ef4444",
      color: "#f97316",
      delay: "#eab308",
      damage: "#8b5cf6",
      shortage: "#06b6d4",
      quality: "#10b981",
      other: "#6b7280"
    };
    const errorCounts = {
      size: 0,
      color: 0,
      delay: 0,
      damage: 0,
      shortage: 0,
      quality: 0,
      other: 0
    };
    for (const c of complaintsList) {
      errorCounts[c.type] = (errorCounts[c.type] ?? 0) + 1;
    }
    const errorBreakdown = Object.entries(errorCounts).map(([type, count]) => ({
      name: labelMap[type] ?? type,
      value: count,
      color: colorMap[type] ?? "#6b7280"
    }));
    const deliveryTimeHistory = [];
    for (let i = 7; i >= 0; i--) {
      const startOfWeek = now - (i + 1) * 7 * MS_PER_DAY;
      const endOfWeek = now - i * 7 * MS_PER_DAY;
      const deliveredInWeek = packingOrdersList.filter(
        (p) => p.deliveryStatus === "done" && p.updatedAt >= startOfWeek && p.updatedAt < endOfWeek
      );
      let avgTime = 0;
      if (deliveredInWeek.length > 0) {
        const totalTime = deliveredInWeek.reduce((sum, p) => sum + (p.updatedAt - p.createdAt), 0);
        avgTime = Math.round(totalTime / deliveredInWeek.length / 36e4) / 10;
      }
      deliveryTimeHistory.push({
        week: `\u0623\u0633\u0628\u0648\u0639 ${8 - i}`,
        "\u0645\u062A\u0648\u0633\u0637": avgTime,
        "\u0647\u062F\u0641": 72
      });
    }
    return {
      stages: [
        { id: "approval", name: "\u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u0641\u0642\u0629", avgTime: approvalAvgTime, throughput: approvalThroughput, errorRate: approvalErrorRate, bottleneck: false },
        { id: "production", name: "\u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0625\u0646\u062A\u0627\u062C", avgTime: prodAvgTime, throughput: prodThroughput, errorRate: prodErrorRate, bottleneck: false },
        { id: "qc", name: "\u0645\u0631\u0627\u0642\u0628\u0629 \u0627\u0644\u062C\u0648\u062F\u0629", avgTime: qcAvgTime, throughput: qcThroughput, errorRate: qcErrorRate, bottleneck: false },
        { id: "packaging", name: "\u0627\u0644\u062A\u0639\u0628\u0626\u0629 \u0648\u0627\u0644\u062A\u063A\u0644\u064A\u0641", avgTime: packingAvgTime, throughput: packingThroughput, errorRate: packingErrorRate, bottleneck: false },
        { id: "shipping", name: "\u0627\u0644\u0634\u062D\u0646 \u0648\u0627\u0644\u062A\u0648\u0635\u064A\u0644", avgTime: shippingAvgTime, throughput: shippingThroughput, errorRate: shippingErrorRate, bottleneck: false }
      ],
      weeklyTrend,
      monthlyThroughput,
      errorBreakdown,
      deliveryTimeHistory
    };
  })
});

// server/customer-portal.router.ts
import { TRPCError as TRPCError18 } from "@trpc/server";
import { z as z27 } from "zod/v4";
import { eq as eq33, and as and23, gt as gt5 } from "drizzle-orm";
var userProcedure2 = t.procedure.use(async ({ ctx, next }) => {
  const token = ctx.userToken;
  if (!token)
    throw new TRPCError18({ code: "UNAUTHORIZED", message: "\u064A\u0631\u062C\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644" });
  const now = Date.now();
  const session = await db.query.userSessions.findFirst({
    where: and23(
      eq33(schema_exports.userSessions.token, token),
      gt5(schema_exports.userSessions.expiresAt, now)
    )
  });
  if (!session)
    throw new TRPCError18({
      code: "UNAUTHORIZED",
      message: "\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u062C\u0644\u0633\u0629\u060C \u064A\u0631\u062C\u0649 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0645\u062C\u062F\u062F\u0627\u064B"
    });
  const user = await db.query.users.findFirst({
    where: eq33(schema_exports.users.id, session.userId)
  });
  if (!user) throw new TRPCError18({ code: "UNAUTHORIZED" });
  return next({ ctx: { ...ctx, user } });
});
var complaintTypeEnum2 = z27.enum([
  "size",
  "color",
  "damage",
  "shortage",
  "delay",
  "quality",
  "other"
]);
var CUSTOMER_RECORD_FORBIDDEN = "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D";
function customerRecordsClosed() {
  throw new TRPCError18({ code: "FORBIDDEN", message: CUSTOMER_RECORD_FORBIDDEN });
}
var customerPortalRouter = router({
  // No verified account-to-order link exists. Do not match customer_email.
  myOrders: userProcedure2.query(async () => {
    return [];
  }),
  // Same refusal for every id. The body does not say whether an order exists.
  orderInvoice: userProcedure2.input(z27.object({ orderId: z27.number().int().positive() })).query(async () => {
    customerRecordsClosed();
  }),
  // Complaints are stored against an email string, not a user id.
  myComplaints: userProcedure2.query(async () => {
    return [];
  }),
  // ── تقديم شكوى جديدة ────────────────────────────────────────────────────
  submitComplaint: userProcedure2.input(
    z27.object({
      orderNumber: z27.string().min(1, "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u0645\u0637\u0644\u0648\u0628"),
      product: z27.string().min(1, "\u0627\u0633\u0645 \u0627\u0644\u0645\u0646\u062A\u062C \u0645\u0637\u0644\u0648\u0628"),
      type: complaintTypeEnum2,
      description: z27.string().min(10, "\u064A\u0631\u062C\u0649 \u0643\u062A\u0627\u0628\u0629 \u0648\u0635\u0641 \u062A\u0641\u0635\u064A\u0644\u064A (10 \u0623\u062D\u0631\u0641 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644)")
    })
  ).mutation(async ({ ctx, input }) => {
    const user = ctx.user;
    const now = Date.now();
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    const existingCount = (await db.query.complaints.findMany()).length;
    const ticketNumber = `TKT-${year}-${String(existingCount + 1).padStart(4, "0")}`;
    const [result] = await db.insert(schema_exports.complaints).values({
      ticketNumber,
      distributorId: null,
      distributorName: user.email,
      // نستخدم البريد الإلكتروني كمعرّف
      companyName: user.name,
      orderNumber: input.orderNumber,
      product: input.product,
      type: input.type,
      description: input.description,
      images: [],
      createdAt: now,
      updatedAt: now
    });
    const id = result.insertId;
    await db.insert(schema_exports.complaintMessages).values({
      complaintId: id,
      from: "distributor",
      // نفس enum الموجود
      text: input.description,
      date: new Date(now).toISOString().split("T")[0],
      createdAt: now
    });
    return { id, ticketNumber, success: true };
  }),
  // Disabled until Phase 16. Phone or email is not authentication, and
  // door_orders has no reliable customer user id yet.
  trackOrder: publicProcedure.input(
    z27.object({
      identifier: z27.string().min(3, "\u064A\u0631\u062C\u0649 \u0625\u062F\u062E\u0627\u0644 \u0631\u0642\u0645 \u0627\u0644\u062C\u0648\u0627\u0644 \u0623\u0648 \u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A")
    })
  ).query(() => {
    throw new TRPCError18({
      code: "UNAUTHORIZED",
      message: "\u063A\u064A\u0631 \u0645\u0635\u0631\u062D"
    });
  })
});

// server/email.ts
import nodemailer from "nodemailer";
function createTransporter() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT ?? 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass }
  });
}
var FROM_ADDRESS = process.env.EMAIL_FROM ?? "\u0633\u0646\u062F\u064A\u0627\u0646 \u0644\u0644\u0623\u0628\u0648\u0627\u0628 \u0627\u0644\u062E\u0634\u0628\u064A\u0629 <no-reply@sindian-doors.com>";
async function sendOrderConfirmation(data) {
  const transporter = createTransporter();
  if (!transporter) return;
  const dimRows = data.dimensions ? Object.entries(data.dimensions).map(
    ([k, v]) => `<tr><td style="padding:4px 8px;color:#555;">${k.replace(/_/g, " ")}</td><td style="padding:4px 8px;font-weight:600;">${v} \u0633\u0645</td></tr>`
  ).join("") : "";
  const selRows = Object.entries(data.selections).filter(([, v]) => v && v !== "false").map(
    ([k, v]) => `<tr><td style="padding:4px 8px;color:#555;">${k.replace(/_/g, " ")}</td><td style="padding:4px 8px;font-weight:600;">${v}</td></tr>`
  ).join("");
  const html = `
<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F5F0E8;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0E8;padding:32px 16px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.08);">

        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#2C4A3E,#3d6b5e);padding:32px 40px;text-align:center;">
            <h1 style="color:#C4956A;margin:0;font-size:28px;">\u0633\u0646\u062F\u064A\u0627\u0646</h1>
            <p style="color:#e0d5c8;margin:6px 0 0;font-size:14px;">\u0644\u0644\u0623\u0628\u0648\u0627\u0628 \u0627\u0644\u062E\u0634\u0628\u064A\u0629 \u0627\u0644\u0641\u0627\u062E\u0631\u0629</p>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding:32px 40px;">
            <h2 style="color:#2C4A3E;margin:0 0 8px;">\u062A\u0645 \u0627\u0633\u062A\u0644\u0627\u0645 \u0637\u0644\u0628\u0643 \u0628\u0646\u062C\u0627\u062D \u2705</h2>
            <p style="color:#555;margin:0 0 24px;line-height:1.7;">
              \u0639\u0632\u064A\u0632\u0646\u0627 ${data.customerName}\u060C<br>
              \u064A\u0633\u0639\u062F\u0646\u0627 \u0625\u0639\u0644\u0627\u0645\u0643 \u0628\u0623\u0646\u0646\u0627 \u0627\u0633\u062A\u0644\u0645\u0646\u0627 \u0637\u0644\u0628\u0643 \u0631\u0642\u0645 <strong style="color:#2C4A3E;">#${data.orderId}</strong>
              \u0648\u0633\u064A\u062A\u0648\u0627\u0635\u0644 \u0645\u0639\u0643 \u0641\u0631\u064A\u0642\u0646\u0627 \u062E\u0644\u0627\u0644 24 \u0633\u0627\u0639\u0629 \u0644\u062A\u0623\u0643\u064A\u062F \u0627\u0644\u062A\u0641\u0627\u0635\u064A\u0644.
            </p>

            <!-- Order summary -->
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9f7f4;border-radius:12px;margin-bottom:24px;">
              <tr>
                <td style="padding:16px 20px;border-bottom:1px solid #e8e0d5;">
                  <strong style="color:#2C4A3E;">\u0627\u0644\u0645\u0646\u062A\u062C:</strong>
                  <span style="margin-right:8px;">${data.productName}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:16px 20px;border-bottom:1px solid #e8e0d5;">
                  <strong style="color:#2C4A3E;">\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628:</strong>
                  <span style="margin-right:8px;">#${data.orderId}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:16px 20px;">
                  <strong style="color:#2C4A3E;">\u0627\u0644\u0633\u0639\u0631 \u0627\u0644\u062A\u0642\u062F\u064A\u0631\u064A:</strong>
                  <span style="margin-right:8px;color:#C4956A;font-size:18px;font-weight:700;">
                    ${data.totalPrice.toLocaleString("ar-SA")} \u0631.\u0633
                  </span>
                </td>
              </tr>
            </table>

            ${dimRows ? `
            <h3 style="color:#2C4A3E;margin:0 0 12px;font-size:15px;">\u0627\u0644\u0645\u0642\u0627\u0633\u0627\u062A</h3>
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9f7f4;border-radius:12px;margin-bottom:24px;">
              ${dimRows}
            </table>` : ""}

            ${selRows ? `
            <h3 style="color:#2C4A3E;margin:0 0 12px;font-size:15px;">\u0627\u0644\u062E\u064A\u0627\u0631\u0627\u062A \u0627\u0644\u0645\u062E\u062A\u0627\u0631\u0629</h3>
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9f7f4;border-radius:12px;margin-bottom:24px;">
              ${selRows}
            </table>` : ""}

            ${data.notes ? `
            <div style="background:#fffbf5;border-right:4px solid #C4956A;padding:12px 16px;border-radius:8px;margin-bottom:24px;">
              <strong style="color:#2C4A3E;font-size:13px;">\u0645\u0644\u0627\u062D\u0638\u0627\u062A:</strong>
              <p style="margin:4px 0 0;color:#555;font-size:13px;">${data.notes}</p>
            </div>` : ""}

            <p style="color:#888;font-size:13px;line-height:1.6;margin:0;">
              * \u0627\u0644\u0633\u0639\u0631 \u0627\u0644\u0645\u0630\u0643\u0648\u0631 \u062A\u0642\u062F\u064A\u0631\u064A \u0648\u064A\u062E\u0636\u0639 \u0644\u0644\u0645\u0631\u0627\u062C\u0639\u0629 \u0627\u0644\u0646\u0647\u0627\u0626\u064A\u0629 \u0628\u0639\u062F \u062F\u0631\u0627\u0633\u0629 \u0627\u0644\u0645\u0648\u0627\u0635\u0641\u0627\u062A \u0627\u0644\u0643\u0627\u0645\u0644\u0629.<br>
              * \u0644\u0644\u0627\u0633\u062A\u0641\u0633\u0627\u0631 \u062A\u0648\u0627\u0635\u0644 \u0645\u0639\u0646\u0627 \u0639\u0628\u0631 \u0627\u0644\u0628\u0631\u064A\u062F \u0627\u0644\u0625\u0644\u0643\u062A\u0631\u0648\u0646\u064A \u0623\u0648 \u0627\u0644\u0647\u0627\u062A\u0641.
            </p>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background:#2C4A3E;padding:20px 40px;text-align:center;">
            <p style="color:#C4956A;margin:0;font-size:13px;">
              \u0633\u0646\u062F\u064A\u0627\u0646 \u0644\u0644\u0623\u0628\u0648\u0627\u0628 \u0627\u0644\u062E\u0634\u0628\u064A\u0629 \u2014 \u0627\u0644\u0645\u0645\u0644\u0643\u0629 \u0627\u0644\u0639\u0631\u0628\u064A\u0629 \u0627\u0644\u0633\u0639\u0648\u062F\u064A\u0629
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
  try {
    await transporter.sendMail({
      from: FROM_ADDRESS,
      to: data.customerEmail,
      subject: `\u062A\u0623\u0643\u064A\u062F \u0637\u0644\u0628\u0643 #${data.orderId} \u2014 ${data.productName} | \u0633\u0646\u062F\u064A\u0627\u0646`,
      html
    });
  } catch (err) {
    console.error("[email] Failed to send order confirmation:", err);
  }
}

// server/bom.router.ts
import { z as z28 } from "zod/v4";
import { eq as eq34, and as and24, desc as desc24, sql as sql8 } from "drizzle-orm";
import { TRPCError as TRPCError19 } from "@trpc/server";
var bomLineSchema = z28.object({
  itemId: z28.number().int(),
  quantity: z28.number().min(1e-3),
  notes: z28.string().optional(),
  expectedUnit: z28.string().min(1).max(50)
});
var createBOMSchema = z28.object({
  productId: z28.number().int(),
  description: z28.string().optional(),
  laborCost: z28.number().min(0).default(0),
  wastagePercentage: z28.number().min(0).max(100).default(5),
  items: z28.array(bomLineSchema).min(1, "\u064A\u062C\u0628 \u0625\u0636\u0627\u0641\u0629 \u0645\u0627\u062F\u0629 \u0648\u0627\u062D\u062F\u0629 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644"),
  notes: z28.string().optional()
});
var updateBOMSchema = z28.object({
  bomId: z28.number().int(),
  description: z28.string().optional(),
  laborCost: z28.number().min(0).optional(),
  wastagePercentage: z28.number().min(0).max(100).optional(),
  items: z28.array(bomLineSchema).optional(),
  notes: z28.string().optional()
});
var STALE_CAPTURED_UNIT = "\u0648\u062D\u062F\u0629 \u0627\u0644\u0645\u0627\u062F\u0629 \u062A\u063A\u064A\u0631\u062A \u0628\u0639\u062F \u0625\u062F\u062E\u0627\u0644 \u0627\u0644\u0643\u0645\u064A\u0629. \u0631\u0627\u062C\u0639 \u0627\u0644\u0643\u0645\u064A\u0629 \u0648\u0623\u0639\u062F \u0625\u062F\u062E\u0627\u0644\u0647\u0627";
async function lockInventoryForCostSheet(tx, itemIds) {
  const unique2 = [...new Set(itemIds)].sort((left, right) => left - right);
  const locked = /* @__PURE__ */ new Map();
  for (const itemId of unique2) {
    const [row] = await tx.select({
      id: schema_exports.inventoryItems.id,
      unit: schema_exports.inventoryItems.unit,
      unitCost: schema_exports.inventoryItems.unitCost
    }).from(schema_exports.inventoryItems).where(eq34(schema_exports.inventoryItems.id, itemId)).for("update").limit(1);
    if (!row) {
      throw new TRPCError19({
        code: "NOT_FOUND",
        message: `\u0627\u0644\u0645\u0627\u062F\u0629 \u0627\u0644\u062E\u0627\u0645 \u0630\u0627\u062A \u0627\u0644\u0645\u0639\u0631\u0641 ${itemId} \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0646`
      });
    }
    locked.set(row.id, row);
  }
  return locked;
}
function assertCapturedUnits(lines, locked) {
  for (const line of lines) {
    if (locked.get(line.itemId)?.unit !== line.expectedUnit) {
      throw new TRPCError19({ code: "CONFLICT", message: STALE_CAPTURED_UNIT });
    }
  }
}
var bomRouter = router({
  // ── إنشاء قائمة مواد جديدة ────────────────────────────────
  create: adminProcedure.input(createBOMSchema).mutation(async ({ input }) => {
    return db.transaction(async (tx) => {
      const [product] = await tx.select({ id: schema_exports.products.id }).from(schema_exports.products).where(eq34(schema_exports.products.id, input.productId)).limit(1);
      if (!product) {
        throw new TRPCError19({
          code: "NOT_FOUND",
          message: "\u0627\u0644\u0645\u0646\u062A\u062C \u0627\u0644\u0645\u062D\u062F\u062F \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0627\u0644\u0646\u0638\u0627\u0645"
        });
      }
      const locked = await lockInventoryForCostSheet(
        tx,
        input.items.map((item) => item.itemId)
      );
      assertCapturedUnits(input.items, locked);
      let totalItemsCost = 0;
      const resolvedItems = input.items.map((item, index2) => {
        const invItem = locked.get(item.itemId);
        const itemCost = invItem.unitCost * item.quantity;
        totalItemsCost += itemCost;
        return {
          itemId: item.itemId,
          quantity: item.quantity,
          unit: invItem.unit,
          unitCost: invItem.unitCost,
          totalCost: itemCost,
          notes: item.notes || null,
          lineNumber: index2 + 1
        };
      });
      const wastageAmount = totalItemsCost * (input.wastagePercentage / 100);
      const totalCost = totalItemsCost + wastageAmount + input.laborCost;
      const now = Date.now();
      const [bomResult] = await tx.insert(schema_exports.bom).values({
        productId: input.productId,
        version: 1,
        description: input.description || null,
        totalCost,
        laborCost: input.laborCost,
        wastagePercentage: input.wastagePercentage,
        status: "draft",
        createdBy: 1,
        notes: input.notes || null,
        createdAt: now,
        updatedAt: now
      });
      const bomId = bomResult.insertId;
      for (const item of resolvedItems) {
        await tx.insert(schema_exports.bomItems).values({
          bomId,
          itemId: item.itemId,
          quantity: item.quantity,
          unitCost: item.unitCost,
          totalCost: item.totalCost,
          notes: item.notes,
          lineNumber: item.lineNumber,
          createdAt: now,
          updatedAt: now
        });
      }
      await tx.insert(schema_exports.bomHistory).values({
        bomId,
        changeType: "created",
        changedBy: 1,
        newData: {
          productId: input.productId,
          laborCost: input.laborCost,
          wastagePercentage: input.wastagePercentage,
          totalCost,
          itemsCount: resolvedItems.length,
          units: resolvedItems.map((item) => item.unit)
        },
        changedAt: now
      });
      return { bomId, totalCost };
    });
  }),
  // ── جلب كل قوائم المواد ────────────────────────────────────
  list: adminProcedure.input(
    z28.object({
      status: z28.enum(["draft", "active", "archived"]).optional(),
      search: z28.string().optional()
    }).optional()
  ).query(async ({ input }) => {
    let query = db.select({
      id: schema_exports.bom.id,
      productId: schema_exports.bom.productId,
      productName: schema_exports.products.name,
      productSku: schema_exports.products.sku,
      version: schema_exports.bom.version,
      totalCost: schema_exports.bom.totalCost,
      laborCost: schema_exports.bom.laborCost,
      wastagePercentage: schema_exports.bom.wastagePercentage,
      status: schema_exports.bom.status,
      createdAt: schema_exports.bom.createdAt
    }).from(schema_exports.bom).innerJoin(schema_exports.products, eq34(schema_exports.bom.productId, schema_exports.products.id));
    const conditions = [];
    if (input?.status) {
      conditions.push(eq34(schema_exports.bom.status, input.status));
    }
    if (input?.search) {
      conditions.push(
        sql8`${schema_exports.products.name} LIKE ${`%${input.search}%`} OR ${schema_exports.products.sku} LIKE ${`%${input.search}%`}`
      );
    }
    if (conditions.length > 0) {
      query = query.where(and24(...conditions));
    }
    return query.orderBy(desc24(schema_exports.bom.createdAt));
  }),
  // ── الحصول على BOM مفصل مع بنوده ──────────────────────────
  get: adminProcedure.input(z28.object({ bomId: z28.number().int() })).query(async ({ input }) => {
    const bomData = await db.select({
      id: schema_exports.bom.id,
      productId: schema_exports.bom.productId,
      productName: schema_exports.products.name,
      productSku: schema_exports.products.sku,
      version: schema_exports.bom.version,
      description: schema_exports.bom.description,
      totalCost: schema_exports.bom.totalCost,
      laborCost: schema_exports.bom.laborCost,
      wastagePercentage: schema_exports.bom.wastagePercentage,
      status: schema_exports.bom.status,
      createdBy: schema_exports.bom.createdBy,
      approvedBy: schema_exports.bom.approvedBy,
      approvedAt: schema_exports.bom.approvedAt,
      notes: schema_exports.bom.notes,
      createdAt: schema_exports.bom.createdAt,
      updatedAt: schema_exports.bom.updatedAt
    }).from(schema_exports.bom).innerJoin(schema_exports.products, eq34(schema_exports.bom.productId, schema_exports.products.id)).where(eq34(schema_exports.bom.id, input.bomId)).limit(1);
    if (!bomData.length) {
      throw new TRPCError19({
        code: "NOT_FOUND",
        message: "\u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629"
      });
    }
    const items = await db.select({
      id: schema_exports.bomItems.id,
      bomId: schema_exports.bomItems.bomId,
      itemId: schema_exports.bomItems.itemId,
      quantity: schema_exports.bomItems.quantity,
      unitCost: schema_exports.bomItems.unitCost,
      totalCost: schema_exports.bomItems.totalCost,
      notes: schema_exports.bomItems.notes,
      lineNumber: schema_exports.bomItems.lineNumber,
      itemName: schema_exports.inventoryItems.name,
      itemCode: schema_exports.inventoryItems.code,
      itemUnit: schema_exports.inventoryItems.unit,
      itemCategory: schema_exports.inventoryItems.category,
      currentStock: schema_exports.inventoryItems.currentQty
    }).from(schema_exports.bomItems).innerJoin(schema_exports.inventoryItems, eq34(schema_exports.bomItems.itemId, schema_exports.inventoryItems.id)).where(eq34(schema_exports.bomItems.bomId, input.bomId)).orderBy(schema_exports.bomItems.lineNumber);
    return {
      ...bomData[0],
      items
    };
  }),
  // ── تحديث قائمة مواد موجودة ──────────────────────────────
  update: adminProcedure.input(updateBOMSchema).mutation(async ({ input }) => {
    await db.transaction(async (tx) => {
      const [current] = await tx.select().from(schema_exports.bom).where(eq34(schema_exports.bom.id, input.bomId)).for("update").limit(1);
      if (!current) {
        throw new TRPCError19({
          code: "NOT_FOUND",
          message: "\u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629"
        });
      }
      const now = Date.now();
      const updateData = { updatedAt: now };
      if (input.description !== void 0) updateData.description = input.description;
      if (input.notes !== void 0) updateData.notes = input.notes;
      if (input.laborCost !== void 0) updateData.laborCost = input.laborCost;
      if (input.wastagePercentage !== void 0) updateData.wastagePercentage = input.wastagePercentage;
      const laborCost = input.laborCost !== void 0 ? input.laborCost : current.laborCost;
      const wastagePercentage = input.wastagePercentage !== void 0 ? input.wastagePercentage : current.wastagePercentage;
      if (input.items !== void 0) {
        const existing = await tx.select({ itemId: schema_exports.bomItems.itemId }).from(schema_exports.bomItems).where(eq34(schema_exports.bomItems.bomId, current.id));
        const locked = await lockInventoryForCostSheet(tx, [
          ...existing.map((row) => row.itemId),
          ...input.items.map((item) => item.itemId)
        ]);
        assertCapturedUnits(input.items, locked);
        let totalItemsCost = 0;
        const resolvedItems = input.items.map((item, index2) => {
          const invItem = locked.get(item.itemId);
          const itemCost = invItem.unitCost * item.quantity;
          totalItemsCost += itemCost;
          return {
            itemId: item.itemId,
            quantity: item.quantity,
            unitCost: invItem.unitCost,
            totalCost: itemCost,
            notes: item.notes || null,
            lineNumber: index2 + 1
          };
        });
        const wastageAmount = totalItemsCost * (wastagePercentage / 100);
        updateData.totalCost = totalItemsCost + wastageAmount + laborCost;
        await tx.delete(schema_exports.bomItems).where(eq34(schema_exports.bomItems.bomId, current.id));
        for (const item of resolvedItems) {
          await tx.insert(schema_exports.bomItems).values({
            bomId: current.id,
            itemId: item.itemId,
            quantity: item.quantity,
            unitCost: item.unitCost,
            totalCost: item.totalCost,
            notes: item.notes,
            lineNumber: item.lineNumber,
            createdAt: now,
            updatedAt: now
          });
        }
      } else if (input.laborCost !== void 0 || input.wastagePercentage !== void 0) {
        const currentItems = await tx.select({ totalCost: schema_exports.bomItems.totalCost }).from(schema_exports.bomItems).where(eq34(schema_exports.bomItems.bomId, current.id));
        const totalItemsCost = currentItems.reduce((sum, item) => sum + item.totalCost, 0);
        const wastageAmount = totalItemsCost * (wastagePercentage / 100);
        updateData.totalCost = totalItemsCost + wastageAmount + laborCost;
      }
      await tx.update(schema_exports.bom).set(updateData).where(eq34(schema_exports.bom.id, current.id));
      await tx.insert(schema_exports.bomHistory).values({
        bomId: current.id,
        changeType: "updated",
        changedBy: 1,
        oldData: current,
        newData: updateData,
        changedAt: now
      });
    });
    return { success: true };
  }),
  // ── اعتماد قائمة المواد ────────────────────────────────────
  approve: adminProcedure.input(z28.object({ bomId: z28.number().int() })).mutation(async ({ input }) => {
    const now = Date.now();
    await db.update(schema_exports.bom).set({
      status: "active",
      approvedBy: 1,
      approvedAt: now,
      updatedAt: now
    }).where(eq34(schema_exports.bom.id, input.bomId));
    await db.insert(schema_exports.bomHistory).values({
      bomId: input.bomId,
      changeType: "approved",
      changedBy: 1,
      changedAt: now
    });
    return { success: true };
  }),
  // ── أرشفة قائمة المواد ─────────────────────────────────────
  archive: adminProcedure.input(z28.object({ bomId: z28.number().int() })).mutation(async ({ input }) => {
    const now = Date.now();
    await db.update(schema_exports.bom).set({
      status: "archived",
      updatedAt: now
    }).where(eq34(schema_exports.bom.id, input.bomId));
    await db.insert(schema_exports.bomHistory).values({
      bomId: input.bomId,
      changeType: "archived",
      changedBy: 1,
      changedAt: now
    });
    return { success: true };
  }),
  // ── الحصول على السجل التاريخي لقائمة المواد ─────────────────
  getHistory: adminProcedure.input(z28.object({ bomId: z28.number().int() })).query(async ({ input }) => {
    return db.select().from(schema_exports.bomHistory).where(eq34(schema_exports.bomHistory.bomId, input.bomId)).orderBy(desc24(schema_exports.bomHistory.changedAt));
  })
});

// server/bom-rules.router.ts
import { TRPCError as TRPCError20 } from "@trpc/server";
import { z as z29 } from "zod/v4";
var lineageCode = z29.string().trim().min(1).max(64);
var ruleName = z29.string().trim().min(1).max(255);
var productId = z29.string().trim().min(1).max(100).nullable();
var configKey = z29.string().regex(/^(?!__)[A-Za-z][A-Za-z0-9_]{0,63}$/);
var quantity = z29.number().int().positive().max(MAX_BOM_QUANTITY);
var wasteFields = {
  enabled: z29.boolean().default(true),
  wasteNumerator: z29.number().int().min(0).max(MAX_BOM_QUANTITY).default(0),
  wasteDenominator: z29.number().int().positive().max(1e6).default(1)
};
var ruleInput = z29.discriminatedUnion("kind", [
  z29.object({
    kind: z29.literal("fixed_per_order"),
    inventoryItemId: z29.number().int().positive(),
    quantity,
    ...wasteFields
  }).strict(),
  z29.object({
    kind: z29.literal("fixed_per_door"),
    inventoryItemId: z29.number().int().positive(),
    quantity,
    ...wasteFields
  }).strict(),
  z29.object({
    kind: z29.literal("linear_dimension"),
    inventoryItemId: z29.number().int().positive(),
    quantity,
    dimensionKey: configKey,
    ...wasteFields
  }).strict(),
  z29.object({
    kind: z29.literal("area_dimensions"),
    inventoryItemId: z29.number().int().positive(),
    quantity,
    dimensionKey: configKey,
    secondaryDimensionKey: configKey,
    ...wasteFields
  }).strict(),
  z29.object({
    kind: z29.literal("when_selection"),
    inventoryItemId: z29.number().int().positive(),
    quantity,
    selectionKey: configKey,
    selectionValue: z29.string().min(1).max(255),
    appliesPer: z29.enum(["order", "door"]),
    ...wasteFields
  }).strict()
]);
function toDraft(rule) {
  return {
    inventoryItemId: rule.inventoryItemId,
    enabled: rule.enabled,
    kind: rule.kind,
    quantity: rule.quantity,
    dimensionKey: "dimensionKey" in rule ? rule.dimensionKey : null,
    secondaryDimensionKey: "secondaryDimensionKey" in rule ? rule.secondaryDimensionKey : null,
    selectionKey: "selectionKey" in rule ? rule.selectionKey : null,
    selectionValue: "selectionValue" in rule ? rule.selectionValue : null,
    appliesPer: "appliesPer" in rule ? rule.appliesPer : null,
    wasteNumerator: rule.wasteNumerator,
    wasteDenominator: rule.wasteDenominator
  };
}
function rethrow(error) {
  if (error instanceof BomDomainError) {
    throw new TRPCError20({ code: error.code, message: error.message });
  }
  const conflict2 = conflictFromDatabaseError(error);
  if (conflict2) {
    throw new TRPCError20({ code: conflict2.code, message: conflict2.message });
  }
  throw error;
}
async function runBom(work) {
  try {
    return await runRepeatableTransaction(work, isDeadlockError);
  } catch (error) {
    rethrow(error);
  }
}
var adminStaff = requireStaffRole("admin");
var productionManager = requireStaffRole("production_manager");
var bomRulesRouter = router({
  createDraft: adminStaff.input(
    z29.object({
      lineageCode,
      name: ruleName,
      productId: productId.optional()
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      return await runBom(
        (tx) => createDraftBomRuleSet(
          tx,
          {
            lineageCode: input.lineageCode,
            name: input.name,
            productId: input.productId ?? null
          },
          ctx.staff.userId
        )
      );
    } catch (error) {
      rethrow(error);
    }
  }),
  updateDraft: adminStaff.input(
    z29.object({
      ruleSetId: z29.number().int().positive(),
      name: ruleName
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      return await runBom(
        (tx) => updateDraftBomRuleSet(tx, input.ruleSetId, { name: input.name }, ctx.staff.userId)
      );
    } catch (error) {
      rethrow(error);
    }
  }),
  setRules: adminStaff.input(
    z29.object({
      ruleSetId: z29.number().int().positive(),
      rules: z29.array(ruleInput).min(1).max(200)
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      return await runBom(
        (tx) => setDraftBomRules(tx, input.ruleSetId, input.rules.map(toDraft), ctx.staff.userId)
      );
    } catch (error) {
      rethrow(error);
    }
  }),
  publish: adminStaff.input(z29.object({ ruleSetId: z29.number().int().positive() }).strict()).mutation(async ({ input, ctx }) => {
    try {
      return await runBom(
        (tx) => publishBomRuleSet(tx, input.ruleSetId, ctx.staff.userId)
      );
    } catch (error) {
      rethrow(error);
    }
  }),
  createNextVersion: adminStaff.input(z29.object({ ruleSetId: z29.number().int().positive() }).strict()).mutation(async ({ input, ctx }) => {
    try {
      return await runBom(
        (tx) => createNextBomRuleVersion(tx, input.ruleSetId, ctx.staff.userId)
      );
    } catch (error) {
      rethrow(error);
    }
  }),
  /**
   * Production Manager starts snapshot creation.
   * The client may send only the order id. Quantities, configuration,
   * rule version, and the actor come from the server.
   */
  previewOrderReadiness: requireAnyStaffRole([
    "sales_person",
    "sales_coordinator",
    "admin",
    "production_manager"
  ]).input(z29.object({ orderId: z29.number().int().positive() }).strict()).query(async ({ input }) => {
    try {
      return await db.transaction((tx) => previewOrderBomReadiness(tx, input.orderId));
    } catch (error) {
      rethrow(error);
    }
  }),
  createOrderSnapshot: productionManager.input(z29.object({ orderId: z29.number().int().positive() }).strict()).mutation(async ({ input, ctx }) => {
    try {
      return await runBom(
        (tx) => createOrderBomSnapshot(tx, input.orderId, ctx.staff.userId)
      );
    } catch (error) {
      rethrow(error);
    }
  })
});

// server/advance-payment.router.ts
import { TRPCError as TRPCError21 } from "@trpc/server";
import { z as z30 } from "zod/v4";
import { eq as eq35 } from "drizzle-orm";
var orderId = z30.number().int().positive();
var positiveMinor = z30.unknown().transform((value, ctx) => {
  try {
    return coercePositiveMinor(value);
  } catch (error) {
    ctx.addIssue({
      code: "custom",
      message: error instanceof Error ? error.message : "\u0627\u0644\u0645\u0628\u0644\u063A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D"
    });
    return z30.NEVER;
  }
});
function rethrow2(error) {
  if (error instanceof AdvancePaymentError) {
    throw new TRPCError21({ code: error.code, message: error.message });
  }
  throw error;
}
var advanceRouter = router({
  currentPolicy: requireAnyStaffRole(["admin", "sales_coordinator", "stock_manager", "production_manager"]).query(async () => {
    const [policy] = await db.select({
      id: schema_exports.advancePolicies.id,
      requiredAdvanceBps: schema_exports.advancePolicies.requiredAdvanceBps,
      publishedAt: schema_exports.advancePolicies.publishedAt,
      publishedByStaffUserId: schema_exports.advancePolicies.publishedByStaffUserId
    }).from(schema_exports.advancePolicies).where(eq35(schema_exports.advancePolicies.isCurrent, 1)).limit(1);
    return policy ?? null;
  }),
  publishPolicy: requireStaffRole("admin").input(z30.object({ requiredAdvanceBps: z30.number().int().min(0).max(1e4) }).strict()).mutation(async ({ input, ctx }) => {
    try {
      return await publishAdvancePolicy(ctx.staff.userId, input.requiredAdvanceBps);
    } catch (error) {
      rethrow2(error);
    }
  }),
  setAcceptedTotal: requireStaffRole("sales_coordinator").input(z30.object({ orderId, acceptedTotalMinor: positiveMinor }).strict()).mutation(async ({ input, ctx }) => {
    try {
      return await setOrderAcceptedTotal(
        ctx.staff.userId,
        input.orderId,
        input.acceptedTotalMinor
      );
    } catch (error) {
      rethrow2(error);
    }
  }),
  recordPayment: requireStaffRole("sales_coordinator").input(
    z30.object({
      orderId,
      amountMinor: positiveMinor,
      reference: z30.string().max(128).nullable().optional(),
      idempotencyKey: z30.string().regex(CANONICAL_UUID_PATTERN, IDEMPOTENCY_KEY_INVALID)
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      return await recordConfirmedPayment(
        ctx.staff.userId,
        input.orderId,
        input.amountMinor,
        input.reference,
        input.idempotencyKey
      );
    } catch (error) {
      rethrow2(error);
    }
  }),
  /**
   * Read-only staff payment desk snapshot. The result is informational: the
   * mutations above re-check every condition under the order row lock.
   */
  paymentDesk: requireStaffRole("sales_coordinator").input(z30.object({ canonicalNumber: z30.string().min(1).max(64) }).strict()).query(async ({ input }) => {
    try {
      return await db.transaction((tx) => readPaymentDesk(tx, input.canonicalNumber));
    } catch (error) {
      rethrow2(error);
    }
  }),
  eligibility: requireAnyStaffRole(["admin", "sales_coordinator"]).input(z30.object({ orderId }).strict()).query(async ({ input }) => {
    try {
      return await readAdvanceEligibility(db, input.orderId);
    } catch (error) {
      rethrow2(error);
    }
  })
});

// server/reservation.router.ts
import { TRPCError as TRPCError22 } from "@trpc/server";
import { z as z31 } from "zod/v4";
var orderId2 = z31.number().int().positive();
function rethrow3(error) {
  if (error instanceof ReservationError) {
    throw new TRPCError22({ code: error.code, message: error.message });
  }
  throw error;
}
var reservationRouter = router({
  reserve: requireStaffRole("stock_manager").input(z31.object({ orderId: orderId2 }).strict()).mutation(async ({ input, ctx }) => {
    try {
      return await reserveOrder(ctx.staff.userId, input.orderId);
    } catch (error) {
      rethrow3(error);
    }
  }),
  status: requireAnyStaffRole(["admin", "stock_manager", "production_manager", "sales_coordinator"]).input(z31.object({ orderId: orderId2 }).strict()).query(async ({ input }) => {
    try {
      return await reservationStatus(input.orderId);
    } catch (error) {
      rethrow3(error);
    }
  }),
  overridePriority: requireStaffRole("admin").input(z31.object({ orderId: orderId2, priorityAt: z31.number().int().positive() }).strict()).mutation(async ({ input, ctx }) => {
    try {
      return await overrideReservationPriority(ctx.staff.userId, input.orderId, input.priorityAt);
    } catch (error) {
      rethrow3(error);
    }
  })
});

// server/material-release.router.ts
import { TRPCError as TRPCError23 } from "@trpc/server";
import { z as z32 } from "zod/v4";

// server/material-release.ts
import { and as and25, asc as asc6, desc as desc25, eq as eq36, inArray as inArray5 } from "drizzle-orm";
var MATERIAL_RELEASE_COMPLETED_EVENT = "order.material_release.completed";
var IDEMPOTENCY_KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;
var MaterialReleaseError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = "MaterialReleaseError";
    this.code = code;
  }
};
function conflict(message) {
  throw new MaterialReleaseError("CONFLICT", message);
}
function insertIdOf6(result) {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = Number(header?.insertId);
  return Number.isInteger(insertId) && insertId > 0 ? insertId : 0;
}
function assertIdempotencyKey(value) {
  const key = value.trim();
  if (!IDEMPOTENCY_KEY.test(key)) {
    throw new MaterialReleaseError("BAD_REQUEST", "\u0645\u0641\u062A\u0627\u062D \u0645\u0646\u0639 \u0627\u0644\u062A\u0643\u0631\u0627\u0631 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  return key;
}
function requireActor4(actor) {
  if (!Number.isInteger(actor.userId) || actor.userId <= 0 || actor.name.trim().length === 0) {
    conflict("\u0647\u0648\u064A\u0629 \u0627\u0644\u0645\u0648\u0638\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
  }
}
function snapshotAuditMatches2(afterJson, snapshotId) {
  const after = afterJson;
  return after?.snapshotId === snapshotId;
}
function isoDate(now) {
  return new Date(now).toISOString().slice(0, 10);
}
async function paidMinor2(tx, orderId7) {
  const rows = await tx.select({ amountMinor: orderPayments.amountMinor }).from(orderPayments).where(eq36(orderPayments.doorOrderId, orderId7));
  let total = 0n;
  for (const row of rows) {
    if (typeof row.amountMinor !== "bigint" || row.amountMinor <= 0n) conflict("\u062F\u0641\u0639\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
    total += row.amountMinor;
  }
  return total;
}
async function releaseByOrder(tx, orderId7) {
  const [row] = await tx.select({
    id: materialReleases.id,
    doorOrderId: materialReleases.doorOrderId,
    bomSnapshotId: materialReleases.bomSnapshotId,
    advancePolicyId: materialReleases.advancePolicyId,
    idempotencyKey: materialReleases.idempotencyKey
  }).from(materialReleases).where(eq36(materialReleases.doorOrderId, orderId7)).limit(1);
  return row ?? null;
}
async function releaseByKey(tx, key) {
  const [row] = await tx.select({
    id: materialReleases.id,
    doorOrderId: materialReleases.doorOrderId,
    bomSnapshotId: materialReleases.bomSnapshotId,
    advancePolicyId: materialReleases.advancePolicyId,
    idempotencyKey: materialReleases.idempotencyKey
  }).from(materialReleases).where(eq36(materialReleases.idempotencyKey, key)).limit(1);
  return row ?? null;
}
async function completedLines(tx, issueId) {
  return tx.select({
    reservationLineId: materialIssueLines.reservationLineId,
    bomSnapshotLineId: materialIssueLines.bomSnapshotLineId,
    inventoryItemId: materialIssueLines.inventoryItemId,
    issuedQty: materialIssueLines.issuedQty,
    unit: materialIssueLines.unit,
    inventoryTransactionId: materialIssueLines.inventoryTransactionId
  }).from(materialIssueLines).where(eq36(materialIssueLines.materialIssueId, issueId)).orderBy(asc6(materialIssueLines.id));
}
async function provenRelease(tx, order, release) {
  if (order.commercialStatus !== "approved" || order.materialState !== "released" || !order.canonicalNumber || order.reservationAdvancePolicyId == null || order.reservationAdvancePolicyId !== release.advancePolicyId) {
    conflict("\u0633\u062C\u0644 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644");
  }
  const [snapshot] = await tx.select({ id: bomSnapshots.id }).from(bomSnapshots).where(eq36(bomSnapshots.doorOrderId, order.id)).limit(1);
  if (!snapshot || snapshot.id !== release.bomSnapshotId) conflict("\u0633\u062C\u0644 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644");
  const [issue] = await tx.select({ id: materialIssues.id }).from(materialIssues).where(eq36(materialIssues.materialReleaseId, release.id)).limit(1);
  if (!issue) conflict("\u0633\u062C\u0644 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644");
  const [audit] = await tx.select({ afterJson: auditEvents.afterJson }).from(auditEvents).where(
    and25(
      eq36(auditEvents.entityType, "door_order"),
      eq36(auditEvents.entityId, order.id),
      eq36(auditEvents.eventType, MATERIAL_RELEASE_COMPLETED_EVENT)
    )
  ).limit(1);
  const after = audit?.afterJson;
  if (!audit || after?.materialReleaseId !== release.id) conflict("\u0633\u062C\u0644 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644");
  const lines = await completedLines(tx, issue.id);
  const requirements = await tx.select({ id: bomSnapshotLines.id, requiredQty: bomSnapshotLines.requiredQty }).from(bomSnapshotLines).where(eq36(bomSnapshotLines.snapshotId, snapshot.id));
  const consumed = await tx.select({
    id: reservationLines.id,
    bomSnapshotLineId: reservationLines.bomSnapshotLineId,
    reservedQty: reservationLines.reservedQty,
    status: reservationLines.status
  }).from(reservationLines).where(eq36(reservationLines.doorOrderId, order.id));
  if (lines.length !== requirements.length || consumed.length !== requirements.length) {
    conflict("\u0633\u062C\u0644 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644");
  }
  const lineByReservation = new Map(lines.map((line) => [line.reservationLineId, line]));
  for (const requirement of requirements) {
    const row = consumed.find((item) => item.bomSnapshotLineId === requirement.id);
    const issued = row ? lineByReservation.get(row.id) : void 0;
    if (!row || row.status !== "consumed" || row.reservedQty !== requirement.requiredQty || !issued || issued.issuedQty !== requirement.requiredQty) {
      conflict("\u0633\u062C\u0644 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644");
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
    lines
  };
}
async function releaseInTx(tx, actor, orderId7, idempotencyKey3, now) {
  const [order] = await tx.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor,
    reservationAdvancePolicyId: doorOrders.reservationAdvancePolicyId
  }).from(doorOrders).where(eq36(doorOrders.id, orderId7)).for("update").limit(1);
  if (!order) throw new MaterialReleaseError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (order.commercialStatus == null || !order.canonicalNumber) {
    conflict("\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0639\u0644\u0649 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629");
  }
  const byKey = await releaseByKey(tx, idempotencyKey3);
  const byOrder = await releaseByOrder(tx, order.id);
  if (byKey && byKey.doorOrderId !== order.id) conflict("\u0645\u0641\u062A\u0627\u062D \u0645\u0646\u0639 \u0627\u0644\u062A\u0643\u0631\u0627\u0631 \u0645\u0633\u062A\u062E\u062F\u0645 \u0644\u0637\u0644\u0628 \u0622\u062E\u0631");
  if (byOrder && byOrder.idempotencyKey !== idempotencyKey3) conflict("\u0627\u0644\u0637\u0644\u0628 \u0635\u064F\u0631\u0641 \u0628\u0645\u0641\u062A\u0627\u062D \u0622\u062E\u0631");
  if (byOrder && byKey && byOrder.id === byKey.id) return provenRelease(tx, order, byOrder);
  if (order.materialState === "released" || byOrder || byKey) conflict("\u0633\u062C\u0644 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644");
  if (order.commercialStatus !== "approved") conflict("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u0625\u0644\u0627 \u0644\u0637\u0644\u0628 \u0645\u0639\u062A\u0645\u062F");
  if (order.materialState !== "fully_reserved") conflict("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u0625\u0644\u0627 \u0628\u0639\u062F \u0627\u0643\u062A\u0645\u0627\u0644 \u0627\u0644\u062D\u062C\u0632");
  if (order.reservationAdvancePolicyId == null) conflict("\u0644\u0627 \u062A\u0648\u062C\u062F \u0633\u064A\u0627\u0633\u0629 \u062F\u0641\u0639\u0629 \u0645\u0642\u062F\u0645\u0629 \u0645\u062B\u0628\u062A\u0629 \u0644\u0644\u062D\u062C\u0632");
  if (order.acceptedTotalMinor == null || order.acceptedTotalMinor <= 0n) conflict("\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u0642\u0628\u0648\u0644 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  const [snapshot] = await tx.select({ id: bomSnapshots.id }).from(bomSnapshots).where(eq36(bomSnapshots.doorOrderId, order.id)).for("update").limit(1);
  if (!snapshot) conflict("\u0644\u0627 \u062A\u0648\u062C\u062F \u0644\u0642\u0637\u0629 \u0645\u0648\u0627\u062F \u0644\u0644\u0637\u0644\u0628");
  const [audit] = await tx.select({ afterJson: auditEvents.afterJson }).from(auditEvents).where(
    and25(
      eq36(auditEvents.entityType, "door_order"),
      eq36(auditEvents.entityId, order.id),
      eq36(auditEvents.eventType, BOM_SNAPSHOT_CREATED_EVENT)
    )
  ).limit(1);
  if (!audit || !snapshotAuditMatches2(audit.afterJson, snapshot.id)) {
    conflict("\u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0628\u0644\u0627 \u0633\u062C\u0644 \u062A\u062F\u0642\u064A\u0642 \u0645\u0637\u0627\u0628\u0642");
  }
  const requirements = await tx.select({
    id: bomSnapshotLines.id,
    lineNumber: bomSnapshotLines.lineNumber,
    inventoryItemId: bomSnapshotLines.inventoryItemId,
    requiredQty: bomSnapshotLines.requiredQty,
    unit: bomSnapshotLines.unit
  }).from(bomSnapshotLines).where(eq36(bomSnapshotLines.snapshotId, snapshot.id)).orderBy(asc6(bomSnapshotLines.lineNumber), asc6(bomSnapshotLines.id));
  if (requirements.length === 0) conflict("\u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u0628\u0644\u0627 \u0645\u062A\u0637\u0644\u0628\u0627\u062A");
  const reservations = await tx.select({
    id: reservationLines.id,
    bomSnapshotLineId: reservationLines.bomSnapshotLineId,
    inventoryItemId: reservationLines.inventoryItemId,
    reservedQty: reservationLines.reservedQty,
    status: reservationLines.status
  }).from(reservationLines).where(eq36(reservationLines.doorOrderId, order.id)).orderBy(asc6(reservationLines.id)).for("update");
  if (reservations.length !== requirements.length) conflict("\u0627\u0644\u062D\u062C\u0632 \u0644\u0627 \u064A\u0637\u0627\u0628\u0642 \u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F");
  const reservationByLine = new Map(reservations.map((row) => [row.bomSnapshotLineId, row]));
  if (reservationByLine.size !== reservations.length) conflict("\u0633\u062C\u0644 \u0627\u0644\u062D\u062C\u0632 \u0645\u0643\u0631\u0631 \u0644\u0646\u0641\u0633 \u0628\u0646\u062F \u0627\u0644\u0644\u0642\u0637\u0629");
  const itemIds = [...new Set(requirements.map((line) => line.inventoryItemId))].sort((a, b) => a - b);
  const items = /* @__PURE__ */ new Map();
  for (const itemId of itemIds) {
    const [item] = await tx.select({
      id: inventoryItems.id,
      unit: inventoryItems.unit,
      currentQty: inventoryItems.currentQty,
      reservedQty: inventoryItems.reservedQty
    }).from(inventoryItems).where(eq36(inventoryItems.id, itemId)).for("update").limit(1);
    if (!item) conflict("\u0645\u0627\u062F\u0629 \u0627\u0644\u0644\u0642\u0637\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0648\u0646");
    items.set(itemId, item);
  }
  for (const requirement of requirements) {
    if (!Number.isInteger(requirement.requiredQty) || requirement.requiredQty <= 0) {
      conflict("\u0643\u0645\u064A\u0629 \u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
    }
    const reservation = reservationByLine.get(requirement.id);
    const item = items.get(requirement.inventoryItemId);
    if (!reservation || !item) conflict("\u0628\u0646\u062F \u0627\u0644\u0644\u0642\u0637\u0629 \u0628\u0644\u0627 \u062D\u062C\u0632 \u0641\u0639\u0627\u0644");
    if (reservation.status !== "active") conflict("\u0644\u0627 \u064A\u0645\u0643\u0646 \u0635\u0631\u0641 \u062D\u062C\u0632 \u063A\u064A\u0631 \u0641\u0639\u0627\u0644");
    if (reservation.reservedQty !== requirement.requiredQty) conflict("\u0643\u0645\u064A\u0629 \u0627\u0644\u062D\u062C\u0632 \u0644\u0627 \u062A\u0637\u0627\u0628\u0642 \u0627\u062D\u062A\u064A\u0627\u062C \u0627\u0644\u0644\u0642\u0637\u0629");
    if (reservation.inventoryItemId !== requirement.inventoryItemId || item.unit !== requirement.unit) {
      conflict("\u0628\u0646\u062F \u0627\u0644\u062D\u062C\u0632 \u0644\u0627 \u064A\u0637\u0627\u0628\u0642 \u0644\u0642\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u062F");
    }
  }
  const active = await tx.select({
    inventoryItemId: reservationLines.inventoryItemId,
    reservedQty: reservationLines.reservedQty,
    doorOrderId: reservationLines.doorOrderId
  }).from(reservationLines).where(
    and25(inArray5(reservationLines.inventoryItemId, itemIds), eq36(reservationLines.status, "active"))
  );
  for (const itemId of itemIds) {
    const sum = active.filter((line) => line.inventoryItemId === itemId).reduce((total, line) => total + line.reservedQty, 0);
    if (items.get(itemId).reservedQty !== sum) conflict("\u0630\u0627\u0643\u0631\u0629 \u0627\u0644\u062D\u062C\u0632 \u0644\u0627 \u062A\u0637\u0627\u0628\u0642 \u0633\u0637\u0648\u0631 \u0627\u0644\u062D\u062C\u0632");
  }
  const [policy] = await tx.select({ requiredAdvanceBps: advancePolicies.requiredAdvanceBps }).from(advancePolicies).where(eq36(advancePolicies.id, order.reservationAdvancePolicyId)).limit(1);
  if (!policy || !Number.isInteger(policy.requiredAdvanceBps) || policy.requiredAdvanceBps < 0 || policy.requiredAdvanceBps > 1e4) {
    conflict("\u0633\u064A\u0627\u0633\u0629 \u0627\u0644\u062F\u0641\u0639\u0629 \u0627\u0644\u0645\u0642\u062F\u0645\u0629 \u0627\u0644\u0645\u062B\u0628\u062A\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629");
  }
  let required = 0n;
  try {
    required = requiredAdvanceMinor(order.acceptedTotalMinor, policy.requiredAdvanceBps);
  } catch (error) {
    if (error instanceof AdvancePaymentError) conflict("\u0627\u0644\u062F\u0641\u0639\u0629 \u0627\u0644\u0645\u0642\u062F\u0645\u0629 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u0629");
    throw error;
  }
  if (await paidMinor2(tx, order.id) < required) conflict("\u0627\u0644\u062F\u0641\u0639\u0629 \u0627\u0644\u0645\u0642\u062F\u0645\u0629 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u0629");
  const releaseInsert = await tx.insert(materialReleases).values({
    doorOrderId: order.id,
    bomSnapshotId: snapshot.id,
    advancePolicyId: order.reservationAdvancePolicyId,
    idempotencyKey: idempotencyKey3,
    releasedByStaffUserId: actor.userId,
    releasedAt: now,
    createdAt: now
  });
  const materialReleaseId = insertIdOf6(releaseInsert);
  if (materialReleaseId <= 0) throw new Error("material release id was not created");
  const issueInsert = await tx.insert(materialIssues).values({
    materialReleaseId,
    issuedByStaffUserId: actor.userId,
    issuedAt: now,
    createdAt: now
  });
  const materialIssueId = insertIdOf6(issueInsert);
  if (materialIssueId <= 0) throw new Error("material issue id was not created");
  const issuedByItem = /* @__PURE__ */ new Map();
  const lines = [];
  const running = new Map(itemIds.map((id) => [id, items.get(id).currentQty]));
  for (const requirement of requirements) {
    const reservation = reservationByLine.get(requirement.id);
    const balanceBefore = running.get(requirement.inventoryItemId);
    const balanceAfter = balanceBefore - requirement.requiredQty;
    if (balanceAfter < 0) conflict("\u0627\u0644\u0643\u0645\u064A\u0629 \u0627\u0644\u0645\u062A\u0627\u062D\u0629 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0648\u0646 \u063A\u064A\u0631 \u0643\u0627\u0641\u064A\u0629");
    const txInsert = await tx.insert(inventoryTransactions).values({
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
      createdAt: now
    });
    const inventoryTransactionId = insertIdOf6(txInsert);
    if (inventoryTransactionId <= 0) throw new Error("inventory transaction id was not created");
    const lineInsert = await tx.insert(materialIssueLines).values({
      materialIssueId,
      reservationLineId: reservation.id,
      bomSnapshotLineId: requirement.id,
      inventoryItemId: requirement.inventoryItemId,
      issuedQty: requirement.requiredQty,
      unit: requirement.unit,
      inventoryTransactionId,
      createdAt: now
    });
    if (insertIdOf6(lineInsert) <= 0) throw new Error("material issue line id was not created");
    await tx.update(reservationLines).set({ status: "consumed", updatedAt: now }).where(eq36(reservationLines.id, reservation.id));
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
      inventoryTransactionId
    });
  }
  for (const itemId of itemIds) {
    const item = items.get(itemId);
    const issueQty = issuedByItem.get(itemId) ?? 0;
    const currentQty = item.currentQty - issueQty;
    const reservedQty = item.reservedQty - issueQty;
    if (currentQty < 0 || reservedQty < 0 || reservedQty > currentQty) {
      conflict("\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0635\u0631\u0641 \u0627\u0644\u0645\u062E\u0632\u0648\u0646");
    }
    await tx.update(inventoryItems).set({ currentQty, reservedQty, lastConsumed: isoDate(now), updatedAt: now }).where(eq36(inventoryItems.id, itemId));
  }
  await tx.update(doorOrders).set({ materialState: "released", updatedAt: now }).where(eq36(doorOrders.id, order.id));
  await tx.insert(auditEvents).values({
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
      advancePolicyId: order.reservationAdvancePolicyId,
      idempotencyKey: idempotencyKey3,
      materialState: "released",
      lines
    }
  });
  return {
    applied: true,
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    materialReleaseId,
    materialIssueId,
    bomSnapshotId: snapshot.id,
    advancePolicyId: order.reservationAdvancePolicyId,
    materialState: "released",
    commercialStatus: "approved",
    lines
  };
}
async function releaseMaterials(actor, orderId7, idempotencyKeyInput, now = Date.now()) {
  requireActor4(actor);
  if (!Number.isInteger(orderId7) || orderId7 <= 0) {
    throw new MaterialReleaseError("BAD_REQUEST", "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const idempotencyKey3 = assertIdempotencyKey(idempotencyKeyInput);
  try {
    return await withReservationAllocator(
      (connDb) => connDb.transaction((tx) => releaseInTx(tx, actor, orderId7, idempotencyKey3, now))
    );
  } catch (error) {
    if (error instanceof MaterialReleaseError) throw error;
    if (error instanceof ReservationError) {
      throw new MaterialReleaseError(error.code === "NOT_FOUND" ? "NOT_FOUND" : "CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F");
    }
    const dbConflict = conflictFromReservationDatabaseError(error);
    if (dbConflict) throw new MaterialReleaseError("CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F");
    throw error;
  }
}
async function materialReleaseStatus(orderId7) {
  if (!Number.isInteger(orderId7) || orderId7 <= 0) {
    throw new MaterialReleaseError("BAD_REQUEST", "\u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D");
  }
  const [order] = await db.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    reservationAdvancePolicyId: doorOrders.reservationAdvancePolicyId
  }).from(doorOrders).where(eq36(doorOrders.id, orderId7)).limit(1);
  if (!order) throw new MaterialReleaseError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  if (order.commercialStatus == null || !order.canonicalNumber) {
    conflict("\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0639\u0644\u0649 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629");
  }
  const release = await releaseByOrder(db, order.id);
  if (order.materialState === "released" || release) {
    if (!release) conflict("\u0633\u062C\u0644 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644");
    const proven = await provenRelease(db, order, release);
    return {
      released: true,
      orderId: order.id,
      canonicalNumber: order.canonicalNumber,
      materialState: order.materialState,
      commercialStatus: order.commercialStatus,
      release: proven
    };
  }
  return {
    released: false,
    orderId: order.id,
    canonicalNumber: order.canonicalNumber,
    materialState: order.materialState,
    commercialStatus: order.commercialStatus,
    release: null
  };
}
async function readMaterialReleaseQueue(reader, filter) {
  const allowedStates = ["pending_materials", "partially_reserved", "fully_reserved", "released"];
  const rows = await reader.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    customerName: doorOrders.customerName,
    customerPhone: doorOrders.customerPhone,
    productName: doorOrders.productName,
    totalDoors: doorOrders.totalDoors,
    commercialStatus: doorOrders.commercialStatus,
    materialState: doorOrders.materialState,
    createdAt: doorOrders.createdAt
  }).from(doorOrders).where(
    and25(
      eq36(doorOrders.commercialStatus, "approved"),
      inArray5(doorOrders.materialState, allowedStates)
    )
  ).orderBy(desc25(doorOrders.createdAt));
  let items = rows.filter(
    (row) => Boolean(row.canonicalNumber && row.commercialStatus)
  ).map((row) => ({
    id: row.id,
    canonicalNumber: row.canonicalNumber,
    customerName: row.customerName ?? "",
    customerPhone: row.customerPhone ?? "",
    productName: row.productName ?? "",
    totalDoors: row.totalDoors ?? 1,
    commercialStatus: row.commercialStatus,
    materialState: row.materialState,
    canRelease: row.commercialStatus === "approved" && row.materialState === "fully_reserved",
    createdAt: Number(row.createdAt)
  }));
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
      (item) => item.canonicalNumber.toLowerCase().includes(q) || item.customerName.toLowerCase().includes(q) || item.customerPhone.includes(q)
    );
  }
  return items;
}
async function readMaterialReleaseDeskDetails(reader, lookup) {
  let orderRow;
  if (lookup.orderId != null) {
    const [row] = await reader.select({
      id: doorOrders.id,
      canonicalNumber: doorOrders.canonicalNumber,
      customerName: doorOrders.customerName,
      customerPhone: doorOrders.customerPhone,
      productName: doorOrders.productName,
      totalDoors: doorOrders.totalDoors,
      commercialStatus: doorOrders.commercialStatus,
      materialState: doorOrders.materialState,
      acceptedTotalMinor: doorOrders.acceptedTotalMinor,
      reservationAdvancePolicyId: doorOrders.reservationAdvancePolicyId,
      createdAt: doorOrders.createdAt
    }).from(doorOrders).where(eq36(doorOrders.id, lookup.orderId)).limit(1);
    orderRow = row;
  } else if (lookup.canonicalNumber != null && lookup.canonicalNumber.trim().length > 0) {
    const [row] = await reader.select({
      id: doorOrders.id,
      canonicalNumber: doorOrders.canonicalNumber,
      customerName: doorOrders.customerName,
      customerPhone: doorOrders.customerPhone,
      productName: doorOrders.productName,
      totalDoors: doorOrders.totalDoors,
      commercialStatus: doorOrders.commercialStatus,
      materialState: doorOrders.materialState,
      acceptedTotalMinor: doorOrders.acceptedTotalMinor,
      reservationAdvancePolicyId: doorOrders.reservationAdvancePolicyId,
      createdAt: doorOrders.createdAt
    }).from(doorOrders).where(eq36(doorOrders.canonicalNumber, lookup.canonicalNumber.trim())).limit(1);
    orderRow = row;
  } else {
    throw new MaterialReleaseError("BAD_REQUEST", "\u064A\u0631\u062C\u0649 \u062A\u062D\u062F\u064A\u062F \u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u0623\u0648 \u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0645\u0631\u062C\u0639\u064A");
  }
  if (!orderRow || !orderRow.canonicalNumber) {
    throw new MaterialReleaseError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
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
    createdAt: Number(orderRow.createdAt)
  };
  const [releaseRow] = await reader.select({
    id: materialReleases.id,
    doorOrderId: materialReleases.doorOrderId,
    bomSnapshotId: materialReleases.bomSnapshotId,
    advancePolicyId: materialReleases.advancePolicyId,
    idempotencyKey: materialReleases.idempotencyKey,
    releasedByStaffUserId: materialReleases.releasedByStaffUserId,
    releasedAt: materialReleases.releasedAt
  }).from(materialReleases).where(eq36(materialReleases.doorOrderId, order.id)).limit(1);
  let releasedByName = null;
  let materialIssueId = null;
  if (releaseRow) {
    const [user] = await reader.select({ name: staffUsers.name }).from(staffUsers).where(eq36(staffUsers.id, releaseRow.releasedByStaffUserId)).limit(1);
    releasedByName = user?.name ?? `\u0645\u0648\u0638\u0641 #${releaseRow.releasedByStaffUserId}`;
    const [issue] = await reader.select({ id: materialIssues.id }).from(materialIssues).where(eq36(materialIssues.materialReleaseId, releaseRow.id)).limit(1);
    materialIssueId = issue?.id ?? null;
  }
  let advanceSatisfied = false;
  let requiredAdvanceBps = null;
  let requiredAdvanceMinorVal = null;
  let paidMinorVal = 0n;
  let shortfallMinorVal = null;
  const paymentRows = await reader.select({ amountMinor: orderPayments.amountMinor }).from(orderPayments).where(eq36(orderPayments.doorOrderId, order.id));
  paidMinorVal = paymentRows.reduce((tot, r) => tot + BigInt(r.amountMinor), 0n);
  if (orderRow.reservationAdvancePolicyId != null) {
    const [policy] = await reader.select({ requiredAdvanceBps: advancePolicies.requiredAdvanceBps }).from(advancePolicies).where(eq36(advancePolicies.id, orderRow.reservationAdvancePolicyId)).limit(1);
    if (policy && policy.requiredAdvanceBps >= 0 && policy.requiredAdvanceBps <= 1e4) {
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
  const [snapshotRow] = await reader.select({
    id: bomSnapshots.id,
    ruleSetVersion: bomSnapshots.ruleSetVersion,
    lineageCode: bomSnapshots.lineageCode
  }).from(bomSnapshots).where(eq36(bomSnapshots.doorOrderId, order.id)).limit(1);
  let snapshotResult = null;
  if (snapshotRow) {
    const snapLines = await reader.select({
      id: bomSnapshotLines.id,
      lineNumber: bomSnapshotLines.lineNumber,
      inventoryItemId: bomSnapshotLines.inventoryItemId,
      requiredQty: bomSnapshotLines.requiredQty,
      unit: bomSnapshotLines.unit
    }).from(bomSnapshotLines).where(eq36(bomSnapshotLines.snapshotId, snapshotRow.id)).orderBy(asc6(bomSnapshotLines.lineNumber));
    const resLines = await reader.select({
      bomSnapshotLineId: reservationLines.bomSnapshotLineId,
      inventoryItemId: reservationLines.inventoryItemId,
      reservedQty: reservationLines.reservedQty,
      status: reservationLines.status
    }).from(reservationLines).where(eq36(reservationLines.doorOrderId, order.id));
    const itemIds = [...new Set(snapLines.map((l) => l.inventoryItemId))];
    const itemsMap = /* @__PURE__ */ new Map();
    if (itemIds.length > 0) {
      const dbItems = await reader.select({
        id: inventoryItems.id,
        code: inventoryItems.code,
        name: inventoryItems.name,
        currentQty: inventoryItems.currentQty,
        reservedQty: inventoryItems.reservedQty
      }).from(inventoryItems).where(inArray5(inventoryItems.id, itemIds));
      for (const item of dbItems) {
        itemsMap.set(item.id, item);
      }
    }
    const resMap = /* @__PURE__ */ new Map();
    for (const r of resLines) {
      resMap.set(r.bomSnapshotLineId, r);
    }
    const deskLines = snapLines.map((line) => {
      const item = itemsMap.get(line.inventoryItemId);
      const res = resMap.get(line.id);
      const reservedQty = res?.reservedQty ?? 0;
      const currentQty = item?.currentQty ?? 0;
      const itemReservedTotal = item?.reservedQty ?? 0;
      const availableQty = Math.max(0, currentQty - itemReservedTotal);
      const shortageQty = Math.max(0, line.requiredQty - reservedQty);
      const isReserved = reservedQty >= line.requiredQty && (res?.status === "active" || res?.status === "consumed");
      return {
        snapshotLineId: line.id,
        lineNumber: line.lineNumber,
        inventoryItemId: line.inventoryItemId,
        itemCode: item?.code ?? `INV-${line.inventoryItemId}`,
        itemName: item?.name ?? `\u0645\u0627\u062F\u0629 #${line.inventoryItemId}`,
        unit: line.unit,
        requiredQty: line.requiredQty,
        reservedQty,
        currentQty,
        availableQty,
        shortageQty,
        isReserved
      };
    });
    snapshotResult = {
      id: snapshotRow.id,
      ruleSetVersion: snapshotRow.ruleSetVersion,
      lineageCode: snapshotRow.lineageCode,
      lines: deskLines
    };
  }
  const isReleased = Boolean(releaseRow || order.materialState === "released");
  const canRelease = !isReleased && order.commercialStatus === "approved" && order.materialState === "fully_reserved" && advanceSatisfied;
  const canReserve = !isReleased && order.commercialStatus === "approved" && (order.materialState === "pending_materials" || order.materialState === "partially_reserved");
  let blockingReason = null;
  if (isReleased) {
    blockingReason = "\u062A\u0645 \u0635\u0631\u0641 \u0627\u0644\u0645\u0648\u0627\u062F \u0628\u0627\u0644\u0641\u0639\u0644 \u0644\u0644\u0645\u0635\u0646\u0639";
  } else if (order.commercialStatus !== "approved") {
    blockingReason = "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0639\u062A\u0645\u062F \u062A\u062C\u0627\u0631\u064A\u0627\u064B";
  } else if (!snapshotResult || snapshotResult.lines.length === 0) {
    blockingReason = "\u0644\u0627 \u062A\u0648\u062C\u062F \u0644\u0642\u0637\u0629 \u0645\u0648\u0627\u062F BOM \u0644\u0644\u0637\u0644\u0628";
  } else if (order.materialState === "not_started") {
    blockingReason = "\u0644\u0645 \u062A\u0628\u062F\u0623 \u0625\u062C\u0631\u0627\u0621\u0627\u062A \u0627\u0644\u0645\u0648\u0627\u062F \u0628\u0639\u062F";
  } else if (order.materialState === "pending_materials") {
    blockingReason = "\u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u062D\u062C\u0632 \u0627\u0644\u0645\u0648\u0627\u062F \u0648\u062A\u062E\u0635\u064A\u0635\u0647\u0627 \u0641\u064A \u0627\u0644\u0645\u062E\u0632\u0648\u0646";
  } else if (order.materialState === "partially_reserved") {
    blockingReason = "\u064A\u0648\u062C\u062F \u0646\u0642\u0635 \u0641\u064A \u0628\u0639\u0636 \u0645\u0648\u0627\u062F \u0627\u0644\u0645\u062E\u0632\u0648\u0646\u060C \u0627\u0644\u062D\u062C\u0632 \u062C\u0632\u0626\u064A \u0641\u0642\u0637";
  } else if (!advanceSatisfied) {
    blockingReason = "\u0627\u0644\u062F\u0641\u0639\u0629 \u0627\u0644\u0645\u0642\u062F\u0645\u0629 \u0627\u0644\u0645\u0637\u0644\u0648\u0628\u0629 \u063A\u064A\u0631 \u0645\u0633\u062F\u062F\u0629 \u0628\u0627\u0644\u0643\u0627\u0645\u0644 \u0628\u0639\u062F";
  }
  return {
    order,
    advance: {
      policyId: orderRow.reservationAdvancePolicyId,
      requiredAdvanceBps,
      requiredAdvanceMinor: requiredAdvanceMinorVal == null ? null : requiredAdvanceMinorVal.toString(),
      paidMinor: paidMinorVal.toString(),
      satisfied: advanceSatisfied,
      shortfallMinor: shortfallMinorVal == null ? null : shortfallMinorVal.toString()
    },
    snapshot: snapshotResult,
    release: {
      released: isReleased,
      materialReleaseId: releaseRow?.id ?? null,
      materialIssueId,
      releasedAt: releaseRow ? Number(releaseRow.releasedAt) : null,
      releasedByName,
      idempotencyKey: releaseRow?.idempotencyKey ?? null
    },
    canRelease,
    canReserve,
    blockingReason
  };
}

// server/material-release.router.ts
var orderId3 = z32.number().int().positive();
var idempotencyKey = z32.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/);
function rethrow4(error) {
  if (error instanceof MaterialReleaseError) {
    throw new TRPCError23({ code: error.code, message: error.message });
  }
  throw error;
}
var materialReleaseRouter = router({
  release: requireStaffRole("stock_manager").input(z32.object({ orderId: orderId3, idempotencyKey }).strict()).mutation(async ({ input, ctx }) => {
    try {
      return await releaseMaterials(ctx.staff, input.orderId, input.idempotencyKey);
    } catch (error) {
      rethrow4(error);
    }
  }),
  status: requireAnyStaffRole(["admin", "stock_manager", "production_manager", "sales_coordinator"]).input(z32.object({ orderId: orderId3 }).strict()).query(async ({ input }) => {
    try {
      return await materialReleaseStatus(input.orderId);
    } catch (error) {
      rethrow4(error);
    }
  }),
  queue: requireAnyStaffRole(["stock_manager", "admin", "production_manager"]).input(
    z32.object({
      status: z32.enum(["all", "ready_for_release", "pending_reservation", "partially_reserved", "released"]).optional(),
      search: z32.string().optional()
    }).optional()
  ).query(async ({ input }) => {
    try {
      const orders = await readMaterialReleaseQueue(db, input);
      return { orders };
    } catch (error) {
      rethrow4(error);
    }
  }),
  deskDetails: requireAnyStaffRole(["admin", "stock_manager", "production_manager", "sales_coordinator"]).input(
    z32.object({
      orderId: z32.number().int().positive().optional(),
      canonicalNumber: z32.string().trim().optional()
    }).refine(
      (data) => data.orderId != null || data.canonicalNumber != null && data.canonicalNumber.length > 0,
      { message: "\u064A\u0631\u062C\u0649 \u062A\u062D\u062F\u064A\u062F \u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628 \u0623\u0648 \u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0645\u0631\u062C\u0639\u064A" }
    )
  ).query(async ({ input }) => {
    try {
      return await readMaterialReleaseDeskDetails(db, input);
    } catch (error) {
      rethrow4(error);
    }
  })
});

// server/commercial-release.router.ts
import { TRPCError as TRPCError24 } from "@trpc/server";
import { z as z33 } from "zod/v4";

// server/commercial-release.ts
import { and as and26, desc as desc26, eq as eq37, isNotNull, ne as ne4 } from "drizzle-orm";
var CommercialReleaseError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CommercialReleaseError";
    this.code = code;
  }
};
function databaseErrorParts4(error) {
  const found = [];
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    found.push({
      errno: typeof record.errno === "number" ? record.errno : null,
      code: typeof record.code === "string" ? record.code : "",
      message: typeof record.message === "string" ? record.message : ""
    });
    if ("cause" in record) queue.push(record.cause);
  }
  return found;
}
function conflictFromCommercialDatabaseError(error) {
  for (const part of databaseErrorParts4(error)) {
    if (part.errno === 1062 || part.code === "ER_DUP_ENTRY" || part.message.includes("Duplicate entry")) {
      return new CommercialReleaseError(
        "CONFLICT",
        "\u062A\u0645 \u0625\u0635\u062F\u0627\u0631 \u0625\u0630\u0646 \u0635\u0631\u0641 \u062A\u062C\u0627\u0631\u064A \u0644\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0645\u0633\u0628\u0642\u0627\u064B \u0623\u0648 \u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0645\u0641\u062A\u0627\u062D \u0639\u062F\u0645 \u0627\u0644\u062A\u0643\u0631\u0627\u0631"
      );
    }
    if (part.errno === 1205 || part.errno === 1213 || part.code === "ER_LOCK_WAIT_TIMEOUT" || part.code === "ER_LOCK_DEADLOCK" || part.message.includes("Lock wait timeout") || part.message.includes("Deadlock found")) {
      return new CommercialReleaseError("CONFLICT", "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0642\u0641\u0644 \u0627\u0644\u0633\u062C\u0644\u0627\u062A\u061B \u064A\u0631\u062C\u0649 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629");
    }
  }
  return null;
}
async function readCommercialReleaseEligibility(reader, orderId7) {
  const [order] = await reader.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    customerName: doorOrders.customerName,
    customerPhone: doorOrders.customerPhone,
    commercialStatus: doorOrders.commercialStatus,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor
  }).from(doorOrders).where(eq37(doorOrders.id, orderId7)).limit(1);
  if (!order) {
    throw new CommercialReleaseError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  }
  const [existingRelease] = await reader.select().from(commercialReleases).where(eq37(commercialReleases.doorOrderId, orderId7)).limit(1);
  const alreadyReleased = !!existingRelease;
  const ineligibilityReasons = [];
  if (alreadyReleased) {
    ineligibilityReasons.push("\u062A\u0645 \u0625\u0635\u062F\u0627\u0631 \u0625\u0630\u0646 \u0627\u0644\u0635\u0631\u0641 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u0644\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0645\u0633\u0628\u0642\u0627\u064B");
  }
  if (!order.canonicalNumber || order.commercialStatus !== "approved") {
    ineligibilityReasons.push(
      `\u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0641\u064A \u062D\u0627\u0644\u0629 \u0627\u0639\u062A\u0645\u0627\u062F \u062A\u062C\u0627\u0631\u064A \u0646\u0647\u0627\u0626\u064A (\u0627\u0644\u062D\u0627\u0644\u0629 \u0627\u0644\u062D\u0627\u0644\u064A\u0629: ${order.commercialStatus ?? "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F\u0629"})`
    );
  }
  const accepted = parseExactMinor(order.acceptedTotalMinor);
  if (accepted == null || accepted <= 0n) {
    ineligibilityReasons.push("\u0644\u0645 \u064A\u062A\u0645 \u062A\u062D\u062F\u064A\u062F \u0625\u062C\u0645\u0627\u0644\u064A \u062A\u0639\u0627\u0642\u062F\u064A \u0645\u0642\u0628\u0648\u0644 \u0645\u0648\u062C\u0628 \u0644\u0644\u0637\u0644\u0628");
  }
  const totalPaid = await sumConfirmedPayments(reader, orderId7) ?? 0n;
  const acceptedStr = accepted != null ? minorToString(accepted) : null;
  const paidStr = minorToString(totalPaid);
  const fullyPaid = accepted != null && totalPaid >= accepted;
  const remaining = accepted != null && totalPaid < accepted ? accepted - totalPaid : 0n;
  const remainingStr = minorToString(remaining);
  if (accepted != null && !fullyPaid) {
    ineligibilityReasons.push(
      `\u0644\u0645 \u064A\u0643\u062A\u0645\u0644 \u0633\u062F\u0627\u062F \u0643\u0627\u0645\u0644 \u0627\u0644\u0645\u0628\u0644\u063A \u0627\u0644\u0645\u0633\u062A\u062D\u0642 (\u0627\u0644\u0645\u062A\u0628\u0642\u064A: ${remainingStr} \u0647\u0644\u0644\u0629)`
    );
  }
  const wos = await reader.select({
    id: workOrders.id,
    woNumber: workOrders.woNumber,
    status: workOrders.status
  }).from(workOrders).where(eq37(workOrders.orderId, orderId7));
  const activeWos = wos.filter((w) => w.status !== "cancelled");
  const completedWos = activeWos.filter((w) => w.status === "completed");
  const isProductionComplete = activeWos.length > 0 && completedWos.length === activeWos.length;
  if (activeWos.length === 0) {
    ineligibilityReasons.push("\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u0648\u0627\u0645\u0631 \u062A\u0634\u063A\u064A\u0644 \u0645\u0624\u0647\u0644\u0629 (\u063A\u064A\u0631 \u0645\u0644\u063A\u0627\u0629) \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628");
  } else if (!isProductionComplete) {
    const uncompleted = activeWos.filter((w) => w.status !== "completed");
    ineligibilityReasons.push(
      `\u064A\u0648\u062C\u062F \u0623\u0648\u0627\u0645\u0631 \u062A\u0634\u063A\u064A\u0644 \u0644\u0645 \u062A\u0643\u062A\u0645\u0644 \u0628\u0639\u062F: ${uncompleted.map((w) => w.woNumber).join(", ")}`
    );
  }
  const inspectionsSummary = [];
  for (const wo of activeWos) {
    const [latestQc] = await reader.select({
      id: qcInspections.id,
      result: qcInspections.result,
      inspectedAt: qcInspections.inspectedAt
    }).from(qcInspections).where(
      and26(
        eq37(qcInspections.qcType, "final"),
        eq37(qcInspections.orderSource, "door_order"),
        eq37(qcInspections.sourceId, wo.id)
      )
    ).orderBy(desc26(qcInspections.id)).limit(1);
    if (!latestQc) {
      inspectionsSummary.push({
        workOrderId: wo.id,
        woNumber: wo.woNumber,
        latestResult: "pending",
        inspectionId: null,
        inspectedAt: null
      });
      ineligibilityReasons.push(`\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 ${wo.woNumber} \u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0646\u0647\u0627\u0626\u064A \u0644\u0644\u062C\u0648\u062F\u0629`);
    } else {
      inspectionsSummary.push({
        workOrderId: wo.id,
        woNumber: wo.woNumber,
        latestResult: latestQc.result,
        inspectionId: latestQc.id,
        inspectedAt: latestQc.inspectedAt
      });
      if (latestQc.result !== "pass") {
        ineligibilityReasons.push(
          `\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 ${wo.woNumber} \u0644\u0645 \u064A\u062C\u062A\u0632 \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0646\u0647\u0627\u0626\u064A \u0644\u0644\u062C\u0648\u062F\u0629 (\u0627\u0644\u0646\u062A\u064A\u062C\u0629: ${latestQc.result})`
        );
      }
    }
  }
  const passedCount = inspectionsSummary.filter((i) => i.latestResult === "pass").length;
  const failedCount = inspectionsSummary.filter((i) => i.latestResult === "fail").length;
  const pendingCount = inspectionsSummary.filter((i) => i.latestResult === "pending").length;
  const isQcAllPassed = activeWos.length > 0 && passedCount === activeWos.length;
  const canIssue = ineligibilityReasons.length === 0 && !alreadyReleased;
  return {
    orderId: orderId7,
    canonicalNumber: order.canonicalNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    commercialStatus: order.commercialStatus,
    alreadyReleased,
    releasedAt: existingRelease?.releasedAt ?? null,
    releasedByStaffUserId: existingRelease?.releasedByStaffUserId ?? null,
    canIssue,
    ineligibilityReasons,
    financials: {
      acceptedTotalMinor: acceptedStr,
      totalPaidMinor: paidStr,
      remainingMinor: remainingStr,
      fullyPaid
    },
    production: {
      totalWorkOrders: wos.length,
      activeWorkOrders: activeWos.length,
      completedWorkOrders: completedWos.length,
      isComplete: isProductionComplete,
      workOrders: wos.map((w) => ({
        id: w.id,
        woNumber: w.woNumber,
        status: w.status,
        isComplete: w.status === "completed"
      }))
    },
    qc: {
      totalWorkOrders: activeWos.length,
      passedWorkOrders: passedCount,
      failedWorkOrders: failedCount,
      pendingWorkOrders: pendingCount,
      isAllPassed: isQcAllPassed,
      inspections: inspectionsSummary
    }
  };
}
async function issueCommercialRelease(dbInstance, staffActor, input) {
  if (!staffActor.roles.includes("sales_coordinator")) {
    throw new CommercialReleaseError("FORBIDDEN", "\u0625\u0635\u062F\u0627\u0631 \u0625\u0630\u0646 \u0627\u0644\u0635\u0631\u0641 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u0645\u062E\u0635\u0635 \u0644\u0645\u0646\u0633\u0642 \u0627\u0644\u0645\u0628\u064A\u0639\u0627\u062A \u062D\u0635\u0631\u0627\u064B");
  }
  assertCanonicalUuid(input.idempotencyKey);
  try {
    return await dbInstance.transaction(async (tx) => {
      const [order] = await tx.select({
        id: doorOrders.id,
        canonicalNumber: doorOrders.canonicalNumber,
        commercialStatus: doorOrders.commercialStatus,
        acceptedTotalMinor: doorOrders.acceptedTotalMinor
      }).from(doorOrders).where(eq37(doorOrders.id, input.orderId)).for("update").limit(1);
      if (!order) {
        throw new CommercialReleaseError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
      }
      const [existingForOrder] = await tx.select().from(commercialReleases).where(eq37(commercialReleases.doorOrderId, input.orderId)).for("update").limit(1);
      const [existingForKey] = await tx.select().from(commercialReleases).where(eq37(commercialReleases.idempotencyKey, input.idempotencyKey)).for("update").limit(1);
      if (existingForOrder) {
        if (existingForOrder.idempotencyKey === input.idempotencyKey) {
          return {
            id: existingForOrder.id,
            doorOrderId: existingForOrder.doorOrderId,
            releasedByStaffUserId: existingForOrder.releasedByStaffUserId,
            releasedAt: existingForOrder.releasedAt,
            idempotencyKey: existingForOrder.idempotencyKey,
            acceptedTotalMinor: minorToString(existingForOrder.acceptedTotalMinor),
            paidTotalMinor: minorToString(existingForOrder.paidTotalMinor),
            notes: existingForOrder.notes,
            isRetry: true
          };
        }
        throw new CommercialReleaseError("CONFLICT", "\u062A\u0645 \u0625\u0635\u062F\u0627\u0631 \u0625\u0630\u0646 \u0635\u0631\u0641 \u062A\u062C\u0627\u0631\u064A \u0644\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0645\u0633\u0628\u0642\u0627\u064B \u0628\u0645\u0641\u062A\u0627\u062D \u0645\u062E\u062A\u0644\u0641");
      }
      if (existingForKey) {
        throw new CommercialReleaseError("CONFLICT", "\u0645\u0641\u062A\u0627\u062D \u0639\u062F\u0645 \u0627\u0644\u062A\u0643\u0631\u0627\u0631 \u0645\u0633\u062A\u062E\u062F\u0645 \u0645\u0633\u0628\u0642\u0627\u064B \u0644\u0637\u0644\u0628 \u062A\u062C\u0627\u0631\u064A \u0622\u062E\u0631");
      }
      if (!order.canonicalNumber || order.commercialStatus !== "approved") {
        throw new CommercialReleaseError(
          "CONFLICT",
          "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0635\u062F\u0627\u0631 \u0625\u0630\u0646 \u0627\u0644\u0635\u0631\u0641 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u0625\u0644\u0627 \u0644\u0637\u0644\u0628 \u0645\u0639\u062A\u0645\u062F \u062A\u062C\u0627\u0631\u064A\u0627\u064B \u0628\u0631\u0642\u0645 \u0645\u0648\u062D\u062F"
        );
      }
      if (order.acceptedTotalMinor == null) {
        throw new CommercialReleaseError("CONFLICT", "\u0644\u0645 \u064A\u062A\u0645 \u062A\u062D\u062F\u064A\u062F \u0625\u062C\u0645\u0627\u0644\u064A \u062A\u0639\u0627\u0642\u062F\u064A \u0645\u0642\u0628\u0648\u0644 \u0644\u0644\u0637\u0644\u0628");
      }
      const accepted = parseExactMinor(order.acceptedTotalMinor);
      if (accepted == null || accepted <= 0n) {
        throw new CommercialReleaseError("CONFLICT", "\u0627\u0644\u0625\u062C\u0645\u0627\u0644\u064A \u0627\u0644\u062A\u0639\u0627\u0642\u062F\u064A \u0627\u0644\u0645\u0642\u0628\u0648\u0644 \u0644\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D \u0623\u0648 \u064A\u0633\u0627\u0648\u064A \u0635\u0641\u0631\u0627\u064B");
      }
      const wos = await tx.select({
        id: workOrders.id,
        woNumber: workOrders.woNumber,
        status: workOrders.status
      }).from(workOrders).where(eq37(workOrders.orderId, input.orderId)).for("update");
      const activeWos = wos.filter((w) => w.status !== "cancelled");
      if (activeWos.length === 0) {
        throw new CommercialReleaseError(
          "CONFLICT",
          "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0635\u062F\u0627\u0631 \u0625\u0630\u0646 \u0627\u0644\u0635\u0631\u0641: \u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u0648\u0627\u0645\u0631 \u062A\u0634\u063A\u064A\u0644 \u0645\u0624\u0647\u0644\u0629 (\u063A\u064A\u0631 \u0645\u0644\u063A\u0627\u0629) \u0644\u0644\u0637\u0644\u0628"
        );
      }
      const uncompleted = activeWos.filter((w) => w.status !== "completed");
      if (uncompleted.length > 0) {
        throw new CommercialReleaseError(
          "CONFLICT",
          `\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u0635\u062F\u0627\u0631 \u0625\u0630\u0646 \u0627\u0644\u0635\u0631\u0641: \u064A\u0648\u062C\u062F \u0623\u0648\u0627\u0645\u0631 \u062A\u0634\u063A\u064A\u0644 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644\u0629 \u0627\u0644\u062A\u0635\u0646\u064A\u0639 (${uncompleted.map((w) => w.woNumber).join(", ")})`
        );
      }
      const qualifyingQcIds = [];
      for (const wo of activeWos) {
        const [latestQc] = await tx.select({
          id: qcInspections.id,
          result: qcInspections.result
        }).from(qcInspections).where(
          and26(
            eq37(qcInspections.qcType, "final"),
            eq37(qcInspections.orderSource, "door_order"),
            eq37(qcInspections.sourceId, wo.id)
          )
        ).orderBy(desc26(qcInspections.id)).limit(1);
        if (!latestQc) {
          throw new CommercialReleaseError(
            "CONFLICT",
            `\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 ${wo.woNumber} \u0644\u0645 \u064A\u062E\u0636\u0639 \u0644\u0644\u0641\u062D\u0635 \u0627\u0644\u0646\u0647\u0627\u0626\u064A \u0644\u0644\u062C\u0648\u062F\u0629`
          );
        }
        if (latestQc.result !== "pass") {
          throw new CommercialReleaseError(
            "CONFLICT",
            `\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 ${wo.woNumber} \u0644\u0645 \u064A\u062C\u062A\u0632 \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0646\u0647\u0627\u0626\u064A \u0644\u0644\u062C\u0648\u062F\u0629 \u0628\u0646\u062C\u0627\u062D (\u0627\u0644\u0646\u062A\u064A\u062C\u0629: ${latestQc.result})`
          );
        }
        qualifyingQcIds.push(latestQc.id);
      }
      const totalPaid = await sumConfirmedPayments(tx, input.orderId);
      if (totalPaid == null) {
        throw new CommercialReleaseError("CONFLICT", "\u062A\u0639\u0630\u0631 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0645\u062C\u0645\u0648\u0639 \u0627\u0644\u062F\u0641\u0639\u0627\u062A \u0627\u0644\u0645\u0624\u0643\u062F\u0629 \u0644\u0644\u0637\u0644\u0628");
      }
      if (totalPaid < accepted) {
        const remaining = accepted - totalPaid;
        throw new CommercialReleaseError(
          "CONFLICT",
          `\u0644\u0645 \u064A\u0643\u062A\u0645\u0644 \u0633\u062F\u0627\u062F \u0643\u0627\u0645\u0644 \u0627\u0644\u0645\u0628\u0644\u063A \u0627\u0644\u0645\u0633\u062A\u062D\u0642 (\u0627\u0644\u0645\u062A\u0628\u0642\u064A: ${remaining.toString()} \u0647\u0644\u0644\u0629)`
        );
      }
      const now = Date.now();
      const [insertResult] = await tx.insert(commercialReleases).values({
        doorOrderId: input.orderId,
        releasedByStaffUserId: staffActor.userId,
        releasedAt: now,
        idempotencyKey: input.idempotencyKey,
        notes: input.notes?.trim() || null,
        acceptedTotalMinor: accepted,
        paidTotalMinor: totalPaid,
        createdAt: now
      });
      const releaseId = Number(insertResult.insertId) || 0;
      await tx.insert(auditEvents).values({
        eventType: "order.commercial_release.issued",
        entityType: "door_order",
        entityId: input.orderId,
        canonicalNumber: order.canonicalNumber,
        actorStaffUserId: staffActor.userId,
        occurredAt: now,
        beforeJson: null,
        afterJson: {
          commercialReleaseId: releaseId,
          idempotencyKey: input.idempotencyKey,
          acceptedTotalMinor: accepted.toString(),
          paidTotalMinor: totalPaid.toString(),
          qcInspectionIds: qualifyingQcIds,
          workOrderIds: activeWos.map((w) => w.id)
        }
      });
      return {
        id: releaseId,
        doorOrderId: input.orderId,
        releasedByStaffUserId: staffActor.userId,
        releasedAt: now,
        idempotencyKey: input.idempotencyKey,
        acceptedTotalMinor: minorToString(accepted),
        paidTotalMinor: minorToString(totalPaid),
        notes: input.notes?.trim() || null,
        isRetry: false
      };
    });
  } catch (error) {
    if (error instanceof CommercialReleaseError) throw error;
    const dbConflict = conflictFromCommercialDatabaseError(error);
    if (dbConflict) throw dbConflict;
    throw error;
  }
}
async function readCommercialReleaseQueue(reader, input) {
  const searchQuery = input?.search?.trim() || "";
  const filter = input?.filter ?? "all";
  const orders = await reader.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    customerName: doorOrders.customerName,
    customerPhone: doorOrders.customerPhone,
    productName: doorOrders.productName,
    totalDoors: doorOrders.totalDoors,
    commercialStatus: doorOrders.commercialStatus,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor,
    createdAt: doorOrders.createdAt
  }).from(doorOrders).where(
    and26(
      isNotNull(doorOrders.canonicalNumber),
      ne4(doorOrders.commercialStatus, "cancelled"),
      ne4(doorOrders.commercialStatus, "rejected")
    )
  ).orderBy(desc26(doorOrders.createdAt));
  const results = [];
  for (const o of orders) {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchCanonical = o.canonicalNumber?.toLowerCase().includes(q);
      const matchCustomer = o.customerName?.toLowerCase().includes(q);
      const matchPhone = o.customerPhone?.toLowerCase().includes(q);
      if (!matchCanonical && !matchCustomer && !matchPhone) continue;
    }
    const elig = await readCommercialReleaseEligibility(reader, o.id);
    if (filter === "eligible" && (!elig.canIssue || elig.alreadyReleased)) continue;
    if (filter === "released" && !elig.alreadyReleased) continue;
    if (filter === "ineligible" && (elig.canIssue || elig.alreadyReleased)) continue;
    results.push({
      id: o.id,
      canonicalNumber: o.canonicalNumber,
      customerName: o.customerName,
      customerPhone: o.customerPhone,
      productName: o.productName,
      totalDoors: o.totalDoors ?? 1,
      commercialStatus: o.commercialStatus,
      acceptedTotalMinor: elig.financials.acceptedTotalMinor,
      totalPaidMinor: elig.financials.totalPaidMinor,
      remainingMinor: elig.financials.remainingMinor,
      fullyPaid: elig.financials.fullyPaid,
      alreadyReleased: elig.alreadyReleased,
      releasedAt: elig.releasedAt,
      releasedByStaffUserId: elig.releasedByStaffUserId,
      canIssue: elig.canIssue,
      ineligibilityReasons: elig.ineligibilityReasons,
      production: elig.production,
      qc: elig.qc,
      createdAt: Number(o.createdAt)
    });
  }
  return results;
}

// server/commercial-release.router.ts
import { eq as eq38 } from "drizzle-orm";
var orderId4 = z33.number().int().positive();
var idempotencyKey2 = z33.string().trim().min(36).max(64);
function rethrow5(error) {
  if (error instanceof CommercialReleaseError) {
    throw new TRPCError24({ code: error.code, message: error.message });
  }
  throw error;
}
var commercialReleaseRouter = router({
  queue: requireAnyStaffRole(["admin", "sales_coordinator"]).input(
    z33.object({
      search: z33.string().optional(),
      filter: z33.enum(["all", "eligible", "released", "ineligible"]).optional()
    }).optional()
  ).query(async ({ input }) => {
    try {
      const orders = await readCommercialReleaseQueue(db, input);
      return { orders };
    } catch (error) {
      rethrow5(error);
    }
  }),
  issue: requireStaffRole("sales_coordinator").input(
    z33.object({
      orderId: orderId4,
      idempotencyKey: idempotencyKey2,
      notes: z33.string().max(1e3).optional()
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      return await issueCommercialRelease(db, ctx.staff, input);
    } catch (error) {
      rethrow5(error);
    }
  }),
  eligibility: requireAnyStaffRole(["admin", "sales_coordinator"]).input(z33.object({ orderId: orderId4 }).strict()).query(async ({ input }) => {
    try {
      return await readCommercialReleaseEligibility(db, input.orderId);
    } catch (error) {
      rethrow5(error);
    }
  }),
  getByOrderId: requireAnyStaffRole(["admin", "sales_coordinator"]).input(z33.object({ orderId: orderId4 }).strict()).query(async ({ input }) => {
    const [release] = await db.select().from(commercialReleases).where(eq38(commercialReleases.doorOrderId, input.orderId)).limit(1);
    if (!release) return null;
    return {
      id: release.id,
      doorOrderId: release.doorOrderId,
      releasedByStaffUserId: release.releasedByStaffUserId,
      releasedAt: release.releasedAt,
      idempotencyKey: release.idempotencyKey,
      notes: release.notes,
      acceptedTotalMinor: release.acceptedTotalMinor.toString(),
      paidTotalMinor: release.paidTotalMinor.toString(),
      createdAt: release.createdAt
    };
  })
});

// server/order-doors.router.ts
import { TRPCError as TRPCError25 } from "@trpc/server";
import { z as z34 } from "zod/v4";
var orderId5 = z34.number().int().positive();
function rethrow6(error) {
  if (error instanceof OrderDoorDomainError) {
    throw new TRPCError25({ code: error.code, message: error.message });
  }
  throw error;
}
var doorSpecSchema = z34.object({
  model: z34.string().optional(),
  width: z34.number().positive(),
  height: z34.number().positive(),
  direction: z34.enum(["right", "left", "universal", "none"]).optional(),
  doorColor: z34.string().optional().nullable(),
  frameColor: z34.string().optional().nullable(),
  frameType: z34.string().optional().nullable(),
  edgeType: z34.string().optional().nullable(),
  lockType: z34.string().optional().nullable(),
  hingeType: z34.string().optional().nullable(),
  location: z34.string().optional().nullable(),
  quantity: z34.number().int().positive().optional(),
  specialReqs: z34.string().optional().nullable()
});
var orderDoorsRouter = router({
  listByOrderId: staffProcedure.input(z34.object({ orderId: orderId5 }).strict()).query(async ({ input }) => {
    try {
      const doors = await listOrderDoors(db, input.orderId);
      return { doors };
    } catch (error) {
      rethrow6(error);
    }
  }),
  inspectHistorical: requireAnyStaffRole(["admin", "sales_coordinator", "production_manager"]).input(z34.object({ orderId: orderId5 }).strict()).query(async ({ input }) => {
    try {
      return await inspectHistoricalOrderDoors(db, input.orderId);
    } catch (error) {
      rethrow6(error);
    }
  }),
  register: requireAnyStaffRole(["admin", "sales_coordinator", "production_manager"]).input(
    z34.object({
      orderId: orderId5,
      doors: z34.array(doorSpecSchema).min(1)
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      return await db.transaction(async (tx) => {
        return await ensureOrderDoors(tx, input.orderId, input.doors, {
          actorStaffUserId: ctx.staff.userId
        });
      });
    } catch (error) {
      rethrow6(error);
    }
  })
});

// server/delivery.router.ts
import { TRPCError as TRPCError26 } from "@trpc/server";
import { z as z35 } from "zod/v4";

// server/delivery.ts
import { and as and27, desc as desc27, eq as eq39, inArray as inArray6 } from "drizzle-orm";
var DeliveryDomainError = class extends Error {
  constructor(code, message) {
    super(message);
    this.name = "DeliveryDomainError";
    this.code = code;
  }
};
function databaseErrorParts5(error) {
  const found = [];
  const queue = [error];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    const record = current;
    found.push({
      errno: typeof record.errno === "number" ? record.errno : null,
      code: typeof record.code === "string" ? record.code : "",
      message: typeof record.message === "string" ? record.message : ""
    });
    if ("cause" in record) queue.push(record.cause);
  }
  return found;
}
function conflictFromDeliveryDatabaseError(error) {
  for (const part of databaseErrorParts5(error)) {
    if (part.errno === 1062 || part.code === "ER_DUP_ENTRY" || part.message.includes("Duplicate entry")) {
      if (part.message.includes("delivery_doors_order_door_id_uq") || part.message.includes("order_door_id")) {
        return new DeliveryDomainError(
          "CONFLICT",
          "\u0623\u062D\u062F \u0627\u0644\u0623\u0628\u0648\u0627\u0628 \u0627\u0644\u0645\u062D\u062F\u062F\u0629 \u062A\u0645 \u062A\u0633\u0644\u064A\u0645\u0647 \u0645\u0633\u0628\u0642\u0627\u064B \u0641\u064A \u0639\u0645\u0644\u064A\u0629 \u062A\u0633\u0644\u064A\u0645 \u0623\u062E\u0631\u0649"
        );
      }
      if (part.message.includes("deliveries_idempotency_uq") || part.message.includes("idempotency_key")) {
        return new DeliveryDomainError(
          "CONFLICT",
          "\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0639\u0645\u0644\u064A\u0629 \u062A\u0633\u0644\u064A\u0645 \u0628\u0646\u0641\u0633 \u0645\u0641\u062A\u0627\u062D \u0645\u0646\u0639 \u0627\u0644\u062A\u0643\u0631\u0627\u0631"
        );
      }
      return new DeliveryDomainError(
        "CONFLICT",
        "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0642\u064A\u062F \u0641\u0631\u064A\u062F \u0623\u062B\u0646\u0627\u0621 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u062A\u0633\u0644\u064A\u0645"
      );
    }
    if (part.errno === 1205 || part.errno === 1213 || part.code === "ER_LOCK_WAIT_TIMEOUT" || part.code === "ER_LOCK_DEADLOCK") {
      return new DeliveryDomainError(
        "CONFLICT",
        "\u062A\u0639\u0627\u0631\u0636 \u0641\u064A \u0642\u0641\u0644 \u0627\u0644\u0633\u062C\u0644\u0627\u062A \u0641\u064A \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A\u061B \u064A\u0631\u062C\u0649 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629"
      );
    }
  }
  return null;
}
async function readOrderDeliveryStatus(reader, orderId7) {
  const [order] = await reader.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    customerName: doorOrders.customerName,
    customerPhone: doorOrders.customerPhone,
    commercialStatus: doorOrders.commercialStatus,
    status: doorOrders.status,
    totalDoors: doorOrders.totalDoors,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor
  }).from(doorOrders).where(eq39(doorOrders.id, orderId7)).limit(1);
  if (!order) {
    throw new DeliveryDomainError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  }
  const ineligibilityReasons = [];
  if (order.status === "cancelled" || order.commercialStatus === "cancelled") {
    ineligibilityReasons.push("\u0627\u0644\u0637\u0644\u0628 \u0645\u0644\u063A\u0649 \u0648\u0644\u0627 \u064A\u0645\u0643\u0646 \u0625\u062C\u0631\u0627\u0621 \u062A\u0633\u0644\u064A\u0645 \u0644\u0647");
  }
  if (order.commercialStatus === "rejected") {
    ineligibilityReasons.push("\u0627\u0644\u0637\u0644\u0628 \u0645\u0631\u0641\u0648\u0636 \u062A\u062C\u0627\u0631\u064A\u0627\u064B");
  }
  if (order.commercialStatus !== "approved") {
    ineligibilityReasons.push(
      `\u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0641\u064A \u062D\u0627\u0644\u0629 \u0627\u0639\u062A\u0645\u0627\u062F \u062A\u062C\u0627\u0631\u064A \u0646\u0647\u0627\u0626\u064A (\u0627\u0644\u062D\u0627\u0644\u0629: ${order.commercialStatus ?? "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F\u0629"})`
    );
  }
  const [release] = await reader.select({
    id: commercialReleases.id,
    releasedAt: commercialReleases.releasedAt,
    releasedByStaffUserId: commercialReleases.releasedByStaffUserId
  }).from(commercialReleases).where(eq39(commercialReleases.doorOrderId, orderId7)).limit(1);
  if (!release) {
    ineligibilityReasons.push("\u0644\u0645 \u064A\u0635\u062F\u0631 \u0625\u0630\u0646 \u0635\u0631\u0641 \u062A\u062C\u0627\u0631\u064A \u0645\u0639\u062A\u0645\u062F \u0644\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628");
  }
  const accepted = parseExactMinor(order.acceptedTotalMinor);
  const totalPaid = await sumConfirmedPayments(reader, orderId7) ?? 0n;
  const acceptedStr = accepted != null ? minorToString(accepted) : null;
  const paidStr = minorToString(totalPaid);
  const fullyPaid = accepted != null && totalPaid >= accepted;
  const remaining = accepted != null && totalPaid < accepted ? accepted - totalPaid : 0n;
  const remainingStr = minorToString(remaining);
  if (accepted == null || accepted <= 0n) {
    ineligibilityReasons.push("\u0644\u0645 \u064A\u062A\u0645 \u062A\u062D\u062F\u064A\u062F \u0625\u062C\u0645\u0627\u0644\u064A \u062A\u0639\u0627\u0642\u062F\u064A \u0645\u0642\u0628\u0648\u0644 \u0644\u0644\u0637\u0644\u0628");
  } else if (!fullyPaid) {
    ineligibilityReasons.push(
      `\u0644\u0645 \u064A\u0643\u062A\u0645\u0644 \u0633\u062F\u0627\u062F \u0643\u0627\u0645\u0644 \u0627\u0644\u0645\u0628\u0644\u063A \u0627\u0644\u0645\u0633\u062A\u062D\u0642 \u0644\u0644\u0637\u0644\u0628 (\u0627\u0644\u0645\u062A\u0628\u0642\u064A: ${remainingStr} \u0647\u0644\u0644\u0629)`
    );
  }
  const wos = await reader.select({
    id: workOrders.id,
    woNumber: workOrders.woNumber,
    status: workOrders.status
  }).from(workOrders).where(eq39(workOrders.orderId, orderId7));
  const activeWos = wos.filter((w) => w.status !== "cancelled");
  const qcInspections2 = [];
  for (const wo of activeWos) {
    const [latestQc] = await reader.select({
      id: qcInspections.id,
      result: qcInspections.result
    }).from(qcInspections).where(
      and27(
        eq39(qcInspections.qcType, "final"),
        eq39(qcInspections.orderSource, "door_order"),
        eq39(qcInspections.sourceId, wo.id)
      )
    ).orderBy(desc27(qcInspections.id)).limit(1);
    const res = latestQc?.result ?? "pending";
    qcInspections2.push({
      workOrderId: wo.id,
      woNumber: wo.woNumber,
      latestResult: res
    });
    if (res !== "pass") {
      ineligibilityReasons.push(
        `\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 ${wo.woNumber} \u0644\u0645 \u064A\u062C\u062A\u0632 \u0627\u0644\u0641\u062D\u0635 \u0627\u0644\u0646\u0647\u0627\u0626\u064A \u0644\u0644\u062C\u0648\u062F\u0629 (\u0627\u0644\u0646\u062A\u064A\u062C\u0629: ${res})`
      );
    }
  }
  const isAllQcPassed = activeWos.length > 0 && qcInspections2.every((i) => i.latestResult === "pass");
  if (activeWos.length === 0) {
    ineligibilityReasons.push("\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u0648\u0627\u0645\u0631 \u062A\u0634\u063A\u064A\u0644 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628");
  }
  const allOrderDoors = await reader.select().from(orderDoors).where(eq39(orderDoors.orderId, orderId7));
  if (allOrderDoors.length === 0) {
    ineligibilityReasons.push("\u0644\u0645 \u064A\u062A\u0645 \u062A\u0633\u062C\u064A\u0644 \u0647\u0648\u064A\u0627\u062A \u0627\u0644\u0623\u0628\u0648\u0627\u0628 \u0627\u0644\u0641\u0631\u062F\u064A\u0629 \u0644\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0628\u0639\u062F");
  }
  const deliveryRows = await reader.select().from(deliveries).where(eq39(deliveries.doorOrderId, orderId7)).orderBy(desc27(deliveries.deliveredAt)) || [];
  const deliveryDoorRows = await reader.select().from(deliveryDoors).where(eq39(deliveryDoors.doorOrderId, orderId7)) || [];
  const deliveriesList = Array.isArray(deliveryRows) ? deliveryRows : [];
  const deliveryDoorList = Array.isArray(deliveryDoorRows) ? deliveryDoorRows : [];
  const deliveredDoorIdSet = new Set(
    deliveryDoorList.map((d) => d.orderDoorId)
  );
  const remainingDoors = allOrderDoors.filter((d) => !deliveredDoorIdSet.has(d.id)).sort((a, b) => a.doorNumber - b.doorNumber);
  const deliveriesWithDoors = deliveriesList.map((del) => ({
    id: del.id,
    deliveryNumber: del.deliveryNumber,
    deliveryType: del.deliveryType,
    status: del.status,
    deliveredDoorsCount: del.deliveredDoorsCount,
    recipientName: del.recipientName,
    recipientPhone: del.recipientPhone,
    recipientType: del.recipientType,
    proofOfDeliveryType: del.proofOfDeliveryType,
    proofOfDeliveryRef: del.proofOfDeliveryRef,
    deliveredByStaffUserId: del.deliveredByStaffUserId,
    deliveredAt: del.deliveredAt,
    notes: del.notes,
    doors: deliveryDoorList.filter((dd) => dd.deliveryId === del.id).map((dd) => ({
      orderDoorId: dd.orderDoorId,
      doorNumber: dd.doorNumber,
      doorCode: dd.doorCode
    }))
  }));
  const totalDoorsCount = allOrderDoors.length;
  const deliveredDoorsCount = deliveredDoorIdSet.size;
  const remainingDoorsCount = remainingDoors.length;
  let deliveryState = "not_ready";
  if (ineligibilityReasons.length > 0 && deliveredDoorsCount === 0) {
    deliveryState = "not_ready";
  } else if (deliveredDoorsCount === 0 && totalDoorsCount > 0) {
    deliveryState = "ready_for_delivery";
  } else if (deliveredDoorsCount > 0 && remainingDoorsCount > 0) {
    deliveryState = "partially_delivered";
  } else if (totalDoorsCount > 0 && remainingDoorsCount === 0) {
    deliveryState = "completed";
  }
  const canDeliver = ineligibilityReasons.length === 0 && remainingDoorsCount > 0;
  return {
    orderId: orderId7,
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
    commercialRelease: release ? {
      id: release.id,
      releasedAt: release.releasedAt,
      releasedByStaffUserId: release.releasedByStaffUserId
    } : null,
    financials: {
      acceptedTotalMinor: acceptedStr,
      totalPaidMinor: paidStr,
      remainingMinor: remainingStr,
      fullyPaid
    },
    qc: {
      isAllPassed: isAllQcPassed,
      inspections: qcInspections2
    },
    deliveries: deliveriesWithDoors,
    remainingDoors: remainingDoors.map((d) => ({
      id: d.id,
      doorNumber: d.doorNumber,
      doorCode: d.doorCode,
      model: d.model,
      width: d.width,
      height: d.height,
      direction: d.direction,
      doorColor: d.doorColor,
      frameColor: d.frameColor,
      location: d.location
    }))
  };
}
async function readDeliveryQueue(reader, input) {
  const searchQuery = input?.search?.trim() || "";
  const filter = input?.filter ?? "all";
  const releases = await reader.select({
    id: commercialReleases.id,
    doorOrderId: commercialReleases.doorOrderId,
    releasedAt: commercialReleases.releasedAt,
    releasedByStaffUserId: commercialReleases.releasedByStaffUserId
  }).from(commercialReleases).orderBy(desc27(commercialReleases.releasedAt));
  const releaseList = Array.isArray(releases) ? releases : [];
  const results = [];
  for (const rel of releaseList) {
    const [order] = await reader.select({
      id: doorOrders.id,
      canonicalNumber: doorOrders.canonicalNumber,
      customerName: doorOrders.customerName,
      customerPhone: doorOrders.customerPhone,
      productName: doorOrders.productName,
      totalDoors: doorOrders.totalDoors,
      status: doorOrders.status,
      commercialStatus: doorOrders.commercialStatus
    }).from(doorOrders).where(eq39(doorOrders.id, rel.doorOrderId)).limit(1);
    if (!order) continue;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchCanonical = order.canonicalNumber?.toLowerCase().includes(q);
      const matchCustomer = order.customerName?.toLowerCase().includes(q);
      const matchPhone = order.customerPhone?.toLowerCase().includes(q);
      if (!matchCanonical && !matchCustomer && !matchPhone) continue;
    }
    const status = await readOrderDeliveryStatus(reader, order.id);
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
      latestDeliveryAt: status.deliveries[0]?.deliveredAt ?? null
    });
  }
  return results;
}
async function recordDelivery(tx, input, actor) {
  const now = Date.now();
  const orderId7 = input.orderId;
  if (!input.doorIds || !Array.isArray(input.doorIds) || input.doorIds.length === 0) {
    throw new DeliveryDomainError("BAD_REQUEST", "\u064A\u062C\u0628 \u062A\u062D\u062F\u064A\u062F \u0628\u0627\u0628 \u0648\u0627\u062D\u062F \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0644\u0644\u062A\u0633\u0644\u064A\u0645");
  }
  const [order] = await tx.select({
    id: doorOrders.id,
    canonicalNumber: doorOrders.canonicalNumber,
    commercialStatus: doorOrders.commercialStatus,
    status: doorOrders.status,
    totalDoors: doorOrders.totalDoors,
    acceptedTotalMinor: doorOrders.acceptedTotalMinor
  }).from(doorOrders).where(eq39(doorOrders.id, orderId7)).for("update").limit(1);
  if (!order) {
    throw new DeliveryDomainError("NOT_FOUND", "\u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u062A\u062C\u0627\u0631\u064A \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F");
  }
  if (order.status === "cancelled" || order.commercialStatus === "cancelled") {
    throw new DeliveryDomainError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u062A\u0633\u0644\u064A\u0645 \u0644\u0637\u0644\u0628 \u0645\u0644\u063A\u0649");
  }
  if (order.commercialStatus === "rejected") {
    throw new DeliveryDomainError("CONFLICT", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u062C\u064A\u0644 \u062A\u0633\u0644\u064A\u0645 \u0644\u0637\u0644\u0628 \u0645\u0631\u0641\u0648\u0636");
  }
  if (order.commercialStatus !== "approved") {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      `\u0627\u0644\u0637\u0644\u0628 \u0644\u064A\u0633 \u0641\u064A \u062D\u0627\u0644\u0629 \u0627\u0639\u062A\u0645\u0627\u062F \u062A\u062C\u0627\u0631\u064A \u0646\u0647\u0627\u0626\u064A (\u0627\u0644\u062D\u0627\u0644\u0629: ${order.commercialStatus ?? "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F\u0629"})`
    );
  }
  const [existingDelivery] = await tx.select().from(deliveries).where(eq39(deliveries.idempotencyKey, input.idempotencyKey)).for("update").limit(1);
  if (existingDelivery) {
    const doors = await tx.select({
      id: deliveryDoors.orderDoorId,
      doorNumber: deliveryDoors.doorNumber,
      doorCode: deliveryDoors.doorCode
    }).from(deliveryDoors).where(eq39(deliveryDoors.deliveryId, existingDelivery.id));
    const allDoors = await tx.select({ id: orderDoors.id }).from(orderDoors).where(eq39(orderDoors.orderId, orderId7));
    const allDelivered = await tx.select({ id: deliveryDoors.id }).from(deliveryDoors).where(eq39(deliveryDoors.doorOrderId, orderId7));
    const remainingCount = Math.max(0, allDoors.length - allDelivered.length);
    return {
      delivery: {
        id: existingDelivery.id,
        deliveryNumber: existingDelivery.deliveryNumber,
        deliveryType: existingDelivery.deliveryType,
        status: existingDelivery.status,
        deliveredDoorsCount: existingDelivery.deliveredDoorsCount,
        recipientName: existingDelivery.recipientName,
        recipientPhone: existingDelivery.recipientPhone,
        deliveredAt: existingDelivery.deliveredAt
      },
      deliveredDoors: doors,
      isExisting: true,
      isCompleted: existingDelivery.deliveryType === "final",
      remainingDoorsCount: remainingCount
    };
  }
  const [release] = await tx.select().from(commercialReleases).where(eq39(commercialReleases.doorOrderId, orderId7)).for("update").limit(1);
  if (!release) {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0644\u062A\u0633\u0644\u064A\u0645 \u062F\u0648\u0646 \u0648\u062C\u0648\u062F \u0625\u0630\u0646 \u0635\u0631\u0641 \u062A\u062C\u0627\u0631\u064A \u0635\u0627\u062F\u0631 \u0648\u0645\u0639\u062A\u0645\u062F \u0644\u0644\u0637\u0644\u0628"
    );
  }
  const accepted = parseExactMinor(order.acceptedTotalMinor);
  if (accepted == null || accepted <= 0n) {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      "\u0644\u0645 \u064A\u062A\u0645 \u062A\u062D\u062F\u064A\u062F \u0625\u062C\u0645\u0627\u0644\u064A \u062A\u0639\u0627\u0642\u062F\u064A \u0645\u0642\u0628\u0648\u0644 \u0644\u0644\u0637\u0644\u0628"
    );
  }
  const totalPaid = await sumConfirmedPayments(tx, orderId7) ?? 0n;
  if (totalPaid < accepted) {
    const remaining = accepted - totalPaid;
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      `\u0644\u0645 \u064A\u0643\u062A\u0645\u0644 \u0633\u062F\u0627\u062F \u0627\u0644\u0645\u0628\u0644\u063A \u0627\u0644\u0645\u0633\u062A\u062D\u0642 \u0644\u0644\u0637\u0644\u0628 (\u0627\u0644\u0645\u062A\u0628\u0642\u064A: ${minorToString(remaining)} \u0647\u0644\u0644\u0629)`
    );
  }
  const wos = await tx.select({
    id: workOrders.id,
    woNumber: workOrders.woNumber,
    status: workOrders.status
  }).from(workOrders).where(eq39(workOrders.orderId, orderId7));
  const activeWos = wos.filter((w) => w.status !== "cancelled");
  if (activeWos.length === 0) {
    throw new DeliveryDomainError(
      "PRECONDITION_FAILED",
      "\u0644\u0627 \u062A\u0648\u062C\u062F \u0623\u0648\u0627\u0645\u0631 \u062A\u0634\u063A\u064A\u0644 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628"
    );
  }
  for (const wo of activeWos) {
    const [latestQc] = await tx.select({
      id: qcInspections.id,
      result: qcInspections.result
    }).from(qcInspections).where(
      and27(
        eq39(qcInspections.qcType, "final"),
        eq39(qcInspections.orderSource, "door_order"),
        eq39(qcInspections.sourceId, wo.id)
      )
    ).orderBy(desc27(qcInspections.id)).limit(1);
    if (!latestQc || latestQc.result !== "pass") {
      throw new DeliveryDomainError(
        "PRECONDITION_FAILED",
        `\u0623\u0645\u0631 \u0627\u0644\u062A\u0634\u063A\u064A\u0644 ${wo.woNumber} \u0644\u0645 \u064A\u062C\u062A\u0632 \u0641\u062D\u0635 \u0627\u0644\u062C\u0648\u062F\u0629 \u0627\u0644\u0646\u0647\u0627\u0626\u064A`
      );
    }
  }
  const sortedDoorIds = [...new Set(input.doorIds)].sort((a, b) => a - b);
  const foundDoors = await tx.select().from(orderDoors).where(
    and27(
      eq39(orderDoors.orderId, orderId7),
      inArray6(orderDoors.id, sortedDoorIds)
    )
  ).for("update");
  if (foundDoors.length !== sortedDoorIds.length) {
    throw new DeliveryDomainError(
      "BAD_REQUEST",
      "\u0623\u062D\u062F \u0627\u0644\u0623\u0628\u0648\u0627\u0628 \u0627\u0644\u0645\u062D\u062F\u062F\u0629 \u0644\u0627 \u064A\u0646\u062A\u0645\u064A \u0644\u0647\u0630\u0627 \u0627\u0644\u0637\u0644\u0628 \u0623\u0648 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F"
    );
  }
  const alreadyDeliveredDoors = await tx.select({
    orderDoorId: deliveryDoors.orderDoorId,
    doorCode: deliveryDoors.doorCode
  }).from(deliveryDoors).where(inArray6(deliveryDoors.orderDoorId, sortedDoorIds)).for("update");
  if (alreadyDeliveredDoors.length > 0) {
    const deliveredCodes = alreadyDeliveredDoors.map((d) => d.doorCode).join(", ");
    throw new DeliveryDomainError(
      "CONFLICT",
      `\u062A\u0645 \u062A\u0633\u0644\u064A\u0645 \u0627\u0644\u0623\u0628\u0648\u0627\u0628 \u0627\u0644\u062A\u0627\u0644\u064A\u0629 \u0645\u0633\u0628\u0642\u0627\u064B \u0648\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0633\u0644\u064A\u0645\u0647\u0627 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649: ${deliveredCodes}`
    );
  }
  const allOrderDoors = await tx.select({ id: orderDoors.id }).from(orderDoors).where(eq39(orderDoors.orderId, orderId7));
  const priorDeliveries = await tx.select({ id: deliveries.id }).from(deliveries).where(eq39(deliveries.doorOrderId, orderId7));
  const priorDeliveredDoors = await tx.select({ id: deliveryDoors.id }).from(deliveryDoors).where(eq39(deliveryDoors.doorOrderId, orderId7));
  const totalOrderDoorsCount = allOrderDoors.length;
  const newCumulativeDelivered = priorDeliveredDoors.length + foundDoors.length;
  const isFinalBatch = newCumulativeDelivered >= totalOrderDoorsCount;
  const deliveryType = isFinalBatch ? "final" : "partial";
  const deliveryIndex = priorDeliveries.length + 1;
  const canonical = order.canonicalNumber || `SND-${orderId7}`;
  const deliveryNumber = `${canonical}-DEL-${String(deliveryIndex).padStart(2, "0")}`;
  const deliveredAt = input.deliveredAt || now;
  const [insertResult] = await tx.insert(deliveries).values({
    doorOrderId: orderId7,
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
    updatedAt: now
  });
  let deliveryId = Number(insertResult?.insertId);
  if (!Number.isFinite(deliveryId) || deliveryId <= 0) {
    const [fetched] = await tx.select({ id: deliveries.id }).from(deliveries).where(eq39(deliveries.idempotencyKey, input.idempotencyKey)).limit(1);
    deliveryId = fetched?.id ?? 1;
  }
  for (const door of foundDoors) {
    await tx.insert(deliveryDoors).values({
      deliveryId,
      doorOrderId: orderId7,
      orderDoorId: door.id,
      doorNumber: door.doorNumber,
      doorCode: door.doorCode,
      deliveredAt,
      createdAt: now
    });
  }
  if (isFinalBatch) {
    await tx.update(doorOrders).set({
      status: "delivered"
    }).where(eq39(doorOrders.id, orderId7));
  }
  await tx.insert(auditEvents).values({
    eventType: "order.delivery.recorded",
    entityType: "door_order",
    entityId: orderId7,
    canonicalNumber: order.canonicalNumber,
    actorStaffUserId: actor.userId,
    occurredAt: now,
    beforeJson: null,
    afterJson: {
      deliveryId,
      deliveryNumber,
      deliveryType,
      deliveredDoorsCount: foundDoors.length,
      doorCodes: foundDoors.map((d) => d.doorCode),
      recipientName: input.recipientName,
      isCompleted: isFinalBatch,
      remainingDoorsCount: Math.max(0, totalOrderDoorsCount - newCumulativeDelivered)
    }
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
      deliveredAt
    },
    deliveredDoors: foundDoors.map((d) => ({
      id: d.id,
      doorNumber: d.doorNumber,
      doorCode: d.doorCode
    })),
    isExisting: false,
    isCompleted: isFinalBatch,
    remainingDoorsCount: Math.max(0, totalOrderDoorsCount - newCumulativeDelivered)
  };
}

// server/delivery.router.ts
var orderId6 = z35.number().int().positive();
function rethrow7(error) {
  if (error instanceof DeliveryDomainError) {
    throw new TRPCError26({ code: error.code, message: error.message });
  }
  const mapped = conflictFromDeliveryDatabaseError(error);
  if (mapped) {
    throw new TRPCError26({ code: mapped.code, message: mapped.message });
  }
  throw error;
}
var deliveryRouter = router({
  queue: requireAnyStaffRole(["admin", "production_manager"]).input(
    z35.object({
      search: z35.string().optional(),
      filter: z35.enum(["all", "ready", "partial", "completed", "not_ready"]).optional()
    }).optional()
  ).query(async ({ input }) => {
    try {
      const orders = await readDeliveryQueue(db, input);
      return { orders };
    } catch (error) {
      rethrow7(error);
    }
  }),
  getStatus: requireAnyStaffRole(["admin", "production_manager"]).input(z35.object({ orderId: orderId6 }).strict()).query(async ({ input }) => {
    try {
      return await readOrderDeliveryStatus(db, input.orderId);
    } catch (error) {
      rethrow7(error);
    }
  }),
  record: requireStaffRole("production_manager").input(
    z35.object({
      orderId: orderId6,
      doorIds: z35.array(z35.number().int().positive()).min(1, "\u064A\u062C\u0628 \u062A\u062D\u062F\u064A\u062F \u0628\u0627\u0628 \u0648\u0627\u062D\u062F \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644"),
      recipientName: z35.string().min(1, "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062A\u0644\u0645 \u0645\u0637\u0644\u0648\u0628"),
      recipientPhone: z35.string().min(1, "\u0631\u0642\u0645 \u0647\u0627\u062A\u0641 \u0627\u0644\u0645\u0633\u062A\u0644\u0645 \u0645\u0637\u0644\u0648\u0628"),
      recipientType: z35.enum(["customer", "representative", "driver", "contractor"]).optional().default("customer"),
      proofOfDeliveryType: z35.enum(["signature", "signed_receipt", "photo", "otp"]).optional().default("signature"),
      proofOfDeliveryRef: z35.string().optional().nullable(),
      deliveredAt: z35.number().int().positive().optional(),
      notes: z35.string().optional().nullable(),
      idempotencyKey: z35.string().min(16).max(64)
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      return await db.transaction(async (tx) => {
        return await recordDelivery(
          tx,
          {
            orderId: input.orderId,
            doorIds: input.doorIds,
            recipientName: input.recipientName,
            recipientPhone: input.recipientPhone,
            recipientType: input.recipientType,
            proofOfDeliveryType: input.proofOfDeliveryType,
            proofOfDeliveryRef: input.proofOfDeliveryRef,
            deliveredAt: input.deliveredAt,
            notes: input.notes,
            idempotencyKey: input.idempotencyKey
          },
          { userId: ctx.staff.userId }
        );
      });
    } catch (error) {
      rethrow7(error);
    }
  })
});

// server/rework.router.ts
import { z as z36 } from "zod/v4";
import { TRPCError as TRPCError27 } from "@trpc/server";
import { eq as eq40, and as and28, desc as desc28 } from "drizzle-orm";
var responsibleTeamZod = z36.enum([
  "laminating",
  "cutting",
  "auto_line",
  "frame_architrave",
  "packing"
]);
var reworkStatusZod = z36.enum([
  "assigned",
  "in_progress",
  "completed",
  "verified",
  "cancelled"
]);
var teamSelectorZod = z36.enum([
  "all",
  "laminating",
  "cutting",
  "auto_line",
  "frame_architrave",
  "packing"
]);
async function enrichTickets(rawTickets) {
  if (!Array.isArray(rawTickets) || rawTickets.length === 0) return [];
  const woIds = Array.from(new Set(rawTickets.map((t2) => t2.workOrderId).filter((id) => typeof id === "number")));
  const doorIds = Array.from(
    new Set(rawTickets.map((t2) => t2.orderDoorId).filter((id) => typeof id === "number"))
  );
  const woMap = /* @__PURE__ */ new Map();
  for (const id of woIds) {
    let wo;
    if (typeof db.select === "function") {
      const rows = await db.select().from(schema_exports.workOrders).where(eq40(schema_exports.workOrders.id, id)).limit(1);
      wo = rows[0];
    } else if (db.query?.workOrders) {
      const rows = await db.query.workOrders.findMany({ where: eq40(schema_exports.workOrders.id, id), limit: 1 });
      wo = rows[0];
    }
    if (wo) woMap.set(id, wo);
  }
  const doorMap = /* @__PURE__ */ new Map();
  for (const id of doorIds) {
    let door;
    if (typeof db.select === "function") {
      const rows = await db.select().from(schema_exports.orderDoors).where(eq40(schema_exports.orderDoors.id, id)).limit(1);
      door = rows[0];
    } else if (db.query?.orderDoors) {
      const rows = await db.query.orderDoors.findMany({ where: eq40(schema_exports.orderDoors.id, id), limit: 1 });
      door = rows[0];
    }
    if (door) doorMap.set(id, door);
  }
  return rawTickets.map((t2) => {
    const wo = woMap.get(t2.workOrderId);
    const door = t2.orderDoorId ? doorMap.get(t2.orderDoorId) : null;
    return {
      ...t2,
      woNumber: wo?.woNumber ?? `WO-${t2.workOrderId}`,
      distributorName: wo?.distributorName ?? "",
      doorNumber: door?.doorNumber ?? null,
      doorCode: door?.doorCode ?? null,
      doorModel: door?.model ?? null,
      doorDimensions: door ? `${door.width} \xD7 ${door.height} \u0645\u0645` : null
    };
  });
}
function handleDomainError(err) {
  if (err instanceof ReworkDomainError) {
    throw new TRPCError27({
      code: err.code,
      message: err.message
    });
  }
  if (err instanceof TRPCError27) {
    throw err;
  }
  const message = err instanceof Error ? err.message : "\u062E\u0637\u0623 \u063A\u064A\u0631 \u0645\u062A\u0648\u0642\u0639 \u0641\u064A \u0646\u0638\u0627\u0645 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u0644";
  throw new TRPCError27({
    code: "INTERNAL_SERVER_ERROR",
    message
  });
}
var reworkRouter = router({
  // ── إنشاء تذكرة إعادة عمل مستقلة (مدير الإنتاج أو الإدارة) ────────────
  createTicket: requireAnyStaffRole(["admin", "production_manager"]).input(
    z36.object({
      orderId: z36.number().int().positive(),
      workOrderId: z36.number().int().positive(),
      qcInspectionId: z36.number().int().positive(),
      orderDoorId: z36.number().int().positive().optional(),
      responsibleTeam: responsibleTeamZod,
      defectType: z36.string().min(1, "\u0646\u0648\u0639 \u0627\u0644\u0639\u064A\u0628 \u0645\u0637\u0644\u0648\u0628"),
      defectDescription: z36.string().min(1, "\u0648\u0635\u0641 \u0627\u0644\u0639\u064A\u0628 \u0645\u0637\u0644\u0648\u0628")
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      const runTx = typeof db.transaction === "function" ? db.transaction.bind(db) : async (cb) => cb(db);
      return await runTx(async (tx) => {
        return await createReworkTicket(tx, {
          ...input,
          assignedByStaffUserId: ctx.staff.userId
        });
      });
    } catch (err) {
      handleDomainError(err);
    }
  }),
  // ── بدء الإصلاح بواسطة الفريق المخول ───────────────────────────────
  startRepair: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing"
  ]).input(
    z36.object({
      ticketId: z36.number().int().positive()
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      const runTx = typeof db.transaction === "function" ? db.transaction.bind(db) : async (cb) => cb(db);
      return await runTx(async (tx) => {
        return await startTicketRepair(tx, {
          ticketId: input.ticketId,
          staffUser: { id: ctx.staff.userId, roles: ctx.staff.roles }
        });
      });
    } catch (err) {
      handleDomainError(err);
    }
  }),
  // ── تسجيل اكتمال الإصلاح وملاحظاته ─────────────────────────────────
  completeRepair: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing"
  ]).input(
    z36.object({
      ticketId: z36.number().int().positive(),
      resolutionNotes: z36.string().min(1, "\u0645\u0644\u0627\u062D\u0638\u0627\u062A \u0627\u0644\u0625\u0635\u0644\u0627\u062D \u0645\u0637\u0644\u0648\u0628\u0629")
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      const runTx = typeof db.transaction === "function" ? db.transaction.bind(db) : async (cb) => cb(db);
      return await runTx(async (tx) => {
        return await completeTicketRepair(tx, {
          ticketId: input.ticketId,
          resolutionNotes: input.resolutionNotes,
          staffUser: { id: ctx.staff.userId, roles: ctx.staff.roles }
        });
      });
    } catch (err) {
      handleDomainError(err);
    }
  }),
  // ── إلغاء التذكرة بسبب واضح (مدير الإنتاج فقط وفق وثائق المصنع) ────
  cancelTicket: requireAnyStaffRole(["production_manager"]).input(
    z36.object({
      ticketId: z36.number().int().positive(),
      reason: z36.string().trim().min(5, "\u0633\u0628\u0628 \u0625\u0644\u063A\u0627\u0621 \u062A\u0630\u0643\u0631\u0629 \u0625\u0639\u0627\u062F\u0629 \u0627\u0644\u0639\u0645\u0644 \u0645\u0637\u0644\u0648\u0628 \u0648\u064A\u062C\u0628 \u0623\u0644\u0627 \u064A\u0642\u0644 \u0639\u0646 5 \u0623\u062D\u0631\u0641 \u0644\u062A\u0648\u0636\u064A\u062D \u0627\u0644\u0645\u0628\u0631\u0631 \u0627\u0644\u0641\u0646\u064A")
    }).strict()
  ).mutation(async ({ input, ctx }) => {
    try {
      const runTx = typeof db.transaction === "function" ? db.transaction.bind(db) : async (cb) => cb(db);
      return await runTx(async (tx) => {
        return await cancelTicketRepair(tx, {
          ticketId: input.ticketId,
          reason: input.reason,
          staffUser: { id: ctx.staff.userId, roles: ctx.staff.roles }
        });
      });
    } catch (err) {
      handleDomainError(err);
    }
  }),
  // ── عرض التذاكر حسب أمر التشغيل ───────────────────────────────────
  listByWorkOrder: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing"
  ]).input(
    z36.object({
      workOrderId: z36.number().int().positive()
    }).strict()
  ).query(async ({ input }) => {
    let rawTickets = [];
    if (typeof db.select === "function") {
      rawTickets = await db.select().from(schema_exports.reworkTickets).where(eq40(schema_exports.reworkTickets.workOrderId, input.workOrderId)).orderBy(desc28(schema_exports.reworkTickets.id));
    } else {
      rawTickets = await db.query.reworkTickets.findMany({
        where: eq40(schema_exports.reworkTickets.workOrderId, input.workOrderId),
        orderBy: [desc28(schema_exports.reworkTickets.id)]
      });
    }
    return await enrichTickets(rawTickets);
  }),
  // ── عرض التذاكر حسب الفريق ─────────────────────────────────────────
  listByTeam: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing"
  ]).input(
    z36.object({
      team: teamSelectorZod.default("all"),
      status: reworkStatusZod.optional()
    }).strict()
  ).query(async ({ input, ctx }) => {
    if (input.team === "all") {
      if (!ctx.staff.roles.includes("admin") && !ctx.staff.roles.includes("production_manager")) {
        throw new TRPCError27({
          code: "FORBIDDEN",
          message: "\u0627\u0633\u062A\u0639\u0631\u0627\u0636 \u062A\u0630\u0627\u0643\u0631 \u0643\u0627\u0641\u0629 \u0627\u0644\u0641\u0631\u0642 \u0645\u062A\u0627\u062D \u0641\u0642\u0637 \u0644\u0645\u062F\u064A\u0631 \u0627\u0644\u0625\u0646\u062A\u0627\u062C \u0623\u0648 \u0627\u0644\u0625\u062F\u0627\u0631\u0629"
        });
      }
    } else if (!mayPerformReworkAction(ctx.staff.roles, input.team)) {
      throw new TRPCError27({
        code: "FORBIDDEN",
        message: `\u0644\u064A\u0633\u062A \u0644\u062F\u064A\u0643 \u0635\u0644\u0627\u062D\u064A\u0629 \u0627\u0633\u062A\u0639\u0631\u0627\u0636 \u062A\u0630\u0627\u0643\u0631 \u0641\u0631\u064A\u0642 ${input.team}`
      });
    }
    let rawTickets = [];
    if (typeof db.select === "function") {
      const conditions = [];
      if (input.team !== "all") {
        conditions.push(eq40(schema_exports.reworkTickets.responsibleTeam, input.team));
      }
      if (input.status) {
        conditions.push(eq40(schema_exports.reworkTickets.status, input.status));
      }
      rawTickets = await db.select().from(schema_exports.reworkTickets).where(conditions.length > 0 ? and28(...conditions) : void 0).orderBy(desc28(schema_exports.reworkTickets.id));
    } else {
      if (input.team === "all") {
        rawTickets = await db.query.reworkTickets.findMany({
          where: input.status ? eq40(schema_exports.reworkTickets.status, input.status) : void 0,
          orderBy: [desc28(schema_exports.reworkTickets.id)]
        });
      } else {
        rawTickets = await db.query.reworkTickets.findMany({
          where: input.status ? and28(
            eq40(schema_exports.reworkTickets.responsibleTeam, input.team),
            eq40(schema_exports.reworkTickets.status, input.status)
          ) : eq40(schema_exports.reworkTickets.responsibleTeam, input.team),
          orderBy: [desc28(schema_exports.reworkTickets.id)]
        });
      }
    }
    return await enrichTickets(rawTickets);
  }),
  // ── عرض التذاكر المنتظرة لإعادة الفحص (completed) ─────────────────
  listPendingReinspection: requireAnyStaffRole(["admin", "production_manager"]).query(
    async () => {
      let rawTickets = [];
      if (typeof db.select === "function") {
        rawTickets = await db.select().from(schema_exports.reworkTickets).where(eq40(schema_exports.reworkTickets.status, "completed")).orderBy(desc28(schema_exports.reworkTickets.id));
      } else {
        rawTickets = await db.query.reworkTickets.findMany({
          where: eq40(schema_exports.reworkTickets.status, "completed"),
          orderBy: [desc28(schema_exports.reworkTickets.id)]
        });
      }
      return await enrichTickets(rawTickets);
    }
  ),
  // ── ملخص تذاكر أمر التشغيل ────────────────────────────────────────
  getSummary: requireAnyStaffRole([
    "admin",
    "production_manager",
    "laminating",
    "cutting",
    "auto_line",
    "frame_architrave",
    "packing"
  ]).input(
    z36.object({
      workOrderId: z36.number().int().positive()
    }).strict()
  ).query(async ({ input }) => {
    return await getWorkOrderReworkSummary(db, input.workOrderId);
  })
});

// server/canonical-order-number.ts
import { eq as eq41, sql as sql9 } from "drizzle-orm";

// server/factory-time.ts
var FACTORY_TIME_ZONE = "Asia/Riyadh";
function factoryCalendarYear(now, timeZone = FACTORY_TIME_ZONE) {
  if (Number.isNaN(now.getTime())) {
    throw new Error("factory clock time is invalid");
  }
  const yearText = new Intl.DateTimeFormat("en-US-u-ca-gregory", {
    timeZone,
    year: "numeric"
  }).format(now);
  const year = Number(yearText);
  if (!Number.isInteger(year) || year < 1e3 || year > 9999) {
    throw new Error(`factory calendar year is invalid: ${yearText}`);
  }
  return year;
}

// server/canonical-order-number.ts
var CANONICAL_ORDER_SEQUENCE_MAX = 999999;
var CanonicalSequenceExhaustedError = class extends Error {
  constructor(year) {
    super(
      `canonical order sequence for ${year} exceeds ${CANONICAL_ORDER_SEQUENCE_MAX}`
    );
    this.name = "CanonicalSequenceExhaustedError";
    this.year = year;
  }
};
function nextCanonicalSequence(year, lastValue) {
  if (!Number.isInteger(year) || year < 1e3 || year > 9999) {
    throw new Error("factory year must be a four-digit integer");
  }
  if (!Number.isInteger(lastValue) || lastValue < 0) {
    throw new Error("order number counter last_value is invalid");
  }
  const next = lastValue + 1;
  if (next > CANONICAL_ORDER_SEQUENCE_MAX) {
    throw new CanonicalSequenceExhaustedError(year);
  }
  return next;
}
function formatCanonicalOrderNumber(year, sequence) {
  if (!Number.isInteger(year) || year < 1e3 || year > 9999) {
    throw new Error("factory year must be a four-digit integer");
  }
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error("canonical sequence must be a positive integer");
  }
  if (sequence > CANONICAL_ORDER_SEQUENCE_MAX) {
    throw new CanonicalSequenceExhaustedError(year);
  }
  return `SD-${year}-${String(sequence).padStart(6, "0")}`;
}
async function allocateCanonicalOrderNumber(tx, now = /* @__PURE__ */ new Date()) {
  const year = factoryCalendarYear(now, FACTORY_TIME_ZONE);
  const updatedAt = now.getTime();
  await tx.insert(orderNumberCounters).values({
    year,
    lastValue: 0,
    updatedAt
  }).onDuplicateKeyUpdate({
    set: { year: sql9`${orderNumberCounters.year}` }
  });
  const [counter] = await tx.select({ lastValue: orderNumberCounters.lastValue }).from(orderNumberCounters).where(eq41(orderNumberCounters.year, year)).for("update").limit(1);
  if (!counter || !Number.isInteger(counter.lastValue)) {
    throw new Error(`order number counter for ${year} was not initialized`);
  }
  const next = nextCanonicalSequence(year, counter.lastValue);
  await tx.update(orderNumberCounters).set({ lastValue: next, updatedAt }).where(eq41(orderNumberCounters.year, year));
  return formatCanonicalOrderNumber(year, next);
}

// server/factory-order-create.ts
var FACTORY_ORDER_CREATED_EVENT = "order.created";
function insertIdOf7(result) {
  const header = Array.isArray(result) ? result[0] : result;
  const insertId = Number(header?.insertId);
  return Number.isInteger(insertId) && insertId > 0 ? insertId : 0;
}
async function insertCanonicalFactoryOrder(tx, input, actorStaffUserId, now = Date.now()) {
  if (!Number.isInteger(actorStaffUserId) || actorStaffUserId <= 0) {
    throw new Error("factory order actor is missing");
  }
  const canonicalNumber = await allocateCanonicalOrderNumber(tx, new Date(now));
  const inserted = await tx.insert(doorOrders).values({
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    customerEmail: input.customerEmail,
    productId: input.productId,
    productName: input.productName,
    totalDoors: input.totalDoors,
    selections: input.selections,
    subSelections: input.subSelections,
    dimensions: input.dimensions,
    basePrice: input.basePrice,
    totalPrice: input.totalPrice,
    notes: input.notes,
    status: "new",
    canonicalNumber,
    commercialStatus: "draft",
    materialState: "not_started",
    createdAt: now,
    updatedAt: now
  });
  const orderId7 = insertIdOf7(inserted);
  if (orderId7 <= 0) throw new Error("door order id was not created");
  await tx.insert(auditEvents).values({
    eventType: FACTORY_ORDER_CREATED_EVENT,
    entityType: "door_order",
    entityId: orderId7,
    canonicalNumber,
    actorStaffUserId,
    occurredAt: now,
    beforeJson: null,
    afterJson: {
      commercialStatus: "draft",
      materialState: "not_started"
    }
  });
  return { id: orderId7, canonicalNumber };
}

// server/routers.ts
async function notifyOwner(title, content) {
  const apiUrl = process.env.BUILT_IN_FORGE_API_URL;
  const apiKey = process.env.BUILT_IN_FORGE_API_KEY;
  const ownerOpenId = process.env.OWNER_OPEN_ID;
  if (!apiUrl || !apiKey || !ownerOpenId) return;
  try {
    await fetch(`${apiUrl}/v1/notification/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({ open_id: ownerOpenId, title, content })
    });
  } catch {
  }
}
var LEGACY_MANAGED_ORDER = "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u0639\u062F\u064A\u0644 \u0637\u0644\u0628 \u0639\u0644\u0649 \u062F\u0648\u0631\u0629 \u0627\u0644\u0627\u0639\u062A\u0645\u0627\u062F \u0627\u0644\u062A\u062C\u0627\u0631\u064A\u0629";
async function lockLegacyOnlyOrder(tx, orderId7) {
  const [order] = await tx.select({
    id: schema_exports.doorOrders.id,
    commercialStatus: schema_exports.doorOrders.commercialStatus,
    notes: schema_exports.doorOrders.notes
  }).from(schema_exports.doorOrders).where(eq42(schema_exports.doorOrders.id, orderId7)).for("update").limit(1);
  if (!order) {
    throw new TRPCError28({ code: "NOT_FOUND", message: "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
  }
  if (order.commercialStatus != null) {
    throw new TRPCError28({ code: "CONFLICT", message: LEGACY_MANAGED_ORDER });
  }
  return order;
}
function getStatusForStage(stage) {
  switch (stage) {
    case "po_review":
    case "catalog_match":
    case "job_order_file":
    case "sample_approval":
    case "production_planning":
      return "confirmed";
    case "material_procurement":
    case "incoming_qc":
    case "work_order":
    case "final_qc":
    case "po_matching":
      return "manufacturing";
    case "packing":
    case "delivery_docs":
      return "shipped";
    case "delivery":
    case "accounting_close":
    case "post_order_review":
      return "delivered";
    default:
      return "confirmed";
  }
}
var commercialCommandInput = z37.object({
  orderId: z37.number().int().positive()
});
function commercialCommandProcedure(roles, command) {
  return requireAnyStaffRole(roles).input(commercialCommandInput).mutation(async ({ input, ctx }) => {
    const mapError = (error) => {
      if (error instanceof CommercialOrderError) {
        throw new TRPCError28({ code: error.code, message: error.message });
      }
      const conflict2 = commercialConflictFromDatabaseError(error);
      if (conflict2) {
        throw new TRPCError28({ code: conflict2.code, message: conflict2.message });
      }
      throw error;
    };
    if (command === "approve") {
      try {
        return await runRepeatableTransaction(
          (tx) => applyCommercialCommand(tx, command, input.orderId, ctx.staff.userId),
          isDeadlockError
        );
      } catch (error) {
        mapError(error);
      }
    }
    try {
      try {
        return await db.transaction(
          (tx) => applyCommercialCommand(tx, command, input.orderId, ctx.staff.userId)
        );
      } catch (error) {
        if (!isDeadlockError(error)) throw error;
      }
      return await db.transaction(
        (tx) => applyCommercialCommand(tx, command, input.orderId, ctx.staff.userId)
      );
    } catch (error) {
      mapError(error);
    }
  });
}
var ordersRouter = router({
  // Canonical factory orders are created by an individual sales staff session.
  // The public door wizard does not call this procedure.
  create: requireAnyStaffRole(["sales_person", "sales_coordinator"]).input(
    z37.object({
      customerName: z37.string().min(1),
      customerPhone: z37.string().min(1),
      customerEmail: z37.string().email().optional().or(z37.literal("")),
      productId: z37.string(),
      productName: z37.string(),
      totalDoors: z37.number().int().positive().default(1),
      selections: z37.record(z37.string(), z37.string()),
      subSelections: z37.record(z37.string(), z37.unknown()),
      dimensions: z37.record(z37.string(), z37.unknown()).optional(),
      basePrice: z37.number().default(0),
      totalPrice: z37.number().default(0),
      notes: z37.string().optional()
    }).superRefine((value, ctx) => {
      for (const issue of factoryConfigIssues({
        selections: value.selections,
        subSelections: value.subSelections,
        dimensions: value.dimensions
      })) {
        ctx.addIssue({ code: "custom", message: issue.message, path: [issue.field] });
      }
    })
  ).mutation(async ({ input, ctx }) => {
    const now = Date.now();
    let created;
    try {
      created = await db.transaction(
        (tx) => insertCanonicalFactoryOrder(
          tx,
          {
            customerName: input.customerName,
            customerPhone: input.customerPhone,
            customerEmail: input.customerEmail || null,
            productId: input.productId,
            productName: input.productName,
            totalDoors: input.totalDoors ?? 1,
            selections: input.selections,
            subSelections: input.subSelections,
            dimensions: input.dimensions ?? null,
            basePrice: input.basePrice,
            totalPrice: input.totalPrice,
            notes: input.notes || null
          },
          ctx.staff.userId,
          now
        )
      );
    } catch (error) {
      if (error instanceof CanonicalSequenceExhaustedError) {
        throw new TRPCError28({
          code: "CONFLICT",
          message: `\u0623\u0631\u0642\u0627\u0645 \u0637\u0644\u0628\u0627\u062A \u0627\u0644\u0645\u0635\u0646\u0639 \u0644\u0633\u0646\u0629 ${error.year} \u0627\u0633\u062A\u064F\u0646\u0641\u062F\u062A`
        });
      }
      throw error;
    }
    const orderId7 = created.id;
    const dimText = input.dimensions ? Object.entries(input.dimensions).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v} \u0633\u0645`).join(" | ") : "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F";
    notifyOwner(
      `\u{1F6AA} \u0637\u0644\u0628 \u062C\u062F\u064A\u062F #${orderId7} \u2014 ${input.productName}`,
      `\u0627\u0644\u0639\u0645\u064A\u0644: ${input.customerName}
\u0627\u0644\u062C\u0648\u0627\u0644: ${input.customerPhone}${input.customerEmail ? `
\u0627\u0644\u0628\u0631\u064A\u062F: ${input.customerEmail}` : ""}
\u0627\u0644\u0645\u0646\u062A\u062C: ${input.productName}
\u0627\u0644\u0633\u0639\u0631: ${input.totalPrice.toLocaleString()} \u0631.\u0633
\u0627\u0644\u0645\u0642\u0627\u0633\u0627\u062A: ${dimText}${input.notes ? `
\u0645\u0644\u0627\u062D\u0638\u0627\u062A: ${input.notes}` : ""}`
    );
    if (input.customerEmail) {
      sendOrderConfirmation({
        orderId: orderId7,
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        productName: input.productName,
        selections: input.selections,
        dimensions: input.dimensions,
        totalPrice: input.totalPrice,
        notes: input.notes
      });
    }
    return {
      id: orderId7,
      canonicalNumber: created.canonicalNumber,
      success: true
    };
  }),
  submitForCoordinatorReview: commercialCommandProcedure(
    ["sales_person", "sales_coordinator"],
    "submit_for_coordinator_review"
  ),
  submitForAdminReview: commercialCommandProcedure(
    ["sales_coordinator"],
    "submit_for_admin_review"
  ),
  approve: commercialCommandProcedure(["admin"], "approve"),
  reject: commercialCommandProcedure(["admin"], "reject"),
  cancel: commercialCommandProcedure(["admin"], "cancel"),
  // ── طابور ومراجعة الطلبات التجارية ───────────────────────────
  commercialQueue: requireAnyStaffRole(["admin", "sales_coordinator", "sales_person"]).input(
    z37.object({
      status: z37.enum(["all", "draft", "coordinator_review", "admin_review", "approved", "rejected", "cancelled"]).optional().default("all"),
      search: z37.string().optional()
    }).optional()
  ).query(async ({ input }) => {
    const statusFilter = input?.status ?? "all";
    const searchQuery = input?.search?.trim().toLowerCase() ?? "";
    const rows = await db.select().from(schema_exports.doorOrders).where(isNotNull3(schema_exports.doorOrders.commercialStatus)).orderBy(desc29(schema_exports.doorOrders.createdAt), desc29(schema_exports.doorOrders.id));
    return rows.filter((row) => {
      if (statusFilter !== "all" && row.commercialStatus !== statusFilter) return false;
      if (searchQuery) {
        const matches = row.canonicalNumber && row.canonicalNumber.toLowerCase().includes(searchQuery) || row.customerName && row.customerName.toLowerCase().includes(searchQuery) || row.customerPhone && row.customerPhone.toLowerCase().includes(searchQuery);
        if (!matches) return false;
      }
      return true;
    }).map((row) => ({
      id: row.id,
      canonicalNumber: row.canonicalNumber,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      customerEmail: row.customerEmail,
      productId: row.productId,
      productName: row.productName,
      totalDoors: row.totalDoors,
      basePrice: row.basePrice,
      totalPrice: row.totalPrice,
      commercialStatus: row.commercialStatus,
      materialState: row.materialState,
      acceptedTotalMinor: row.acceptedTotalMinor ? row.acceptedTotalMinor.toString() : null,
      approvedBomRuleSetId: row.approvedBomRuleSetId,
      dimensions: typeof row.dimensions === "string" ? JSON.parse(row.dimensions || "{}") : row.dimensions,
      selections: typeof row.selections === "string" ? JSON.parse(row.selections || "{}") : row.selections,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    }));
  }),
  commercialDetails: requireAnyStaffRole(["admin", "sales_coordinator", "sales_person"]).input(z37.object({ orderId: z37.number().int().positive() }).strict()).query(async ({ input }) => {
    const [order] = await db.select().from(schema_exports.doorOrders).where(eq42(schema_exports.doorOrders.id, input.orderId)).limit(1);
    if (!order) {
      throw new TRPCError28({ code: "NOT_FOUND", message: "\u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F" });
    }
    let bomReadiness;
    try {
      bomReadiness = await db.transaction((tx) => previewOrderBomReadiness(tx, order.id));
    } catch (error) {
      bomReadiness = {
        ready: false,
        bound: false,
        message: error instanceof Error ? error.message : "\u062A\u0639\u0630\u0631 \u062A\u0642\u064A\u064A\u0645 \u062C\u0627\u0647\u0632\u064A\u0629 \u0642\u0648\u0627\u0639\u062F \u0627\u0644\u0645\u0648\u0627\u062F"
      };
    }
    return {
      id: order.id,
      canonicalNumber: order.canonicalNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      customerEmail: order.customerEmail,
      productId: order.productId,
      productName: order.productName,
      totalDoors: order.totalDoors,
      basePrice: order.basePrice,
      totalPrice: order.totalPrice,
      commercialStatus: order.commercialStatus,
      materialState: order.materialState,
      acceptedTotalMinor: order.acceptedTotalMinor ? order.acceptedTotalMinor.toString() : null,
      approvedBomRuleSetId: order.approvedBomRuleSetId,
      dimensions: typeof order.dimensions === "string" ? JSON.parse(order.dimensions || "{}") : order.dimensions,
      selections: typeof order.selections === "string" ? JSON.parse(order.selections || "{}") : order.selections,
      bomReadiness,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt
    };
  }),
  // Get all orders (admin only)
  list: adminProcedure.input(
    z37.object({
      status: z37.enum([
        "new",
        "reviewing",
        "confirmed",
        "in_production",
        "ready",
        "delivered",
        "cancelled"
      ]).nullable().optional()
    }).optional()
  ).query(async ({ input }) => {
    const orders = await db.query.doorOrders.findMany({
      orderBy: [desc29(schema_exports.doorOrders.createdAt)],
      where: input?.status ? eq42(schema_exports.doorOrders.status, input.status) : ne5(schema_exports.doorOrders.status, "cancelled")
    });
    return orders.map((order) => ({
      ...order,
      sizes: typeof order.dimensions === "string" ? JSON.parse(order.dimensions || "{}") : order.dimensions,
      options: typeof order.selections === "string" ? JSON.parse(order.selections || "{}") : order.selections
    }));
  }),
  // Dashboard statistics (admin only)
  stats: adminProcedure.query(async () => {
    const allOrders = await db.query.doorOrders.findMany({
      orderBy: [desc29(schema_exports.doorOrders.createdAt)]
    });
    const statusCounts = {};
    for (const o of allOrders)
      statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;
    const ARABIC_MONTHS = [
      "\u064A\u0646\u0627\u064A\u0631",
      "\u0641\u0628\u0631\u0627\u064A\u0631",
      "\u0645\u0627\u0631\u0633",
      "\u0623\u0628\u0631\u064A\u0644",
      "\u0645\u0627\u064A\u0648",
      "\u064A\u0648\u0646\u064A\u0648",
      "\u064A\u0648\u0644\u064A\u0648",
      "\u0623\u063A\u0633\u0637\u0633",
      "\u0633\u0628\u062A\u0645\u0628\u0631",
      "\u0623\u0643\u062A\u0648\u0628\u0631",
      "\u0646\u0648\u0641\u0645\u0628\u0631",
      "\u062F\u064A\u0633\u0645\u0628\u0631"
    ];
    const EN_MONTHS = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec"
    ];
    const now = /* @__PURE__ */ new Date();
    const monthlyMap = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      monthlyMap[key] = {
        revenue: 0,
        orders: 0,
        month: ARABIC_MONTHS[d.getMonth()],
        monthEn: EN_MONTHS[d.getMonth()]
      };
    }
    for (const o of allOrders) {
      const d = new Date(o.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (monthlyMap[key]) {
        monthlyMap[key].revenue += o.totalPrice;
        monthlyMap[key].orders += 1;
      }
    }
    const totalRevenue = allOrders.reduce((s, o) => s + o.totalPrice, 0);
    const totalOrders = allOrders.length;
    const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const cm = monthlyMap[currentKey];
    return {
      totalRevenue,
      totalOrders,
      avgOrderValue: totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0,
      thisMonthRevenue: cm?.revenue ?? 0,
      thisMonthOrders: cm?.orders ?? 0,
      statusCounts,
      monthly: Object.values(monthlyMap),
      recentOrders: allOrders.slice(0, 20)
    };
  }),
  // Get single order (admin only)
  getById: adminProcedure.input(z37.object({ id: z37.number() })).query(async ({ input }) => {
    const order = await db.query.doorOrders.findFirst({
      where: eq42(schema_exports.doorOrders.id, input.id)
    });
    if (!order) throw new TRPCError28({ code: "NOT_FOUND" });
    return {
      ...order,
      sizes: typeof order.dimensions === "string" ? JSON.parse(order.dimensions || "{}") : order.dimensions,
      options: typeof order.selections === "string" ? JSON.parse(order.selections || "{}") : order.selections
    };
  }),
  // Update order status (admin only)
  updateStatus: adminProcedure.input(
    z37.object({
      id: z37.number(),
      status: z37.enum([
        "new",
        "reviewing",
        "confirmed",
        "in_production",
        "ready",
        "delivered",
        "cancelled"
      ])
    })
  ).mutation(async ({ input }) => {
    let result;
    try {
      result = await db.transaction(
        (tx) => applyLegacyDoorStatus(tx, input.id, input.status)
      );
    } catch (error) {
      if (error instanceof CommercialOrderError) {
        throw new TRPCError28({ code: error.code, message: error.message });
      }
      throw error;
    }
    if (result.invoiceAllowed) {
      createInvoiceFromOrder(input.id).catch(() => {
      });
    }
    return { success: true };
  }),
  // Delete order (admin only)
  delete: adminProcedure.input(z37.object({ id: z37.number() })).mutation(async ({ input }) => {
    try {
      await db.transaction((tx) => deleteDoorOrderIfEligible(tx, input.id));
    } catch (error) {
      if (error instanceof CommercialOrderError) {
        throw new TRPCError28({ code: error.code, message: error.message });
      }
      throw error;
    }
    return { success: true };
  }),
  // Dashboard KPIs — aggregates from all admin tables
  kpis: adminProcedure.query(async () => {
    const [
      distributorRows,
      complaintRows,
      workOrderRows,
      qcRows,
      packingRows,
      reviewRows,
      doorOrderRows,
      inventoryRows
    ] = await Promise.all([
      db.query.distributors.findMany({ columns: { status: true } }),
      db.query.complaints.findMany({ columns: { status: true } }),
      db.query.workOrders.findMany({ columns: { status: true } }),
      db.query.qcInspections.findMany({ columns: { result: true } }),
      db.query.packingOrders.findMany({ columns: { packingStatus: true } }),
      db.query.postOrderReviews.findMany({
        columns: { status: true, clientRating: true }
      }),
      db.query.doorOrders.findMany({ columns: { status: true } }),
      db.query.inventoryItems.findMany({ columns: { currentQty: true, minQty: true } })
    ]);
    const activeDistributors = distributorRows.filter(
      (d) => d.status === "active"
    ).length;
    const pendingDistributors = distributorRows.filter(
      (d) => d.status === "pending"
    ).length;
    const openComplaints = complaintRows.filter(
      (c) => c.status === "open" || c.status === "under_review"
    ).length;
    const inProductionWorkOrders = workOrderRows.filter(
      (w) => w.status === "in_progress"
    ).length;
    const qcTotal = qcRows.length;
    const qcPass = qcRows.filter((q) => q.result === "pass").length;
    const qcPassRate = qcTotal > 0 ? Math.round(qcPass / qcTotal * 100) : 0;
    const pendingQc = qcRows.filter((q) => q.result === "pending").length;
    const pendingPacking = packingRows.filter(
      (p) => p.packingStatus === "pending"
    ).length;
    const pendingReviews = reviewRows.filter(
      (r) => r.status === "pending_review"
    ).length;
    const avgReviewRating = reviewRows.length > 0 ? Math.round(
      reviewRows.reduce((sum, r) => sum + r.clientRating, 0) / reviewRows.length * 10
    ) / 10 : 0;
    const activeOrdersCount = doorOrderRows.filter(
      (o) => o.status !== "delivered" && o.status !== "cancelled"
    ).length;
    const inventoryTotalItems = inventoryRows.length;
    const inventoryLowStockAlerts = inventoryRows.filter(
      (item) => item.currentQty <= item.minQty
    ).length;
    return {
      activeDistributors,
      pendingDistributors,
      openComplaints,
      inProductionWorkOrders,
      qcPassRate,
      qcTotal,
      pendingQc,
      pendingPacking,
      pendingReviews,
      avgReviewRating,
      activeOrdersCount,
      inventoryTotalItems,
      inventoryLowStockAlerts
    };
  }),
  // Update workflow stage (admin only).
  // Migration debt: this still writes legacy workflow fields only.
  // It does not change commercial_status, material_state, or canonical_number.
  updateWorkflowStage: adminProcedure.input(
    z37.object({
      id: z37.number(),
      workflowStage: z37.string().max(50),
      workflowStagesData: z37.record(
        z37.string(),
        z37.object({
          status: z37.enum([
            "pending",
            "in_progress",
            "done",
            "blocked",
            "skipped"
          ]),
          completedAt: z37.string().optional(),
          notes: z37.string().optional(),
          assignee: z37.string().optional()
        })
      ).optional(),
      priority: z37.enum(["normal", "urgent", "vip"]).optional(),
      expectedDelivery: z37.number().optional(),
      totalDoors: z37.number().int().optional()
    })
  ).mutation(async ({ input }) => {
    await db.transaction(async (tx) => {
      const order = await lockLegacyOnlyOrder(tx, input.id);
      const now = Date.now();
      await tx.update(schema_exports.doorOrders).set({
        workflowStage: input.workflowStage,
        ...input.workflowStagesData !== void 0 && {
          workflowStagesData: input.workflowStagesData
        },
        ...input.priority !== void 0 && { priority: input.priority },
        ...input.expectedDelivery !== void 0 && {
          expectedDelivery: input.expectedDelivery
        },
        ...input.totalDoors !== void 0 && {
          totalDoors: input.totalDoors
        },
        updatedAt: now
      }).where(eq42(schema_exports.doorOrders.id, order.id));
      if (!order.notes?.startsWith("DIST_ORDER_ID:")) return;
      const distOrderId = parseInt(order.notes.split(" - ")[0].replace("DIST_ORDER_ID:", ""), 10);
      if (!Number.isInteger(distOrderId)) return;
      const linkedOrders = await tx.select({ workflowStage: schema_exports.doorOrders.workflowStage }).from(schema_exports.doorOrders).where(like4(schema_exports.doorOrders.notes, `DIST_ORDER_ID:${distOrderId}%`));
      if (linkedOrders.length === 0) return;
      const itemStatuses = linkedOrders.map(
        (row) => getStatusForStage(row.workflowStage || "po_review")
      );
      let parentStatus = "confirmed";
      if (itemStatuses.every((status) => status === "delivered")) parentStatus = "delivered";
      else if (itemStatuses.every((status) => status === "shipped" || status === "delivered")) {
        parentStatus = "shipped";
      } else if (itemStatuses.some((status) => status === "manufacturing" || status === "shipped" || status === "delivered")) {
        parentStatus = "manufacturing";
      }
      await tx.update(schema_exports.distributorOrders).set({ status: parentStatus, updatedAt: now }).where(eq42(schema_exports.distributorOrders.id, distOrderId));
    });
    return { success: true };
  }),
  // Update payment status (admin only).
  // Migration debt: this still writes the legacy payment label only.
  // It does not gate or perform commercial approval.
  updatePaymentStatus: adminProcedure.input(
    z37.object({
      id: z37.number(),
      paymentStatus: z37.enum(["unpaid", "partial", "paid"])
    })
  ).mutation(async ({ input }) => {
    await db.transaction(async (tx) => {
      const order = await lockLegacyOnlyOrder(tx, input.id);
      await tx.update(schema_exports.doorOrders).set({ paymentStatus: input.paymentStatus, updatedAt: Date.now() }).where(eq42(schema_exports.doorOrders.id, order.id));
    });
    return { success: true };
  }),
  // ── Analytics — رسوم بيانية محسّنة ──────────────────────────────────────
  analytics: adminProcedure.query(async () => {
    const allOrders = await db.query.doorOrders.findMany({
      orderBy: [desc29(schema_exports.doorOrders.createdAt)]
    });
    const now = Date.now();
    const MS_PER_DAY = 864e5;
    const cutoff90 = now - 90 * MS_PER_DAY;
    const recent90 = allOrders.filter((o) => o.createdAt >= cutoff90);
    const productMap = {};
    for (const o of recent90) {
      const key = o.productName ?? "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F";
      if (!productMap[key]) productMap[key] = { orders: 0, revenue: 0 };
      productMap[key].orders += 1;
      productMap[key].revenue += o.totalPrice;
    }
    const topProducts = Object.entries(productMap).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.orders - a.orders).slice(0, 8);
    const daily = [];
    for (let i = 29; i >= 0; i--) {
      const dayStart = new Date(now - i * MS_PER_DAY);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = dayStart.getTime() + MS_PER_DAY;
      const dayOrders = allOrders.filter(
        (o) => o.createdAt >= dayStart.getTime() && o.createdAt < dayEnd
      );
      daily.push({
        date: dayStart.toLocaleDateString("ar-SA", {
          month: "short",
          day: "numeric"
        }),
        orders: dayOrders.length,
        revenue: dayOrders.reduce((s, o) => s + o.totalPrice, 0)
      });
    }
    const avgByMonth = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now);
      d.setMonth(d.getMonth() - i, 1);
      d.setHours(0, 0, 0, 0);
      const nextMonth = new Date(d);
      nextMonth.setMonth(nextMonth.getMonth() + 1);
      const bucket = allOrders.filter(
        (o) => o.createdAt >= d.getTime() && o.createdAt < nextMonth.getTime()
      );
      const avg = bucket.length > 0 ? Math.round(
        bucket.reduce((s, o) => s + o.totalPrice, 0) / bucket.length
      ) : 0;
      avgByMonth.push({
        month: d.toLocaleDateString("ar-SA", {
          month: "short",
          year: "numeric"
        }),
        avg,
        orders: bucket.length
      });
    }
    const selFreq = {};
    for (const o of recent90) {
      const sels = o.selections;
      if (!sels) continue;
      for (const val of Object.values(sels)) {
        if (!val || val === "false") continue;
        selFreq[val] = (selFreq[val] ?? 0) + 1;
      }
    }
    const topSelections = Object.entries(selFreq).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 10);
    const FUNNEL_LABELS = {
      new: "\u062C\u062F\u064A\u062F",
      reviewing: "\u0642\u064A\u062F \u0627\u0644\u0645\u0631\u0627\u062C\u0639\u0629",
      confirmed: "\u0645\u0624\u0643\u062F",
      in_production: "\u0642\u064A\u062F \u0627\u0644\u062A\u0635\u0646\u064A\u0639",
      ready: "\u062C\u0627\u0647\u0632",
      delivered: "\u062A\u0645 \u0627\u0644\u062A\u0633\u0644\u064A\u0645",
      cancelled: "\u0645\u0644\u063A\u064A"
    };
    const statusCounts = {};
    for (const o of allOrders) {
      statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;
    }
    const funnel = Object.entries(FUNNEL_LABELS).map(([status, label]) => ({
      status,
      label,
      count: statusCounts[status] ?? 0
    }));
    const totalRevenue = allOrders.reduce((s, o) => s + o.totalPrice, 0);
    const totalOrders = allOrders.length;
    const avgOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;
    const weekAgo = now - 7 * MS_PER_DAY;
    const twoWeeksAgo = now - 14 * MS_PER_DAY;
    const thisWeek = allOrders.filter((o) => o.createdAt >= weekAgo).length;
    const lastWeek = allOrders.filter(
      (o) => o.createdAt >= twoWeeksAgo && o.createdAt < weekAgo
    ).length;
    const weeklyGrowth = lastWeek > 0 ? Math.round((thisWeek - lastWeek) / lastWeek * 100) : 0;
    return {
      topProducts,
      daily,
      avgByMonth,
      topSelections,
      funnel,
      totalRevenue,
      totalOrders,
      avgOrderValue,
      thisWeek,
      weeklyGrowth
    };
  })
});
var appRouter = router({
  bom: bomRouter,
  bomRules: bomRulesRouter,
  advance: advanceRouter,
  reservation: reservationRouter,
  materialRelease: materialReleaseRouter,
  commercialRelease: commercialReleaseRouter,
  orderDoors: orderDoorsRouter,
  delivery: deliveryRouter,
  rework: reworkRouter,
  orders: ordersRouter,
  suppliers: suppliersRouter,
  rfq: rfqRouter,
  comments: commentsRouter,
  productOptions: productOptionsRouter,
  distributorOrders: distributorOrdersRouter,
  payments: paymentsRouter,
  zatca: zatcaRouter,
  adminAuth: adminAuthRouter,
  staffAuth: staffAuthRouter,
  staffManagement: staffManagementRouter,
  users: usersRouter,
  inventory: inventoryRouter,
  distributorsAdmin: distributorsAdminRouter,
  distributors: distributorsRouter,
  complaints: complaintsRouter,
  qc: qcRouter,
  packing: packingRouter,
  workOrders: workOrdersRouter,
  decisionLog: decisionLogRouter,
  postOrderReview: postOrderReviewRouter,
  dailySummary: dailySummaryRouter,
  accounting: accountingRouter,
  purchases: purchasesRouter,
  products: productsRouter,
  production: productionRouter,
  analytics: analyticsRouter,
  customerPortal: customerPortalRouter
});

// server/upload-handler.ts
import fs from "fs";
import path from "path";
var ALLOWED_MIME_TYPES = {
  jpeg: "jpg",
  jpg: "jpg",
  png: "png",
  webp: "webp",
  gif: "gif"
};
var MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
function readAdminToken(req) {
  const cookie = req.cookies?.adminSession;
  const header = req.headers["x-admin-token"];
  const fromHeader = Array.isArray(header) ? header[0] : header;
  if (typeof cookie === "string" && cookie.length > 0) return cookie;
  if (typeof fromHeader === "string" && fromHeader.length > 0) return fromHeader;
  return void 0;
}
async function handleImageUpload(req, res, uploadsDir) {
  const token = readAdminToken(req);
  if (!token) {
    res.status(401).json({ error: "UNAUTHORIZED" });
    return;
  }
  let sessionValid = false;
  try {
    sessionValid = await validateAdminSession(token);
  } catch {
    res.status(401).json({ error: "UNAUTHORIZED" });
    return;
  }
  if (!sessionValid) {
    res.status(401).json({ error: "UNAUTHORIZED" });
    return;
  }
  const { data, filename } = req.body;
  if (!data || !data.startsWith("data:")) {
    res.status(400).json({ error: "Invalid data" });
    return;
  }
  const matches = data.match(/^data:([^;]+);base64,(.+)$/s);
  if (!matches) {
    res.status(400).json({ error: "Invalid base64 data URL" });
    return;
  }
  const mimeType = matches[1].toLowerCase();
  const base64Data = matches[2];
  const subtype = mimeType.split("/")[1];
  const mappedExt = subtype ? ALLOWED_MIME_TYPES[subtype] : void 0;
  if (!mimeType.startsWith("image/") || !mappedExt) {
    res.status(415).json({
      error: "\u0646\u0648\u0639 \u0627\u0644\u0645\u0644\u0641 \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645. \u0627\u0644\u0623\u0646\u0648\u0627\u0639 \u0627\u0644\u0645\u0633\u0645\u0648\u062D \u0628\u0647\u0627: JPEG\u060C PNG\u060C WebP\u060C GIF"
    });
    return;
  }
  const buffer = Buffer.from(base64Data, "base64");
  if (buffer.length > MAX_UPLOAD_BYTES) {
    res.status(413).json({ error: "\u062D\u062C\u0645 \u0627\u0644\u0635\u0648\u0631\u0629 \u064A\u062A\u062C\u0627\u0648\u0632 \u0627\u0644\u062D\u062F \u0627\u0644\u0645\u0633\u0645\u0648\u062D (5 \u0645\u064A\u063A\u0627\u0628\u0627\u064A\u062A)" });
    return;
  }
  const rawName = (filename ?? `upload-${Date.now()}`).replace(
    /[^a-z0-9_-]/gi,
    "_"
  );
  const safeName = rawName.replace(/^_+/, "") || `upload-${Date.now()}`;
  const finalName = `${safeName}.${mappedExt}`;
  fs.writeFileSync(path.join(uploadsDir, finalName), buffer);
  res.json({ url: `/uploads/${finalName}` });
}

// server/index.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path2.dirname(__filename);
async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.use((req, res, next) => {
    try {
      decodeURIComponent(req.path);
      next();
    } catch {
      res.status(400).send("Bad Request: Malformed URI");
    }
  });
  const server = createServer(app);
  const allowedOrigin = process.env.ALLOWED_ORIGIN;
  const isExplicitDev = process.env.NODE_ENV === "development";
  app.use(
    cors({
      origin: allowedOrigin ? allowedOrigin : isExplicitDev ? true : false,
      credentials: true
    })
  );
  const shouldSkipRateLimit = () => process.env.NODE_ENV === "test" && process.env.E2E_TEST === "true";
  const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1e3,
    // 15 minutes
    max: 100,
    // limit each IP to 100 requests per windowMs
    message: {
      error: "Too many requests, please try again later.",
      retryAfter: "15 minutes"
    },
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipRateLimit
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1e3,
    // 15 minutes
    max: 20,
    // limit each IP to 20 requests per windowMs
    message: {
      error: "Too many authentication attempts, please try again later.",
      retryAfter: "15 minutes"
    },
    standardHeaders: true,
    legacyHeaders: false,
    skip: shouldSkipRateLimit
  });
  const uploadLimiter = rateLimit({
    windowMs: 60 * 1e3,
    // 1 minute
    max: 10,
    // limit each IP to 10 uploads per minute
    message: {
      error: "Too many upload requests, please try again later.",
      retryAfter: "1 minute"
    },
    standardHeaders: true,
    legacyHeaders: false
  });
  app.use("/api", generalLimiter);
  app.use("/api/trpc/adminAuth", authLimiter);
  app.use("/api/trpc/staffAuth", authLimiter);
  app.use("/api/trpc/users", authLimiter);
  app.use("/api/trpc/suppliers", authLimiter);
  app.use("/api/trpc/distributors", authLimiter);
  app.use("/api/trpc/distributorsAdmin", authLimiter);
  app.use("/api/upload", uploadLimiter);
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: true, limit: "10mb" }));
  app.use(cookieParser());
  const uploadsDir = path2.resolve(__dirname, "..", "uploads");
  if (!fs2.existsSync(uploadsDir)) fs2.mkdirSync(uploadsDir, { recursive: true });
  app.use("/uploads", express.static(uploadsDir));
  app.post("/api/upload", (req, res) => {
    void handleImageUpload(req, res, uploadsDir);
  });
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext: ({ req, res }) => ({
        // Admin: httpOnly cookie (preferred) or header (backward compat for tooling)
        adminToken: req.cookies?.adminSession ?? req.headers["x-admin-token"],
        // User, supplier, distributor: httpOnly cookies only (Batch 2/3 auth hardening)
        userToken: req.cookies?.userSession,
        supplierToken: req.cookies?.supplierSession,
        distributorToken: req.cookies?.distributorSession,
        staffToken: staffSessionTokenFromRequest(req),
        req,
        res
      }),
      onError({ path: path3, error }) {
        console.error(`[tRPC error] ${path3}:`, error.message, error.cause);
      }
    })
  );
  const staticPath = process.env.NODE_ENV === "production" ? path2.resolve(__dirname, "public") : path2.resolve(__dirname, "..", "dist", "public");
  app.use(express.static(staticPath));
  app.get("*", (_req, res) => {
    res.sendFile(path2.join(staticPath, "index.html"));
  });
  app.use((err, _req, res, next) => {
    if (err instanceof URIError) {
      res.status(400).send("Bad Request");
      return;
    }
    next(err);
  });
  const port = process.env.PORT || (process.env.NODE_ENV === "production" ? 3e3 : 3001);
  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}
startServer().catch(console.error);
