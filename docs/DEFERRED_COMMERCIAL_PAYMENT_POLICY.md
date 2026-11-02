# Deferred commercial payment policy

This is a product-owner decision. It is not implemented.

## Recommended policy

- A commercial accepted total may be established before final approval.
- A confirmed order-linked payment may be recorded only after commercial approval succeeds and the order has a valid published BOM rule-set binding.
- Money received before that point needs a separate, auditable unallocated-deposit workflow. It must not be stored as a confirmed payment on an order that can still be rejected or that has no BOM binding.

## Current behavior

`setOrderAcceptedTotal` can set `accepted_total_minor` on a lifecycle order before approval, while material state is still `not_started`. The value is immutable after it is set.

`recordConfirmedPayment` accepts a payment on any lifecycle order that is not rejected or cancelled. Draft, coordinator review, and admin review are allowed. The payment row is append-only. Rejecting the order does not remove it.

BOM readiness is checked only when approval runs. A payment can therefore be confirmed before anyone has proven that a published BOM version can be bound.

## Impact if the recommended policy is adopted

- Sales coordinators could still set the accepted total during review.
- They could no longer record a confirmed payment on a draft or in-review order. The current test "lets a sales coordinator append a positive payment before approval" in `server/advance-payment.test.ts` would have to change.
- Orders that already have confirmed payments and are later rejected would remain a historical exception. Those payment rows cannot be edited or deleted.
- Reservation and material release already require an approved order, a snapshot, and payment evidence. They would keep working for orders approved under the new rule.
- Orders approved before a binding existed, and payments already stored on unapproved orders, need an explicit migration or waiver. This batch does not add one.
- A pre-approval receipt would need a new deposit record that is not `order_payments`, plus a later allocation step after approval and BOM binding.

## Not in this batch

No change was made to `advance.recordPayment`, `advance.setAcceptedTotal`, payment roles, or the immutable money ledger.
