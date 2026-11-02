# Sindean Doors — Production Gap Analysis

Audit date: 30 September 2026  
Scope: audit only. No application code was changed.  
Sources: `docs/customer-requirements.pdf` (6 pages) and the working tree at `C:\Projects\sindian-doors`.

The working tree is not the same as the last commit. Uncommitted edits add a required `work_orders.order_id` foreign key, pass that id from the work-order wizard, and relax a few inventory nullability checks. There is no migration for the new column. Findings below describe this working tree.

This system is the Sindean factory application. This audit does not propose a second product, multi-tenancy, or a generic manufacturing platform.

---

## Executive Summary

The repository is a single React + Express + tRPC application with a MySQL schema. It contains a working admin shell, a distributor portal, a supplier RFQ portal, inventory screens, work orders, a 15-stage order workflow, packing screens, accounting, and a partial ZATCA invoice builder.

That implementation does not operate the factory process written in the customer document.

The customer process is: one order number, sales coordinator or sales person entry, admin approval, one full inventory deduction, an automatic material issue to the stock manager, five named production teams, formal QC only at Packing, a manual QC Passed action, a commercial release after full payment, then full or partial delivery. The code uses a shared admin password, two commercial order tables, browser `localStorage` for the deduction that the work-order wizard performs, and five different departments (`door_line`, `frame_line`, `accessories`, `qc`, `packing`).

`pnpm check`, `pnpm test`, and `pnpm build:local` pass after a frozen lockfile install. Passing tests do not cover approval, inventory, production, QC, delivery, or server authorization. The 215 tests are unit tests. Several copy schemas locally, including an order-status map that the server does not enforce.

| Priority | Count | Meaning |
| --- | ---: | --- |
| P0 | 9 | Blocks a production go-live of the documented factory process |
| P1 | 11 | Required for reliable operation |
| P2 | 8 | Important, can follow the factory path |
| P3 | 4 | Leave in place or defer; do not expand |

---

## Quality command results

The first `pnpm check` did not reach TypeScript. pnpm tried to recreate `node_modules` and aborted because there was no TTY:

`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`

The installed tree was incomplete (`@vitest/utils` missing; `tsc --noEmit` could not resolve the `node` and `vite/client` type libraries). Dependencies were restored with:

`pnpm install --frozen-lockfile`

Lockfile and `package.json` were not edited. 718 packages were installed. After that:

| Command | Result |
| --- | --- |
| `pnpm check` | **PASS.** `tsc --noEmit`, exit 0. No TypeScript errors. |
| `pnpm test` | **PASS.** Vitest 2.1.9. 10 files, **215 tests, 0 failed.** Duration 2.55s. |
| `pnpm build:local` | **PASS.** Vite 7.1.9 built in 10.38s. esbuild wrote `dist/index.js` (463.4kb). Exit 0. |

Build warnings, not failures:

- `%VITE_ANALYTICS_ENDPOINT%` and `%VITE_ANALYTICS_WEBSITE_ID%` are unsubstituted in `index.html`.
- One client chunk is 4,003.53 kB (gzip 904.95 kB).
- The script `pnpm build` does not build. It prints `dist-is-prebuilt-locally-skipping-server-build`.

Test files and counts:

| File | Tests |
| --- | ---: |
| `server/accounting.test.ts` | 43 |
| `server/purchases.test.ts` | 31 |
| `server/orderToInvoice.test.ts` | 23 |
| `server/productOptions.test.ts` | 23 |
| `server/excelEdit.test.ts` | 22 |
| `server/orders.test.ts` | 18 |
| `server/distributors.test.ts` | 18 |
| `server/comments.test.ts` | 17 |
| `server/zatca.test.ts` | 13 |
| `server/bom.test.ts` | 7 |

No integration tests and no end-to-end tests exist. No test opens the database.

---

## Current Architecture

One Node process serves the API and, in production, the static client.

| Responsibility | Where it actually lives |
| --- | --- |
| Client UI | React 19, Vite, wouter routes in `client/src/App.tsx`, Tailwind, tRPC React Query |
| HTTP server | `server/index.ts` — Express, CORS, `express-rate-limit`, cookie parser, `/api/trpc`, `/api/upload`, static `/uploads` |
| API | tRPC v11, superjson. Router composition in `server/routers.ts` |
| Procedures | `server/trpc.ts`: `publicProcedure`, `adminProcedure`, `userProcedure`, `supplierProcedure`, `distributorProcedure` |
| Database | MySQL via Drizzle (`drizzle/schema.ts`, `server/db.ts`). Apply path is `pnpm db:push` (`drizzle-kit push`). `drizzle.config.ts` sets `out: "./drizzle/migrations"`. No migration files are in the repo. |
| Admin auth | One env password (`ADMIN_PASSWORD_HASH` or plaintext `ADMIN_INTERNAL_KEY`). Session row `admin_sessions`, cookie `adminSession`, 8 hours. `server/admin.router.ts`, `server/admin-sessions.ts` |
| Customer auth | `users` + `user_sessions`, cookie `userSession`, 30 days. `server/users.router.ts` |
| Distributor auth | `distributors` + `distributor_sessions`, 7 days. `server/distributors.router.ts` |
| Supplier auth | `suppliers` + `supplier_sessions`, 7 days. `server/suppliers.router.ts` |
| Company portal auth | Mock. Any email containing `@` logs in. `client/src/contexts/CompanyAuthContext.tsx` |
| Validation | Zod on tRPC inputs. Prices and workflow stage strings are accepted from the client. |
| Files | `POST /api/upload` writes base64 images under `uploads/` and serves them at `/uploads`. No session check. |
| Email | `server/email.ts`, optional SMTP. Order confirmation only. Silent skip when SMTP is incomplete. |
| Owner notification | Optional Manus Forge HTTP call in `server/routers.ts` `notifyOwner`. Failures are ignored. |
| WhatsApp | Manual `https://wa.me/...` links in admin UI. No WhatsApp Business API send. |
| LLM | `server/llm.ts` (Forge API). Used by RFQ evaluation and Excel parse. |
| ZATCA | `server/zatca.service.ts`, `server/zatca.router.ts`. QR/TLV, UBL XML, optional HTTP submit when a CSID is stored. XML signature block is empty. |
| Logging | `console.error` on tRPC errors and email failure. No health route. |
| Tests | Vitest, `server/**/*.test.ts` only. |
| Deploy | No Dockerfile, no CI workflow, no backup script. `pnpm start` expects `dist/index.js`. |

### Domain modules and the record they actually use

| Module | Router | Main table |
| --- | --- | --- |
| Retail / factory door order | `orders` in `server/routers.ts` | `door_orders` |
| Distributor commercial order | `productOptions.router.ts`, `distributors.router.ts` | `distributor_orders` |
| Work order | `server/workOrders.router.ts` | `work_orders` |
| Inventory | `server/inventory.router.ts` and `client/src/stores/inventoryStore.ts` | `inventory_items` / `inventory_transactions`, plus a second copy in browser storage |
| Production capacity | `server/production.router.ts` | `production_lines`, reads `work_orders` |
| QC inspections | `server/qc.router.ts` | `qc_inspections` |
| Packing / delivery flags | `server/packing.router.ts` | `packing_orders` |
| Procurement | `server/rfq.router.ts`, `server/suppliers.router.ts`, `server/purchases.router.ts` | `rfqs`, `supplier_quotes`, `purchase_orders`, `purchase_invoices` |
| Payments | `server/payments.router.ts` | `distributor_payments` |
| Accounting | `server/accounting.router.ts` | `accounts`, `journal_entries`, `journal_lines` |
| Tax invoice | `server/zatca.service.ts` | `tax_invoices`, `zatca_settings` |
| Complaints | `server/complaints.router.ts`, `server/customer-portal.router.ts` | `complaints` |
| Decision log | `server/decisionLog.router.ts` | `decision_log` |
| BOM | `server/bom.router.ts` | `bom`, `bom_items`, `bom_history` |

There is no Stock Manager, Sales Coordinator, Sales Person, Production Manager, or production-team login.

---

## Current Domain

Two commercial models run side by side.

1. `door_orders` — a door line with status `new | reviewing | confirmed | in_production | ready | delivered | cancelled`, plus a free-text `workflow_stage` defaulting to `po_review`, priority, payment status, dimensions JSON, and notes.
2. `distributor_orders` — a B2B header (`SND-{year}-D{random}`) with its own status. Admin confirmation inserts one `door_orders` row per line and stores the parent id in `door_orders.notes` as `DIST_ORDER_ID:{id}`.

Work orders reference `door_orders.id` in the working tree. Their departments are Door Line, Frame Line, Accessories, QC, and Packing. Progress is a JSON `dept_tasks` array with a numeric `completedQty`.

The customer document describes a different factory:

- Imported raw materials: empty doors, frames, architraves, locks, rubber, hinges.
- Finished good: door + frame + architrave + lock + hinges + rubber.
- Roles: Admin (who is also the accountant), Stock Manager, Sales Coordinator, Sales Person, Production Manager, five production teams, Customer.
- Teams: Laminating, Cutting, Auto Line, Frame & Architrave, Packing.

The customer PDF also contains two statements about team order. The design principles say the five teams work in complete parallel and any team may start at any time. The team chapters say Laminating is first, Cutting receives the door after laminating, Auto Line receives it after cutting, Frame & Architrave is an independent parallel path, and Packing starts after both paths finish. Page 6 is a flowchart image; text extraction returned no words. That tension is a client clarification, not an implementation fact.

The PDF also uses two different release documents:

- On admin approval, the stock manager receives an automatic material issue (`أمر صرف مواد`) listing the quantities to prepare. Physical handoff to the teams is outside the system.
- After manufacturing is complete and the full amount is paid, the sales coordinator issues a commercial release (`أمر الصرف`). The production manager then delivers, in full or in parts.

---

## Requirements Traceability Matrix

Status is based on server behavior, not on the existence of a screen.

| ID | Customer Requirement | Current Implementation | Evidence | Status | Risk | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| R01 | One traceable chain: Customer → Sales Coordinator / Sales Person → Admin → Inventory → five teams → Production Manager → Delivery | Admin, distributor, supplier, and retail user are separate logins. Sales, stock, and production roles are absent. Orders can be created by any caller. | `server/trpc.ts`; `server/routers.ts` `orders.create`; `client/src/App.tsx` routes | GAP | Factory staff cannot work as specified | P0 |
| R02 | One order number from quotation through final delivery | Distributor number, door id, work-order number, packing `orderNumber`, and tax invoice number are separate. Parent link is a notes prefix. | `server/productOptions.router.ts` order number; `drizzle/schema.ts` `doorOrders`, `workOrders`, `taxInvoices`; `server/routers.ts` notes parse | CONTRADICTION | Orders cannot be followed as one record | P0 |
| R03 | Full inventory deduction once, immediately, only when Admin approves | `orders.updateStatus` writes status only. The wizard deducts browser `localStorage` after work-order create. Server `inventory.consumeForWorkOrder` has no client caller. | `server/routers.ts` 314–343; `CreateWorkOrderWizard.tsx` consume call; `inventoryStore.ts` 223–290; `inventory.router.ts` 170–211 | CONTRADICTION | Stock in the database will not match the factory | P0 |
| R04 | Automatic material issue to the Stock Manager after approval, with quantities | No issue-order table, router, or insert on approval. Workflow stage `material_procurement` is a label. | Schema tables; `server/routers.ts` `updateStatus`; `OrderWorkflowModal.tsx` hardcoded material rows | GAP | Stock manager has no system instruction to pick | P0 |
| R05 | Physical handoff to the five teams is not a system lock | No handoff button exists. The issue document that would precede that handoff also does not exist. | No issue entity in `drizzle/schema.ts` | GAP | The physical step has nothing to hang on | P1 |
| R06 | Production teams never change inventory | Work-order progress does not call inventory. The admin wizard that creates the work order does deduct, in the browser. | `workOrders.router.ts` progress update; `inventoryStore.ts` | PARTIAL MATCH | Deduction is attached to the wrong actor and store | P0 |
| R07 | Five teams: Laminating, Cutting, Auto Line, Frame & Architrave, Packing | Departments are Door Line, Frame Line, Accessories, QC, Packing. Customer team names are absent. | `AdminWorkOrders.tsx` `DEPARTMENTS`; `production.router.ts` `DEFAULT_LINES` | CONTRADICTION | Floor iPads would show the wrong work | P0 |
| R08 | Frame & Architrave is independent of the door path; Packing waits for both paths; design principle also says any team may start at any time | Capacity estimate uses the slowest line (`max` days), which is parallel math. Wizard dates overlap door and frame and place QC after the door block. No server rule stops or allows a team. The 15-stage workflow is a single ordered list. | `production.router.ts` 173–174; `CreateWorkOrderWizard.tsx` date planning; `AdminWorkflow.tsx` `WORKFLOW_PHASES`; `OrderWorkflowModal.tsx` stage advance | CONTRADICTION | The floor sequence is unspecified in code and mixed in the PDF | P0 |
| R09 | Start and Complete act on the whole order, not one door | Department tasks store `completedQty` and the modal increments quantity. Door rows are a separate JSON list. | `WorkOrderModal.tsx` progress; `schema.ts` `deptTasks`, `doors` | GAP | Start/Complete will not match the iPad action the teams expect | P0 |
| R10 | Teams add notes; completed work is visible to other teams and the Production Manager | Notes exist on the work order and on department tasks, for the admin user. There is no per-team completed queue. | `schema.ts` `workOrders.notes`; `WorkOrderModal.tsx` | PARTIAL MATCH | Notes exist; team visibility does not | P1 |
| R11 | Urgent orders show a clear red alert on every team card | `priority` is `normal \| urgent \| vip` on door orders and work orders, shown in admin UI. Kanban “urgent” is also “pending longer than 8 hours”, a different rule. No team card UI. | `schema.ts` priority enums; `KanbanBoard.tsx` | PARTIAL MATCH | Urgent can be stored; teams cannot see it on their own cards | P1 |
| R12 | The only formal QC is at Packing, done by the Production Manager | QC exists as a work-order department, workflow stages `incoming_qc` and `final_qc`, and `qc_inspections.qc_type` of `incoming`, `final`, `po_matching`. Inspector is free text. | `schema.ts` `qcInspections`; `qc.router.ts`; `AdminWorkflow.tsx` stages | CONTRADICTION | Extra QC stages will be treated as mandatory | P0 |
| R13 | Defect returns as Rework to the responsible team with a recorded reason; pass is a manual QC Passed control before the customer sees “ready” | No rework state, team routing, or reinspection. Fail UI reports batch isolation. Packing status is not gated by a QC pass. Customer status is a separate enum. | Repo search for `rework` has no application matches; `packing.router.ts` `updateStage` | GAP | Defective orders can be marked delivered without a QC decision | P0 |
| R14 | Audit log: who, what, when, before, after for create, modify, approve, reject, payment, rework, partial delivery | `decision_log` stores a decision enum, reason, and `decidedBy`. It has no before/after values. Client code does not call `decisionLog.add`. Inventory movements store `balanceBefore` / `balanceAfter` only. | `schema.ts` `decisionLog`, `inventoryTransactions`; `decisionLog.router.ts` | GAP | Disputes about approval, payment, and delivery cannot be reconstructed | P1 |
| R15 | Admin reviews, approves or rejects with a reason, and that approval is what deducts inventory | Admin may set any `door_orders.status` with no reason and no allowed-transition check. Confirmation starts invoice creation. It does not deduct stock. | `server/routers.ts` `updateStatus` | PARTIAL MATCH | Approval is a label change | P0 |
| R16 | Admin monitors payments and confirms amounts received by sales representatives | Admin can insert `distributor_payments` (default status `confirmed`) and can set door `paymentStatus` directly. Those two paths are not the same ledger. No sales-representative cash handover. | `payments.router.ts`; `routers.ts` `updatePaymentStatus` | PARTIAL MATCH | Paid and unpaid can disagree | P1 |
| R17 | Admin sees every order and its audit history | Any valid admin session lists all door orders. Audit history for an order is not written. | `routers.ts` `orders.list` | PARTIAL MATCH | Visibility exists; history does not | P1 |
| R18 | Stock Manager receives materials, records them, receives issue orders, watches shortages, records daily receipt and issue | Admin inventory supports receive, consume, adjust, return, transfer, and low-stock from `currentQty <= minQty`. No reserved quantity. No stock-manager login. | `inventory.router.ts` `addTransaction`; `AdminInventory.tsx` | PARTIAL MATCH | Receipt can be recorded by the shared admin only | P1 |
| R19 | Sales Coordinator creates customers and orders, door groups, per-door measurements, measurement photos, advance payment, sends the order for admin review, edits sales-person orders, and adds general or team notes | Distributor self-registration and a public door-order create exist. Measurement images are not an order field. Team-specific sales notes are absent. Customer accounts are self-register, not coordinator-created. | `users.router.ts` `register`; `routers.ts` `orders.create`; `distributor_orders` items JSON | GAP | The office sales desk has no role and no review queue | P0 |
| R20 | Sales Person creates field orders, enters measurements later, uploads evidence, submits through the coordinator, may edit until manufacturing starts, sees only own orders, and sees color availability as YES/NO | No sales-person user, ownership column, or color query. Job-order and workflow screens show quantities and hardcoded “متوفر”. | `AdminJobOrderDetail.tsx`; `OrderWorkflowModal.tsx` 233–254 | GAP | A salesperson cannot be isolated | P0 |
| R21 | Production Manager uses an iPad, watches all teams, performs packing QC, sends rework, approves QC Passed, and records full or partial delivery with date, quantity, photos, and notes | Packing rows have packing, delivery, and accounting status flags. `closeAccounting` sets `paidAmount` equal to `totalValue`. No delivery lines, photos, or partial quantities. Seed inserts packing rows; there is no create procedure. | `packing.router.ts`; `schema.ts` `packingOrders` | GAP | Delivery cannot be recorded as the factory does it | P0 |
| R22 | Customer uses a mobile portal, cannot create orders, tracks progress, queries color YES/NO, files complaints with images, sees own history, and receives WhatsApp when the order is ready | Logged-in `myOrders` filters `door_orders` by email. `orders.create` is public. `trackOrder` is public by phone or email and returns price. Customer complaints store `images: []`. WhatsApp is a manual link. Color query is absent. `UserOrders.tsx` still reads mock data. | `customer-portal.router.ts`; `routers.ts` 89; `UserOrders.tsx` | CONTRADICTION | Guests can create factory orders; tracking leaks other people’s orders to anyone who knows a phone number | P0 |
| R23 | Cutting prints a temporary sticker: order number, door number, size. Packing prints the final identification sticker | Wizard packing task text mentions a code. No sticker print API or template limited to those fields. | `CreateWorkOrderWizard.tsx` packing task copy | GAP | Floor identification stays on paper | P2 |
| R24 | Door-level measurements and door numbers exist; Start/Complete stays at order level | Door JSON on the work order has code, size, direction, and hardware. Order dimensions are one JSON blob on `door_orders`. Start/Complete is department quantity. | `AdminWorkOrders.tsx` door item type; `schema.ts` `dimensions` | PARTIAL MATCH | Both levels exist as JSON, and they are not tied to the team action | P1 |
| R25 | Commercial release after manufacturing is complete and the full amount is paid, then delivery | Workflow can move to `delivery` with no payment check and no QC pass. | `routers.ts` `updateWorkflowStage`; `getStatusForStage` | GAP | Unpaid or failed orders can be marked shipped | P1 |

Rows R26–R32 are workflows the code contains. The extracted customer PDF does not specify them. They are audited because they are live on the same server.

| ID | Behavior in code | Evidence | Status | Risk | Priority |
| --- | --- | --- | --- | --- | --- |
| R26 | RFQ create, update, invite, AI evaluate, award, and PO status change are unauthenticated | `server/rfq.router.ts` `publicProcedure` | GAP against a safe factory deployment | Anyone who can reach the API can award a purchase order | P0 |
| R27 | Award creates a PO from RFQ items, not from the supplier’s priced lines. “Delivered” sets a timestamp and does not receive stock | `rfq.router.ts` award and `updatePOStatus` | PARTIAL MATCH for the RFQ story; GAP for stock | Received goods never enter inventory | P1 |
| R28 | Purchase invoices are a separate admin form with no purchase-order foreign key | `purchases.router.ts`; `schema.ts` `purchaseInvoices` | GAP | Accounts payable can diverge from receipts | P1 |
| R29 | Tax invoice is created when door status becomes `confirmed`. UBL is built. The signature extension is empty. Submit runs only when a CSID is stored | `zatca.service.ts` 166–170, 277–291, 376–390; `routers.ts` 335–340 | PARTIAL MATCH | A local XML file is not a cleared invoice | P0 for legal invoicing |
| R30 | Prices on door orders and distributor orders are the numbers the client sends | `routers.ts` create; `productOptions.router.ts` create | GAP | The server is not the price authority | P1 |
| R31 | `orders.test.ts` asserts a local `STATUS_TRANSITIONS` map. `updateStatus` accepts every status from every status | `orders.test.ts` 191–216; `routers.ts` 314–333 | CONTRADICTION | Green tests describe a state machine the server does not have | P1 |
| R32 | Admin seed mutations insert demo distributors, orders, work orders, QC, packing, inventory, and complaints | `seed` in nine routers | GAP for production data hygiene | One admin click can pollute live data | P2 |

---

## Authentication Findings

| Actor | How login works | Session | What the server actually authorizes |
| --- | --- | --- | --- |
| Admin | Shared bcrypt hash, or timing-safe compare of `ADMIN_INTERNAL_KEY` | Cookie `adminSession` and header `x-admin-token`, 8 hours, httpOnly, `secure` in production, `sameSite` strict/lax | Every `adminProcedure`. No per-person identity. `decidedBy` and `performedBy` are client strings. |
| Stock Manager | No account | — | Inventory procedures are admin-only |
| Sales Coordinator | No account | — | — |
| Sales Person | No account | — | — |
| Production Manager | Free-text `supervisorName` on a work order | — | — |
| Five teams | No accounts. Line ids are data | — | — |
| Customer | Email + password, bcrypt, self-register | `userSession`, 30 days | `users.me`, wishlist, portal orders by email |
| Distributor | Per-company bcrypt password. Pending, suspended, and rejected cannot log in | `distributorSession`, 7 days | Own orders, complaints, payments read |
| Supplier | Per-supplier bcrypt password | `supplierSession`, 7 days | Own invitations, quotes, PO confirm |
| Company portal | Any string containing `@` | React state only | No server session |

Admin is one shared password. That matches the document’s statement that Admin and accountant are the same role, and it fails the document’s statement that six other operational roles exist.

`adminProcedure` does not run the Origin check that user, supplier, and distributor procedures run (`server/trpc.ts`).

---

## Authorization Findings

Protected admin procedures do check a live admin session. They do not check a person, a team, or ownership, because those identities do not exist.

| Check | Result |
| --- | --- |
| Sales person sees only own orders | No sales-person id on an order. Cannot be enforced. |
| Customer sees only own orders | `myOrders` compares `door_orders.customer_email` to the session email. `door_orders` has no `userId`. A guest order stored under another email is invisible to the account, and visible to `trackOrder` if the phone or email is known. |
| Customer id substitution | Portal procedures load the user from the cookie. They do not take a user id from the body. |
| Distributor isolation | `myOrders` filters `ctx.distributor.id`. Covered by an in-memory mock test, not by a database test. |
| IDOR on RFQ and PO | `rfq.getById`, `update`, `sendInvitations`, `award`, `updatePOStatus`, `updateQuoteStatus`, `list`, `listPurchaseOrders` are `publicProcedure`. |
| Internal RFQ comments | `comments.listByRfq` treats `viewerType: "admin"` as admin unless the body also sends `supplierId` and `supplierToken`. The token is not validated. Internal comments are returned. |
| Upload | `POST /api/upload` has a MIME allowlist, 5 MB limit, and a sanitized name. No login. Files are served from `/uploads` with no auth. Same sanitized name overwrites the previous file. |
| Excel / AI import | `distributorOrders.parseExcel` is public and sends the workbook to the LLM. Order insert itself is `distributorProcedure`. |
| Client-trusted company id | Company portal never hits the server. Distributor procedures use the session distributor, not a body company id. |
| Mock authentication | `CompanyAuthContext` is a client mock. `UserOrders` and parts of `AdminOrders` still have mock fallbacks. `BulkOrderUpload` builds mock drafts. |
| Role bypass | There is no role field to bypass. The admin cookie is the entire staff authority. |
| Seed data | Admin `seed` mutations are available in every environment. `workOrders.seed` can insert a door order named `عميل تجريبي` when the table is empty. |

`orders.create` is public. The customer document says the customer cannot create an order.

---

## Order Workflow Findings

### States that exist

`door_orders.status`: `new`, `reviewing`, `confirmed`, `in_production`, `ready`, `delivered`, `cancelled`.

`door_orders.workflow_stage`: the UI lists 15 values (`po_review` through `post_order_review`). The server accepts any string up to 50 characters (`updateWorkflowStage`). Setting the stage does not change `status`.

`distributor_orders.status`: `draft`, `pending`, `confirmed`, `manufacturing`, `shipped`, `delivered`, `cancelled`.

`work_orders.status`: `draft`, `issued`, `in_progress`, `completed`, `on_hold`, `cancelled`.

No `db.transaction` call exists under `server/`.

### Workflow A — new order through material issue

| Step | What the code does |
| --- | --- |
| Create | Public `orders.create` inserts `door_orders` as `new`. If a user cookie is valid, the stored email is replaced with the account email. Price is the client number. Owner notify and email are best-effort. |
| Sales review | No coordinator queue. |
| Admin review | Admin `updateStatus` may set `reviewing`, `confirmed`, or any other status, with no reason. |
| Approval | Status `confirmed` calls `createInvoiceFromOrder` and ignores its failure. No stock movement. No material issue. |
| Rejection | Status can be set to `cancelled`. No required reason. No decision-log insert. |
| Inventory | Happens later, in the browser, if an admin finishes `CreateWorkOrderWizard`. |
| Material issue | Not created. |

Distributor path: distributor `distributorOrders.create` inserts `pending`. Admin `updateStatus` to `confirmed` inserts child `door_orders` at `workflowStage: "po_review"`. Cancel cascades by `notes LIKE`.

### Workflow B — production, QC, rework

Admin may move `workflow_stage` to any stage, including `skipped`. Child stages can mark the parent distributor order `manufacturing`, `shipped`, or `delivered` through `getStatusForStage`.

Work-order department status is edited inside JSON. Nothing requires Laminating before Cutting, and nothing prevents Packing from being marked complete first. QC pass does not set the order to ready.

### Workflow C — payment and delivery

`updatePaymentStatus` sets unpaid, partial, or paid with no payment row. `payments.create` recomputes distributor payment status from confirmed amounts and does not write `journalEntryId`. Delivery stage does not read either balance. Partial delivery quantity, date, images, and notes are not stored. `packing.closeAccounting` copies `totalValue` into `paidAmount`.

### Editing after manufacturing starts

No server rule compares status or workflow stage before an update. Sales-person edit rights cannot be applied. Admin `orders.delete` removes the row.

### Bypass

`updateStatus` accepts a jump from `new` to `delivered`. `updateWorkflowStage` accepts any stage string. The test file’s transition map is local and is not imported by the router.

---

## Inventory Findings

| Question | Verified behavior |
| --- | --- |
| Available / reserved / consumed | `inventory_items.current_qty`, `min_qty`, `max_qty`, `reorder_qty`. No reserved or consumed columns. |
| Receipt | Admin `addTransaction` type `receive` or `return` increases `current_qty` and writes `balance_before` / `balance_after`. |
| Approval | Does not read or write inventory. |
| Deduction used by the wizard | `consumeMaterialsForWorkOrder` in `inventoryStore.ts` loads `localStorage`, subtracts, and saves. `AdminInventory` copies database rows into that store when the screen loads. Wizard deductions are not posted back. |
| Server deduction | `consumeForWorkOrder` clamps each line with `Math.min(requested, currentQty)`, inserts a consume row, and updates quantity. No idempotency on `workOrderRef`. No transaction. No UI caller. |
| Negative stock | `addTransaction` uses `Math.max(0, newQty)`. A consume larger than stock is stored as a partial consume and a warning. |
| Duplicate deduction | A second wizard run or a second server call deducts again. |
| Race | Read-modify-write per item, no transaction and no row lock. |
| Rollback | A failure mid-loop leaves earlier items deducted. |
| Adjustment | Admin `adjust` adds the signed quantity. `bulkAdjustForStocktaking` is admin-only. |
| Goods receipt | PO status `delivered` does not insert a receive transaction. |
| BOM | BOM rows point at inventory items for cost display. Approval does not explode a BOM. |

The customer rule is one full deduction at approval. The implementation deducts a different quantity, at work-order creation, in the browser, and can deduct a partial quantity without failing the work order.

---

## Production Findings

The capacity screen treats five lines as parallel: estimated days are the maximum of the line durations, skipping Friday (`production.router.ts`). That math is the closest code to “teams run together”. It uses the wrong five names, includes QC as a peer line, and does not create team queues.

The work-order wizard plans dates with overlap between door and frame and schedules QC after the door duration. Saving progress does not check those dates.

There is no iPad route, no team login, and no order-level Start / Complete. Urgent is a badge on admin work-order and workflow screens.

Door identification (`D-001` style codes, width, height, direction) lives on the work-order `doors` JSON. Team actions do not select a door. Cutting and packing stickers are not generated.

---

## QC Findings

`qc_inspections.result` is `pass`, `fail`, or `pending`. Create can derive the result from checklists. The inspection is not required before `packing_orders.packing_status` becomes `done`, and neither is required before `door_orders.status` becomes `ready` or `delivered`.

Fail does not create a rework assignment. There is no second inspection. The customer’s single formal QC point, at Packing, by the Production Manager, with a manual QC Passed control, is not enforced.

---

## Procurement Findings

The live path is: public RFQ create → public invitations → supplier quote (authenticated) → public award inserts a PO in status `issued` → supplier may confirm → public `updatePOStatus` may set `delivered`. Award is not transactional. PO lines are copied from the RFQ, not from the awarded quote lines. Delivery does not receive inventory and does not create `purchase_invoices`.

The customer PDF describes the stock manager receiving raw materials and recording them. It does not describe this supplier portal. The portal is on the same unauthenticated API surface, so it is a go-live risk even if the factory keeps using it only internally.

---

## Financial Findings

| Topic | Evidence |
| --- | --- |
| Price source | Client `totalPrice` / `totalAmount`. Server stores them. |
| VAT | Invoice math uses 15%. Door auto-invoice treats the order total as VAT-inclusive: `subtotalHalala = round(totalHalala / 1.15)` in `zatca.service.ts`. Manual invoices sum per-line VAT in halala. |
| Rounding | `Math.round(riyals * 100)` in the ZATCA and accounting routers. |
| Advance payment | No advance-payment field on the sales order. A distributor payment can be recorded at any time. |
| Confirmation | `payments.create` defaults to `confirmed`. |
| Duplicates | No unique key on payment reference or order + amount. |
| Editable money | Door `paymentStatus` can be overwritten without a payment. Tax invoice lines have no edit procedure. Cancel exists. |
| Invoice integrity | Invoice number uses a counter on `zatca_settings`. Failure to create the invoice does not roll back confirmation. |
| Delivery gate | Not implemented. |
| Partial delivery accounting | `payment_status` includes `partial`. No delivery-line accounting. `postPaymentEntry` posts when the invoice is fully `paid`. |

---

## ZATCA Findings

### A. Local implementation

| Item | Present |
| --- | --- |
| UUID | `uuidv4()` on the invoice |
| Numbering | Counter on `zatca_settings`, formatted in the service and router |
| VAT 15% | Yes, with the inclusive-price assumption on auto-invoices |
| QR / TLV | `buildZatcaQRData` |
| UBL XML | `buildUblXml`, profile `reporting:1.0` or `clearance:1.0` |
| Hash | JSON SHA-256 stored as `invoiceHash`; a separate XML SHA-256 is sent to the portal |
| PIH | Previous hash or the ZATCA first-PIH constant |
| Signing | `<ext:ExtensionContent/>` is empty. No X.509 signature |
| CSID | Columns `zatca_csid` and `zatca_csid_secret`, saved by admin settings. HTTP Basic to the gateway |
| Seller VAT default | Schema default `300000000000003`, the public sample number |

### B. Automated tests

`zatca.test.ts` (13 tests) covers TLV tags, local VAT arithmetic, an invoice-number shape, and type codes. It does not import `buildUblXml`, `submitToZatcaPortal`, or `createInvoiceFromOrder`. The type-code test does not execute the router’s `388` + subtype mapping.

### C. Sandbox verification

`submitToZatcaPortal` can `fetch` the developer-portal URL when a CSID exists. This audit did not call ZATCA. No test doubles the gateway. Without a CSID the invoice stays `pending` and no HTTP call is made.

### D. Production onboarding

No CSR, compliance CSID, or production CSID onboarding flow. Production URL is a constant. Compliance is not established by the presence of XML or a QR image.

---

## Security Findings

| ID | Finding | Priority | Action |
| --- | --- | --- | --- |
| SEC-01 | RFQ and PO mutations are public | P0 | FIX |
| SEC-02 | Upload and `/uploads` have no session | P0 | FIX |
| SEC-03 | `trackOrder` returns orders, price, and payment status for a phone or email | P0 | FIX |
| SEC-04 | `comments.listByRfq` admin view is a request flag | P1 | FIX |
| SEC-05 | `orders.create` is public and accepts client prices | P0 | FIX |
| SEC-06 | `parseExcel` is public and forwards file content to the LLM | P1 | FIX |
| SEC-07 | Admin identity is one shared secret; `x-admin-token` still authenticates | P1 | FIX |
| SEC-08 | Rate limit covers `/api` (100 / 15 min) and auth routers (20 / 15 min). It does not name `rfq` or `orders.create` | P2 | FIX |
| SEC-09 | Cookies are httpOnly. Production cookies are `secure` and `sameSite=strict` | — | KEEP |
| SEC-10 | `.env` is gitignored. No committed `.env` was found. ZATCA sample VAT is a schema default | — | KEEP the gitignore; FIX the sample default before invoicing |
| SEC-11 | Nine `seed` mutations are callable by the admin session | P2 | REMOVE from production or guard with an env flag |

Input validation exists on most mutations and does not replace authorization. Path traversal on upload is reduced by stripping non-alphanumeric characters; overwrite by colliding names remains.

---

## Testing Findings

| Domain | Unit | Integration | E2E | Missing |
| --- | --- | --- | --- | --- |
| Order creation | Zod copies in `orders.test.ts`, `productOptions.test.ts`, `excelEdit.test.ts` | — | — | Server insert, email, ownership |
| Order approval | Local status map in `orders.test.ts` | — | — | `updateStatus` side effects |
| Inventory deduction | — | — | — | Entirely |
| Material release | — | — | — | Feature and tests |
| Parallel production | — | — | — | Entirely |
| Work completion | — | — | — | Entirely |
| QC | — | — | — | Entirely |
| Rework | — | — | — | Entirely |
| Supplier RFQ | Comment visibility only | — | — | Award, auth |
| PO | — | — | — | Award and status |
| Receiving | — | — | — | Entirely |
| Payment | Mock credit sums; purchase filters | — | — | `payments.router` |
| Invoice | Mirrored VAT math; TLV | — | — | `createInvoiceFromOrder`, UBL |
| Delivery | — | — | — | Entirely |
| Partial delivery | — | — | — | Entirely |
| Authentication | Distributor login simulation | — | — | Admin, user, supplier against the server |
| Authorization | Comment filter copy | — | — | Public RFQ, upload, track |
| User isolation | Distributor A/B on a mock array | — | — | Database |
| Customer isolation | — | — | — | Email binding and `trackOrder` |

---

## Observability Findings

Structured logging, error tracking, metrics, and a health endpoint are absent. tRPC failures go to `console.error`. Email, Forge notify, ZATCA submit, and journal-entry side effects catch and continue. Database failure surfaces as a thrown driver error. There is no alert when an invoice stays `pending` or when SMTP is skipped.

`decision_log` is an approval notebook, not an audit trail. Inventory transactions are the only before/after record, and only for stock lines written through the database router.

---

## Backup Findings

The repository has no backup command, retention rule, restore steps, or deployment rollback. Schema change is `drizzle-kit push`, which alters the live database in place. The uncommitted `work_orders.order_id` column has no migration and no backfill. A failed push has no scripted recovery in this repo.

---

## Performance Findings

These are present in code, not theoretical:

- `orders.list`, `orders.stats`, `orders.analytics`, work orders, packing, QC, decision log, and inventory list load every row (`server/routers.ts`, `workOrders.router.ts`, `packing.router.ts`, `qc.router.ts`, `inventory.router.ts`).
- `orders.kpis` loads eight tables to count in memory (`routers.ts` 357–377).
- `analytics.router.ts` efficiency loads door orders, work orders, QC, packing, and complaints.
- `production.router.ts` loads all work orders, then slices 30 in memory for the Gantt.
- `rfq.list` queries quotes and invitations per RFQ. `listPurchaseOrders` queries the supplier per PO.
- RFQ and PO numbers are `findMany().length + 1`.
- Complaint ticket numbers do the same in `customer-portal.router.ts`.
- The production client bundle is a single 4 MB chunk.

Distributor `myOrders` does apply a limit (default 50).

---

## Production Blockers

| ID | Blocker | Priority | Action |
| --- | --- | --- | --- |
| P0-1 | Staff roles required by the factory do not exist. One shared admin password operates inventory, sales, production, QC, and finance. | P0 | ADD roles on the current session model |
| P0-2 | Approval does not deduct inventory. The wizard deducts `localStorage`. The database consume API is unused, partial, and repeatable. | P0 | FIX deduction into one database transaction |
| P0-3 | No material issue is created for the stock manager. | P0 | ADD the issue record |
| P0-4 | Shop-floor teams, order-level Start/Complete, and packing-only QC with rework are a different model from the document. | P0 | ADD the five team queues; stop treating the 15-stage board as the floor |
| P0-5 | QC pass is not a gate, and rework does not exist. | P0 | ADD the packing QC decision |
| P0-6 | Public procedures can create orders, award purchase orders, and change PO status. | P0 | FIX authorization |
| P0-7 | Uploads and public tracking expose or overwrite files and customer orders. | P0 | FIX |
| P0-8 | There is no single order number and no enforced state machine. | P0 | FIX on the existing order row |
| P0-9 | ZATCA output has no signature and no onboarding. Auto-invoice runs on `confirmed`. | P0 | FIX before any live tax invoice |

---

## Client Clarifications

## CLIENT CLARIFICATIONS REQUIRED

1. Team gates. The design principles say all five teams may start at any time. The team chapters say Laminating, then Cutting, then Auto Line, with Frame & Architrave independent, and Packing only after both paths finish. Which starts are blocked until another team completes?
2. Page 6 of the PDF is a flowchart image and did not yield text. Confirm that the diagram matches the written team chapters.
3. Cancellation after the inventory deduction. Is stock restored, and who may cancel?
4. Shortage at approval. Is approval refused, approved with a recorded shortage, or split into a later issue?
5. Rework materials. Teams cannot change inventory. If a rework needs more laminate, rubber, or hardware, who records the extra issue?
6. Partial delivery. What quantity remains open, when the order is complete, and whether each delivery needs its own invoice or payment allocation.
7. The PDF uses a material issue at approval and a commercial release after full payment. Confirm both documents stay, and who may cancel a release.
8. “Manufacturing has started” for the sales-person edit lock: admin approval, material issue, or the first team Start?
9. Is an advance payment required before admin review?
10. Color YES/NO: which stock items count, and what quantity is NO?
11. Are the distributor portal and the supplier RFQ portal part of this factory go-live, or are they unused during the first production cut?
12. Refunds are not described. Is a refund in scope for go-live?
13. Will this system issue live ZATCA invoices on day one? A production CSID is not in the repository.
14. WhatsApp when the order is ready is required. Which sender number and provider will the factory use?

---

## Recommended Implementation Order

Preserve the current app. Do not rename the product into a generic factory platform.

1. **KEEP** the Express + tRPC process, Drizzle schema, admin shell, and MySQL database. **DO NOT TOUCH** a rewrite of distributors, suppliers, or accounting until the factory path is decided (clarification 11).
2. **FIX** public mutations first: RFQ award and PO updates, `orders.create`, upload, `trackOrder`, and RFQ comments. The factory cannot enter real orders while these are open.
3. **ADD** the seven operational roles as users on the existing session tables. Admin remains the accountant. Sales people see only their orders on the server.
4. **FIX** one factory order identity. Reuse `door_orders` (or the distributor header, once) as the number that survives through delivery. Stop encoding the parent id in `notes`.
5. **FIX** the state machine in `updateStatus` / `updateWorkflowStage`: rejection reason, no jump to delivered, edit lock once manufacturing starts. Make the transition the code the tests already pretend exists.
6. **FIX** inventory. On admin approval, one database transaction deducts every component or records the shortage rule from clarification 4. **REMOVE** the wizard’s `localStorage` deduction from the live path. **ADD** the material issue row in that same transaction. Leave physical handoff without a blocking button.
7. **ADD** five team queues named Laminating, Cutting, Auto Line, Frame & Architrave, and Packing. Order-level Start and Complete, notes, and a red urgent state. Apply the gate rules from clarification 1 only.
8. **ADD** packing QC: fail creates rework for the named team and a reason; pass is an explicit QC Passed action that can show the customer “ready”.
9. **ADD** payment confirmation, the commercial release after full payment, and delivery rows (full and partial) with date, quantity, images, and notes.
10. **ADD** the audit row (who, what, when, before, after) on create, edit, approve, reject, payment, rework, and partial delivery.
11. **FIX** the customer portal against R22: no self-serve orders, own history, progress, color YES/NO, complaint images, WhatsApp when ready.
12. **FIX** goods receipt so a delivered PO increases inventory, if procurement stays in scope.
13. **FIX** ZATCA signing and onboarding after the invoice is triggered by the commercial event the factory actually uses, not merely by status `confirmed`.
14. **ADD** checked-in migrations for `work_orders.order_id` before `db:push` against a database that already has work orders. **ADD** backup, health check, and integration tests around steps 5–9.
15. **DEFER** bundle splitting, BI, and extra QC stages. **DO NOT TOUCH** the 15-stage board until the team queues replace it for the floor; deleting it in the same change will hide current distributor orders.

---

## Finding register

| ID | Priority | Action | Summary |
| --- | --- | --- | --- |
| P0-1 | P0 | ADD | Operational roles and server-side ownership |
| P0-2 | P0 | FIX | Single database deduction at approval |
| P0-3 | P0 | ADD | Material issue order |
| P0-4 | P0 | ADD | Five named team queues and order-level Start/Complete |
| P0-5 | P0 | ADD | Packing QC, rework, QC Passed |
| P0-6 | P0 | FIX | Public RFQ, PO, and order-create mutations |
| P0-7 | P0 | FIX | Upload and public order tracking |
| P0-8 | P0 | FIX | One order number and a real state machine |
| P0-9 | P0 | FIX | ZATCA signature and onboarding before live invoices |
| P1-1 | P1 | ADD | Audit log with before and after |
| P1-2 | P1 | ADD | Sales coordinator review and sales-person edit lock |
| P1-3 | P1 | FIX | Customer portal: images, color YES/NO, WhatsApp, no mock orders |
| P1-4 | P1 | FIX | One payment ledger and a paid gate before release |
| P1-5 | P1 | ADD | Delivery and partial delivery records |
| P1-6 | P1 | FIX | PO receipt into inventory and PO-linked purchase invoices |
| P1-7 | P1 | ADD | Integration tests for the P0 path |
| P1-8 | P1 | ADD | Migrations, including uncommitted `order_id` |
| P1-9 | P1 | FIX | RFQ comment authorization and public Excel/LLM parse |
| P1-10 | P1 | ADD | Health check, structured errors, ZATCA and email failure visibility |
| P1-11 | P1 | ADD | Backup, restore, and deploy rollback |
| P2-1 | P2 | FIX | Unbounded lists and RFQ N+1 |
| P2-2 | P2 | REFACTOR | Replace `DIST_ORDER_ID` notes link |
| P2-3 | P2 | REMOVE | Production seed mutations |
| P2-4 | P2 | FIX | Mock company login, mock user orders, hardcoded “متوفر” |
| P2-5 | P2 | DEFER | 4 MB client chunk and unsubstituted analytics tags |
| P2-6 | P2 | FIX | Duplicate payments and `closeAccounting` marking an order paid |
| P2-7 | P2 | FIX | Partial consume and repeat consume |
| P2-8 | P2 | ADD | Real WhatsApp send, not only `wa.me` |
| P3-1 | P3 | DO NOT TOUCH | 15-stage workflow until team queues replace it |
| P3-2 | P3 | KEEP | Distributor and supplier portals until clarification 11 |
| P3-3 | P3 | DEFER | BOM-driven explosion until the material issue needs it |
| P3-4 | P3 | DEFER | BI, efficiency, and daily-summary expansion |

Counts: **P0 = 9, P1 = 11, P2 = 8, P3 = 4.**
