# Sindean Doors ERP — Recovery & Functional Remediation

Branch: `recovery/functional-remediation-20261126` (from `staging/coolify-20261103` @ `3f50041`).
Date: 2026-11-26. Scope: staging findings A–G. No schema change, no migration, nothing pushed or deployed.

Principle applied: **Single Entry — Consistent Data — Controlled Transitions — Full Traceability.**
The server is the source of truth for every manufacturing, commercial and financial value. The client shows
those values and only asks staff for the inputs that genuinely do not exist yet.

---

## 1. Baseline (before any change)

| Check | Result |
| --- | --- |
| `pnpm check` (tsc) | PASS, 0 errors |
| `vitest run` | 1122/1123 — 1 failure: `commercial-order-lifecycle.test.ts › allows only admin to approve or reject` |
| Cause of the failure | Flaky: the test asserted the whole audit JSON does not contain `"999"` (a forged actor id) — the `occurredAt` clock value `1795646999001` contained `999`. Fixed by excluding the clock and also asserting the forged role/approver are absent. |
| Working tree | Only build outputs under `dist/` were dirty. They were left untouched (build was verified into the scratchpad, not `dist/`). |

---

## 2. Confirmed problems, evidence and root causes

### D — Door color changed from Beige to White (P0, critical)

**Trace.** Order entry stores the color in `door_orders.selections.color_choice` (catalog value id, e.g. `beige`).
The server derives the work-order spec from that key (`deriveApprovedSpec`, `server/work-order-spec.ts`) and copies it
into `work_orders.doors`, every `order_doors.door_color` row and the laminating task text. **Stored server data was correct.**

**Root cause (client).** `CreateWorkOrderWizard.tsx` had two modes. Opened from the work-orders page (not from a
`?prefillOrder=` link) it used `EMPTY_DOOR` with hardcoded defaults: `doorColor: "White"`, `frameColor: "White"`,
`direction: "right"`, `frameType: "Standard"`, `edgeType: "ABS"`, `lockType: "Mortise"`, `width: 90`, `height: 210`.
So the server banner said `beige` while the door row and the review table said `White`.
Worse, `frameColor`, `direction`, `frameType` and `edgeType` are the **manufacture confirmations actually sent to
the server**, so a door could be registered with frame color White / right / Standard / ABS that nobody chose.

Door color and frame color are separate fields (`order_doors.door_color` vs `frame_color`); frame color is a
manufacture confirmation the commercial order does not carry.

**Fix.**
- Removed every default from the wizard (`EMPTY_DOOR` is blank; the non-commercial default branch and the fake
  `SUPERVISORS` list are gone).
- Door rows take model, width, leaf height, door color, lock and hinge from `workOrders.creationPreview.spec`
  (server) through `derivedDoorFields`, re-synced whenever the selected order or its spec changes. These fields
  stay read-only.
- Confirmations (direction, frame type, edge type, **frame color**) always start empty and must be chosen.
- `deriveApprovedSpec` now **requires** `color_choice` (no default may stand in). Lock and hinge stay optional
  because an order may legitimately have none.

### G — An order without manufacturing dimensions could be approved (P0)

**Root cause.** `orders.approve` only ran `evaluateOrderBomReadiness`, which reads a dimension only if a published
BOM rule refers to it. With rules such as `fixed_per_door`, an order with no width / leaf height (or a fractional
width) was approved and only failed later at work-order creation. No server code reads the catalog `required` flags;
the staff entry form dropped them.

**Fix.**
- `manufacturingApprovalProblems()` (`server/commercial-order-lifecycle.ts`) runs the **same** `deriveApprovedSpec`
  rule that work-order creation enforces, plus a positive integer door count. `approve` refuses with every problem
  listed. Approval and work-order creation can no longer disagree.
- Distinction kept explicit:
  - *Manufacturing-mandatory* (width, door leaf height, door color, door count, product): **hard server block** at approval and work-order creation.
  - *Commercially required by the catalog* (`required: true` groups): shown at entry and at review (`catalogRequiredGaps`). A draft can still be saved incomplete, because field measurements are entered later (domain spec §1.3).
- Historical orders are not modified. Already-approved incomplete orders are still blocked at work-order creation with the exact fields to fix.

### A — Reviewers could not see what they approve (P1, data-integrity risk)

**Root cause.** `orders.commercialDetails` / `commercialQueue` returned `selections` and `dimensions` but the approval
desk never rendered them; `notes` was not returned at all. The material-release desk read none of them.

**Fix.** New shared `OrderSpecificationPanel` (read-only) shows every stored dimension and selection with its catalog
label **next to the stored value** (never replacing it), notes, the source/status of the spec (draft / under review /
approved / registered for production), server-computed manufacturing problems, catalog required gaps, and BOM coverage
gaps. Used on the approval desk, payment desk and material-release desk. The Approve button is disabled when the server
reports manufacturing problems (the server refuses anyway). The approval desk's accepted total now uses exact
halala formatting instead of `Number(minor)/100`.

Role exposure: the panel shows specification only. Each desk keeps its existing role guard; the stock manager's desk
does not gain any price field.

### B — Payment desk required typing the order number (P1)

**Root cause.** No server endpoint listed orders needing payment-desk action; the page was a canonical-number search.

**Fix.** `advance.paymentWorklist` (sales_coordinator only, read-only) lists orders that need: the accepted total fixed,
a payment recorded (approved with open balance), or financial verification (unreadable/contradictory amounts).
The desk shows it with search/filter, loading/empty/error states, and opens an order on click. Manual search remains
as a secondary path. No auto-polling (the financial page forbids it); a manual refresh button is provided.

Other desks (approval, material release, commercial release, delivery, shop floor) already had server worklists.

### E — Contract total was retyped by hand (P1)

**Definitions found in code.**
- `door_orders.total_price` (INT, whole SAR): commercial price typed at order entry — a draft value.
- `door_orders.accepted_total_minor` (BIGINT halalas): the accepted/contract total, set once by the sales coordinator
  through `advance.setAcceptedTotal`, audited, immutable afterwards, never lower than confirmed payments.

**Fix.** `paymentDesk` now returns `draftTotalMinor` (exact BigInt `total_price × 100`). The form is prefilled from it once
per order (never overwriting typed text), with its source shown. The coordinator still reviews and ticks the existing
irreversible confirmation — nothing is fixed automatically. The audit event `order.accepted_total.set` now also stores
`draftTotalMinor` and `differsFromDraft`, so a negotiated difference is traceable. Idempotency matching is unchanged
(it compares `acceptedTotalMinor` only).

### C — Work-order wizard asked again for PO number, customer and phone (P1)

**Root cause.** The server already stores `poNumber = canonical number`, `distributorName = customerName`,
`distributorPhone = customerPhone` from the order and its strict input ignores any client value, but step 1 still
required staff to type them (and a supervisor from a fake hardcoded list).

**Fix.** `creationPreview.header` returns these from the order; step 1 shows them read-only with order notes.
Supervisor is an optional free-text operational field. Dates, priority and notes stay editable (operational).
Step 3 task fields were editable but discarded by the server; they are now read-only and labelled as display only.

### F — BOM snapshot (1 WPC line) vs wizard sheet (many lines, Mortise shortage) (P1)

**Root cause.** Two unrelated calculations:
- Server: published BOM rule set → `bom_snapshots` / `bom_snapshot_lines` → reservation → release. Source of truth.
- Wizard step 3: `inventoryStore.checkMaterialAvailability`, a hardcoded per-door formula (2 WPC, 8 m edge, 1 lock, …)
  over a **localStorage demo inventory** (seed item "Mortise Lock" with qty 0). It never read the server.
- `fully_reserved` means "every snapshot line is reserved". The desk text said "جميع المواد محجوزة" even if the order
  selects a lock that the published rules never produce.

**Fix.** Wizard step 3 now shows the server snapshot lines and reservation state (`materialRelease.deskDetails`), or says
the snapshot does not exist yet. `bomCoverageGaps` flags a lock/hinge the order selects with no snapshot line of that
inventory category, shown on the material-release desk and in the wizard. The fully-reserved text now says
"all lines of the approved BOM snapshot are reserved" and points to coverage warnings. Reservation, release, stock and
transactions logic are unchanged; no inventory was edited.

---

## 3. Field trace (key manufacturing fields)

| Field | Entered | Stored | Changed by | After approval | Missing → | Proven by |
| --- | --- | --- | --- | --- | --- | --- |
| Door color | Order entry (sales) | `door_orders.selections.color_choice` → `order_doors.door_color`, `work_orders.doors[].doorColor`, laminating task | Sales before approval | Read-only everywhere | Approval and WO refused | `work-order-spec.test.ts`, `work-order-creation.test.ts` (recovery), lifecycle tests |
| Frame color | WO wizard confirmation | `order_doors.frame_color`, `work_orders.doors[].frameColor` | Production manager at first registration | Fixed after registration | WO refused | creation tests |
| Width / leaf height | Order entry | `door_orders.dimensions.width`, `.door_leaf_height` (cm, exact) | Sales before approval | Read-only | Approval and WO refused; opening height never substitutes | spec + lifecycle tests |
| Door count | Order entry | `door_orders.total_doors` | Sales before approval | Read-only; WO count derived | Approval refused | lifecycle + creation tests |
| Customer / phone / PO | Order entry | `door_orders` → copied to `work_orders` on the server | — | Read-only in wizard | — | creation recovery test |
| Contract total | Payment desk (suggested from `total_price`) | `door_orders.accepted_total_minor` (halalas) + audit | Sales coordinator, once | Immutable | Payments refused | advance-payment tests, recovery tests |

---

## 4. Tests

| Check | Result |
| --- | --- |
| `pnpm check` | **PASS** (0 errors) |
| `vitest run` | **PASS — 73 files, 1149 tests** (baseline 1122 passing + 1 flaky) |
| `vite build` + `esbuild` server bundle | **PASS** (built to scratchpad; `dist/` untouched) |
| New tests | `server/recovery-remediation.test.ts` (17), recovery block in `work-order-creation.test.ts` (4: Beige end-to-end, header, API injection, missing color), approval gate in `commercial-order-lifecycle.test.ts`, color rules in `work-order-spec.test.ts`, worklist/prefill in `staff-payment-desk-ui.test.ts`, no-default/no-mock guards in wizard source tests |
| Lint | NOT TESTED — the project has no lint script (only `prettier --write`, which rewrites files) |
| Browser E2E | **BLOCKED** — no local MySQL is listening (`.env` points to `localhost:3306`, nothing bound). Staging was not used, as instructed. |

Database-backed behavior is tested through the existing in-memory engines that evaluate real drizzle conditions
(not InnoDB). Concurrency guarantees are unchanged and remain covered by the existing serialization tests.

## 5. Acceptance scenarios

| # | Scenario | Status | Evidence / gap |
| --- | --- | --- | --- |
| 1 | Beige 90×210, 1 door stays Beige through approval, WO preview, WO lines, door identities, laminating task; frame color independent | **PASS** (server, automated) | `work-order-creation.test.ts › recovery…`. Wizard UI rendering: NOT TESTED in a browser (BLOCKED); source guards forbid any White/Right/Standard/ABS/Mortise default. |
| 2 | Reviewer sees specs; incomplete order cannot be approved | **PASS** (server) / NOT TESTED (UI render) | Approval refusal tests; panel wired to `commercialDetails` |
| 3 | Coordinator finds orders in a list; total suggested with source; fixing stays audited | **PASS** (logic + source) / NOT TESTED (UI render) | worklist classification tests, prefill round-trip, audit fields |
| 4 | WO from approved order: header and spec automatic, no injection, only confirmations asked | **PASS** (server) | header + strict-input injection tests |
| 5 | BOM/reservation consistency; missing mandatory material shown | **PASS** (advisory) | coverage tests; release rule unchanged — see risk R2 |
| 6 | Production gates (material release before start, door counts, sequence, QC, commercial release, delivery) | **PASS** (unchanged; existing suites green) | `production-gate`, `staff-shop-floor-desk`, `qc-router`, `commercial-release`, `delivery` tests |
| 7 | No regressions (auth, roles, history, P0 security, payments, doors, inventory, staging untouched) | **PASS** (automated) | full suite green; no schema change; no remote operation |

## 6. Remaining risks and decisions needed

| ID | Item | Type |
| --- | --- | --- |
| R1 | Browser E2E of the four edited screens has not been run. Needs an isolated local MySQL with the baseline schema and seeded staff. | **Blocker for a confident staging sign-off** (do before or right after staging deploy) |
| R2 | **Business decision:** should material release be *blocked* when the order selects a lock/hinge that the approved BOM snapshot does not contain? Today it is a warning only, because a factory may deliberately exclude customer-supplied hardware. Recommend: publish BOM rules that cover lock/hinge, then decide. | Decision (factory/admin) |
| R3 | Already-approved historical orders missing width/leaf height/color stay approved; they are blocked at WO creation with the fields to fix. Correcting them needs a reviewed change path (no silent edits were made). | Data follow-up |
| R4 | `paymentWorklist` reads all non-terminal commercial orders and filters in memory; fine at factory scale, add an index/limit if orders reach tens of thousands. | Optional |
| R5 | `client/src/stores/inventoryStore.ts` (localStorage demo inventory) still exists and `AdminInventory` mirrors into it; nothing in the WO path uses it anymore. `AdminOrders.tsx` is still a mock page. | Optional cleanup |
| R6 | Catalog `required` flags are enforced as warnings, not server blocks (except the manufacturing-mandatory subset). Making all catalog-required options server-blocking is a business decision. | Decision |

## 7. Staging readiness and deployment plan (not executed)

**Recommendation:** ready for staging deployment for functional testing, **after** the user approves; run the
browser checks of R1 on staging immediately after deploy. Not production-ready.

No migration is required (no schema change). Steps, for the user to approve and run:
1. Review and push branch `recovery/functional-remediation-20261126`; open a PR into `staging/coolify-20261103`.
2. Before deploy: export the staging DB (existing backup procedure in `docs/COOLIFY_STAGING_DEPLOYMENT_GUIDE.md`).
3. Deploy via Coolify from the merged branch (rebuilds `dist/`).
4. Verify on staging: create a Beige 90×210 order → approve (try first without width: must be refused) → fix total from
   the worklist → create WO from the work-orders page → check door table, review step, door identities, laminating task.
5. **Rollback:** redeploy the previous commit `3f50041` in Coolify. Data written by the new code is compatible with the
   old code (only extra audit JSON keys `draftTotalMinor` / `differsFromDraft`), so no data rollback is needed.
