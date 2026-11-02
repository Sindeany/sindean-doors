# Sindean Doors — Domain Learnings

Audit date: 30 September 2026.  
This note records what the current Sindean application and the customer PDF teach about this factory. It is not a design for another product.

Labels:

- **FACT OBSERVED** — behavior or data present in this repository.
- **CUSTOMER REQUIREMENT** — stated in `docs/customer-requirements.pdf`.
- **BUSINESS ASSUMPTION** — a reasonable reading that the PDF and the code do not settle.
- **FUTURE IDEA** — something nearby that this factory did not ask for. Do not build it as part of making Sindean production-ready.

---

## What the factory makes

**CUSTOMER REQUIREMENT.** Sindean manufactures WPC doors. It imports empty doors, frames, architraves, locks, rubber, and hinges, and finishes a door that is ready to install: door + frame + architrave + lock + hinges + rubber.

**FACT OBSERVED.** The software’s product and work-order data can store a door count, colors, dimensions, and hardware JSON. Inventory categories and BOM rows exist. Nothing in the approval path explodes “one finished door” into those six components.

**BUSINESS ASSUMPTION.** A material issue for this factory is a pick list of those components, scaled by the doors on the order, including architrave and frame sizes that are not the same as the door leaf size. The PDF’s worked example lists doors, architraves, locks, hinges, and rubber length. The digits in the extracted text are not reliable because of right-to-left extraction, so the example’s quantities should be re-read from the original PDF page.

---

## Who works here

**CUSTOMER REQUIREMENT.** Seven operational parties: Admin (who is also the accountant), Stock Manager, Sales Coordinator, Sales Person, Production Manager, five production teams, and the Customer. Admin and the coordinator create customer accounts. The customer does not.

**FACT OBSERVED.** The server has four login types: one shared admin password, a retail user, a distributor company, and a supplier. Production “teams” are line ids on a work order. The company portal accepts any email that contains `@` and never calls the server.

**BUSINESS ASSUMPTION.** Distributors in the software are not the sales people in the PDF. A distributor is an outside company with its own password. A sales person is a Sindean employee who must not see colleagues’ orders.

**FUTURE IDEA.** A general role-permission product, tenant-specific roles, or a marketplace of factories. This factory needs the seven named parties on the system it already has.

---

## One order

**CUSTOMER REQUIREMENT.** One number follows the order from quotation through final delivery.

**FACT OBSERVED.** Creating a distributor order allocates `SND-{year}-D{random}`. Confirming it inserts door rows whose id is what the admin workflow prints as `SND-{padded id}`. Work orders have their own `wo_number`. Tax invoices have `SIND-{year}-{counter}`. The link from door row to distributor order is the prefix `DIST_ORDER_ID:` inside `notes`. The working tree adds `work_orders.order_id`, which is a real foreign key, and leaves the notes prefix in place.

**BUSINESS ASSUMPTION.** The factory will speak one number on the phone, on the cutting sticker, and on the packing sticker. That number has to be the same field, not a display alias computed differently on each screen.

---

## Sales desk

**CUSTOMER REQUIREMENT.** The coordinator sits at the factory and enters customers who walk in: door groups, a measurement per door, photos of the original measurements, and an advance payment. Sales people visit sites, write measurements on paper, and enter them later. Their orders pass the coordinator before Admin. They can change an order until manufacturing starts. They can ask whether a color exists and must receive YES or NO.

**FACT OBSERVED.** A public mutation inserts a door order with a client-supplied price. Distributor orders can carry line items and an Excel parse that calls an LLM. Color availability on the workflow and job-order screens is a hardcoded available flag, and some of those screens show quantities.

**BUSINESS ASSUMPTION.** “Manufacturing has started” is the moment the sales person loses edit rights. The PDF does not define that moment as approval, material issue, or the first team’s Start. That definition changes whether a wrong measurement can still be corrected after stock has moved.

**FUTURE IDEA.** A customer-facing configurator as the way orders are born. The PDF forbids the customer from creating the order.

---

## Inventory

**CUSTOMER REQUIREMENT.** Deduct the full material set once, at the moment Admin approves, and never again as each team finishes. Then create a material issue for the stock manager. The stock manager picks and carries the materials to the teams. That carry is not a button. Teams do not operate the storeroom. The stock manager also receives supplier deliveries and watches shortages.

**FACT OBSERVED.** Approval updates a status column. The work-order wizard then subtracts quantities in browser `localStorage`. A database procedure can consume stock and clamp a line to whatever is on hand, and the client does not call it. There is no reserved quantity. Purchase-order “delivered” does not receive stock. Inventory transactions that do go through the database store the balance before and after.

**BUSINESS ASSUMPTION.** The factory accepts that on-hand falls at approval even though the sheets are still in the rack until the stock manager picks them. The system’s job is the ledger and the pick list, not the physical proof of handoff.

**FUTURE IDEA.** Backflushing per team, reservation at quotation, and a warehouse location hierarchy. Those contradict the written rule if they are added as the primary deduction.

---

## The five teams

**CUSTOMER REQUIREMENT.** Laminating applies the color to the raw door. Cutting cuts each door to the customer’s size and prints a temporary sticker with order number, door number, and size only. Auto Line applies edge banding and cuts the lock seat. Frame & Architrave builds frames and architraves on a path that does not wait for the door path, using frame sizes and architrave sizes and the chosen color. Packing receives both paths, numbers doors the way the customer numbered them, prints the final sticker, and is the last production step.

The same document says the five teams work fully in parallel and any team may start at any time, and that Packing is the last stage. Both sentences are in the PDF. They are not yet one rule.

**FACT OBSERVED.** The application’s five departments are Door Line, Frame Line, Accessories, QC, and Packing. Delivery-date math takes the slowest line, which is parallel arithmetic. The wizard’s dates overlap the door and the frame and place QC after the door block. Progress is a quantity on a department task. There is no Laminating, Cutting, or Auto Line name in the application.

**BUSINESS ASSUMPTION.** Door Line was an attempt to collapse Laminating, Cutting, and Auto Line. Frame Line was an attempt to represent frames. Accessories and a QC department were added from a different process than the PDF. That is an inference from the names, not something the code comments state.

**FUTURE IDEA.** A generic routing engine where each product has its own operation graph. This factory has one known pair of paths and one packing step.

---

## Quality

**CUSTOMER REQUIREMENT.** The Production Manager watches every team in person all day. That watching is not a system stage. The only formal QC is at Packing. A defect goes back to the responsible team as Rework with a reason. A good order needs a manual QC Passed action before the customer is told it is ready.

**FACT OBSERVED.** The workflow board has incoming QC and final QC. Inspections have types `incoming`, `final`, and `po_matching`. QC is also a department beside packing. Fail does not assign a team. Pass does not unlock delivery.

**BUSINESS ASSUMPTION.** Informal floor checks will keep happening on paper or verbally. The system should not grow a QC stage per team just because the manager looks at the work.

**FUTURE IDEA.** In-process QC at Laminating, Cutting, and Auto Line as mandatory gates. The PDF says not to do that.

---

## Money and handover to the customer

**CUSTOMER REQUIREMENT.** Admin, acting as accountant, confirms money that sales people have collected. After manufacturing is finished and the full amount is paid, the coordinator issues a commercial release. The Production Manager delivers all of the order or part of it, and records date, quantity, photos, and notes. The customer gets a WhatsApp when the order is ready.

**FACT OBSERVED.** Door payment status can be edited by itself. Distributor payments default to confirmed and recompute a distributor order balance. Packing can set paid amount equal to total value. Workflow delivery does not read the balance. WhatsApp is a link the admin clicks. Invoice creation runs when door status becomes `confirmed`, which is earlier than delivery and earlier than QC.

**BUSINESS ASSUMPTION.** The material issue and the commercial release are different documents. Using one “release” for both will deduct stock at the wrong time or hold materials until the customer has paid in full.

**FUTURE IDEA.** A full accounts-receivable suite, dunning, and multi-currency. The factory asked for advance payment, confirmation of cash collected, a paid check before release, and delivery records.

---

## The customer’s phone

**CUSTOMER REQUIREMENT.** Mobile first. Track the live stage. Ask color YES/NO. Complain, with photos. See own history. Do not create orders. WhatsApp when ready.

**FACT OBSERVED.** A logged-in user can list door orders stored under the same email. Anyone who knows the phone or email can list those orders, including price, through `trackOrder`. The customer complaint API discards images. Retail order create is public.

**BUSINESS ASSUMPTION.** “Current production progress” means the team stages (laminating, cutting, and the rest), not the 15-stage distributor board (`po_review`, `sample_approval`, `po_matching`, and so on).

---

## Purchasing

**CUSTOMER REQUIREMENT.** The stock manager receives raw materials and records them. The PDF that was extracted does not describe an RFQ auction.

**FACT OBSERVED.** A full RFQ, quote, award, and purchase-order path exists, and most of its mutations are public. Marking a PO delivered stores a timestamp.

**BUSINESS ASSUMPTION.** The factory does buy those imported materials from suppliers. Whether this portal is how they will buy, or whether they only need a receipt into inventory, is unanswered.

**FUTURE IDEA.** Supplier scorecards and automated reorder. Not required to deduct stock on approval.

---

## Tax invoices

**FACT OBSERVED.** The app can number an invoice, build UBL, build a TLV QR, chain a previous hash, and POST to the ZATCA developer portal or production host when a CSID is saved. The signature container is empty. Tests cover the TLV helper and local arithmetic. The default seller VAT is the public sample `300000000000003`.

**CUSTOMER REQUIREMENT.** The PDF does not specify ZATCA. Admin is the accountant, so invoicing sits with Admin. Saudi e-invoicing is an external obligation, not a sentence in this PDF.

**BUSINESS ASSUMPTION.** If the factory issues tax invoices from this system, Phase 2 signing and a real CSID are part of go-live. If an accountant issues invoices elsewhere, the auto-invoice on `confirmed` should not be treated as a legal invoice.

**FUTURE IDEA.** Multi-company tax entities and a generic e-invoicing adapter. Out of scope for this factory’s first cut.

---

## What the current code is good at

**FACT OBSERVED.** These parts are real and worth keeping while the factory path is completed:

- Admin, user, distributor, and supplier cookies are httpOnly, with Secure and SameSite in production.
- Distributor order lists are filtered by the session’s distributor id.
- Inventory movements that use the database router store the quantity and the balance before and after.
- Zod checks are widespread on mutation inputs.
- Rate limits exist on `/api` and on the auth routers.
- Upload checks image type and size.
- Work orders can already store per-door size, direction, and hardware, separate from order-level progress.
- Priority `urgent` is already a stored field.
- The capacity estimate already thinks in parallel lines (the slowest line sets the date), which is useful once the line names match the factory.

**FUTURE IDEA.** Replacing those pieces because a cleaner architecture exists on paper. The gap is the factory process, not the choice of tRPC or MySQL.
