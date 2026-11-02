# Sindean Doors — Production Readiness Checklist

Audit date: 30 September 2026.  
This list is the go-live gate for the Sindean factory application. Boxes are unchecked. Evidence is the working tree audited in `docs/PRODUCTION_GAP_ANALYSIS.md`.

Do not treat a green `pnpm check` or `pnpm test` as a completed row. Those commands passed on 30 September 2026 (215 unit tests, typecheck clean, `pnpm build:local` succeeded) and do not exercise approval, inventory, teams, QC, or authorization.

---

## Application

- [ ] Factory order path is the one the floor will use: sales entry, admin approval, material issue, five teams, packing QC, release, delivery.
- [ ] Distributor portal and supplier RFQ portal are either in the go-live scope or unreachable from the public deployment.
- [ ] `pnpm build` is the command operations will run, or the runbook says `pnpm build:local`. Today `pnpm build` does not compile.
- [ ] `VITE_ANALYTICS_ENDPOINT` and `VITE_ANALYTICS_WEBSITE_ID` are set, or the unsubstituted tags are removed from `index.html`.
- [ ] Client bundle size is acceptable on factory iPads (current production chunk is about 4 MB).
- [ ] Demo `seed` mutations cannot run against the production database.
- [ ] Mock login (`CompanyAuthContext`) and mock order screens are not linked from the live navigation.

## Database

- [ ] Production `DATABASE_URL` points at the factory MySQL instance, not a shared demo.
- [ ] Schema changes are reviewed SQL or Drizzle migrations. `drizzle-kit push` against production is not the only plan.
- [ ] Uncommitted `work_orders.order_id` is migrated and backfilled before deploy. Existing work-order rows have no value for a new required foreign key.
- [ ] A restore has been rehearsed on a copy of production.
- [ ] `db.transaction` wraps approval + deduction + material issue (not implemented today).

## Authentication

- [ ] Admin password is a bcrypt hash. `ADMIN_INTERNAL_KEY` is not the production credential.
- [ ] Admin session cookie is httpOnly, Secure, and SameSite. This is already how `COOKIE_OPTIONS` behave when `NODE_ENV=production`.
- [ ] Each staff person has their own account. A shared admin password is not the floor login.
- [ ] Customer accounts are created by Admin or Sales Coordinator. Public self-registration is off if that is the rule.
- [ ] Company portal mock login is removed from the deployed client.
- [ ] `x-admin-token` is disabled or restricted to a private network.

## Authorization

- [ ] Sales Person queries return only that person’s orders. Verified by calling the API as user A with user B’s order id.
- [ ] Customer queries return only that customer’s orders. Verified with a substituted id and with another customer’s phone on `trackOrder`.
- [ ] Stock Manager cannot approve orders or pass QC.
- [ ] Production teams cannot change inventory quantities.
- [ ] Production Manager QC and delivery actions are rejected for a team login.
- [ ] RFQ create, update, award, and PO status require an authorized staff session.
- [ ] `comments.listByRfq` does not return internal notes for an unauthenticated caller.
- [ ] `POST /api/upload` requires a session. `/uploads` is not a public directory of measurement photos.

## Business integrity

- [ ] One order number is visible from quotation through delivery on sales, admin, team, and customer screens.
- [ ] Illegal status jumps are rejected by the server (`new` → `delivered`, arbitrary `workflowStage` text).
- [ ] Rejection stores a reason.
- [ ] Sales Person cannot edit an order after manufacturing has started (rule confirmed with the client).
- [ ] Approval, rejection, payment, rework, and partial delivery each write who, what, when, before, and after.
- [ ] Customer cannot create an order.

## Inventory

- [ ] Admin approval deducts the full component list once, in the database.
- [ ] A second approval or a repeated request does not deduct again.
- [ ] The work-order wizard does not deduct `localStorage`.
- [ ] Shortage behavior matches the client decision (block, or approve with a recorded shortage).
- [ ] A material issue is created in the same transaction, with door, architrave, lock, hinge, and rubber quantities.
- [ ] Stock Manager can record a supplier receipt and see low stock.
- [ ] Physical handoff has no mandatory “I delivered the materials” button.
- [ ] Concurrent approvals of two orders that share a color cannot drive a negative on-hand quantity by lost update.
- [ ] Goods receipt of a purchase order increases on-hand, if procurement is in scope.

## Production

- [ ] Laminating, Cutting, Auto Line, Frame & Architrave, and Packing each have a queue.
- [ ] Start and Complete apply to the order, not to a single door click-count.
- [ ] Team notes save and remain on the order.
- [ ] Urgent orders show a red state on every team queue.
- [ ] The start gates match the client’s answer: either any team may start, or the door path is Laminating → Cutting → Auto Line, Frame & Architrave is independent, and Packing waits for both.
- [ ] A completed team’s order appears on that team’s completed list and is visible to the other teams and the Production Manager.
- [ ] iPad layout is usable for Start, Complete, notes, and the urgent state.

## QC

- [ ] The only formal QC action is at Packing.
- [ ] Incoming QC and a separate QC department are not required steps, unless the client adds them in writing.
- [ ] Fail creates Rework for the responsible team and stores the reason.
- [ ] The same team can complete the rework and the Production Manager can inspect again.
- [ ] QC Passed is a deliberate action.
- [ ] The customer does not see the order as ready before QC Passed.

## Finance

- [ ] Server recomputes price from the product and options. The browser total is not the ledger.
- [ ] Advance payment is stored on the order.
- [ ] Admin confirms money received from a sales representative, and that confirmation is the payment row.
- [ ] Door `paymentStatus` cannot be set independently of those rows.
- [ ] Duplicate payment references are rejected.
- [ ] VAT and halala rounding are checked on a real order total.
- [ ] Commercial release is refused until manufacturing is complete, QC Passed, and the balance is paid.
- [ ] `closeAccounting` does not mark an order paid without a payment.

## ZATCA

- [ ] The factory has decided that this system will issue live tax invoices.
- [ ] Seller VAT and CR are the factory’s numbers, not `300000000000003`.
- [ ] XML is signed. The empty `ExtensionContent` is not what is submitted.
- [ ] Invoice hash used in the QR, the stored hash, and the hash sent to the gateway are one defined chain.
- [ ] Sandbox clearance or reporting has succeeded for a simplified invoice and a standard invoice, and the responses are saved.
- [ ] Production CSID onboarding is complete. Sandbox CSID is not pointed at the production URL.
- [ ] Invoice creation is tied to the commercial event the factory uses, and a failed ZATCA call is visible.
- [ ] A credit or cancellation note path exists if the client requires refunds.

## Backups

- [ ] Automated database backup runs on a schedule.
- [ ] Retention is written down.
- [ ] A restore onto a clean instance has been done and an order, a stock balance, and an invoice were checked.
- [ ] Uploaded measurement images and delivery photos are in the backup. They currently live on local disk under `uploads/`.
- [ ] Someone other than the developer knows where the backups are.

## Monitoring

- [ ] A health URL checks process and database and is polled.
- [ ] Application errors are stored somewhere other than the server console.
- [ ] ZATCA submit failure is visible without reading code.
- [ ] Email and WhatsApp send failure is visible.
- [ ] Disk fill from uploads is visible.

## Notifications

- [ ] SMTP settings are complete, and a real order confirmation has been received.
- [ ] WhatsApp is sent by the server when manufacturing is complete and the order is ready. A `wa.me` link is not the send.
- [ ] The sender number and template are the ones the factory approved.
- [ ] Forge owner notifications are either configured or explicitly unused.

## File uploads

- [ ] Measurement photos require a logged-in sales or admin user and are stored against the order and the door.
- [ ] Complaint photos from the customer are stored. Today customer submit writes `images: []`.
- [ ] Delivery photos are stored against the delivery row.
- [ ] MIME and size checks stay in place (JPEG, PNG, WebP, GIF, 5 MB).
- [ ] Filenames cannot overwrite another order’s file.
- [ ] Files are not served to anonymous users.

## Deployment

- [ ] `NODE_ENV=production`, `APP_URL`, and `ALLOWED_ORIGIN` are set. Origin check fails closed in production.
- [ ] Production start command is `node dist/index.js` after `pnpm build:local`, and that artifact is the one just built.
- [ ] HTTPS terminates in front of the process. Cookies depend on it for `secure`.
- [ ] Database, uploads, and the Node process are on a host the factory controls.
- [ ] A second person can deploy from the runbook.

## Smoke tests

Run these on the production build against a copy of production data before cutover.

- [ ] Sales Coordinator creates a customer and an order with two door groups, measurements, and photos.
- [ ] Sales Person creates an order, sees only that order, and gets YES/NO for a color without a quantity.
- [ ] Sales Coordinator edits the sales-person order and sends it to Admin.
- [ ] Admin rejects one order with a reason. Stock does not change.
- [ ] Admin approves one order. Stock drops once. A material issue exists. Approving again does not drop stock again.
- [ ] The five teams start and complete in the agreed parallel pattern, including an urgent order.
- [ ] Production Manager fails QC, the named team sees rework, then QC Passed is recorded.
- [ ] Full payment is confirmed. Release is issued. Partial delivery and final delivery store quantity, date, photos, and notes.
- [ ] Customer sees progress and history, cannot create an order, attaches a complaint photo, and receives the WhatsApp.
- [ ] A second browser session as another sales person cannot open the first order by id.
- [ ] Anonymous calls to RFQ award, upload, and track-by-phone fail.

## Rollback

- [ ] The previous `dist/` build is kept.
- [ ] Database backup from immediately before migrate is identified.
- [ ] Rollback steps restore both the build and the database. Code rollback alone will not undo a `db:push`.
- [ ] Someone is named to make the rollback decision on cutover day.

## Support readiness

- [ ] Admin, stock, sales, and production each have a named person and a login.
- [ ] The factory knows which screen is the order of record.
- [ ] Shortage, cancellation, and rework rules from the clarification list are written next to the screens that enforce them.
- [ ] ZATCA portal access sits with the accountant (Admin), not only with the developer.
- [ ] The first week has a daily stock reconciliation: database on-hand versus the storeroom.
