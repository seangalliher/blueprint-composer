# AR-SOP-009 Sales Order Credit Hold Release

**Document** AR-SOP-009 | **Owner** Credit Manager | **Version** 3.0 | **Effective** 2026-01-05

## Purpose

Decide whether a sales order that stopped on credit hold can be released, using the customer aging, the open payments and the credit limit.

## Scope

Applies to sales orders placed on hold by the credit limit check in Dynamics 365. Prepayment orders and orders for customers under legal hold are out of scope.

## Roles

| Role | Responsibility |
| --- | --- |
| Order Desk Agent | Logs the hold and keeps the customer informed. |
| Credit Analyst | Reviews the aging, the payments and the credit limit. |
| Sales Representative | Provides the commercial context. |
| Credit Manager | Decides whether the hold is released. |

## Procedure

1. Order Desk Agent logs the credit hold request with the sales order number and the customer account.
2. Credit Analyst reads the customer aging balance, the credit limit and the open payments in Dynamics 365 Finance.
3. Credit Analyst checks the overdue balance against the release thresholds and the manager override authority.
4. Decision: Confirm whether the order is eligible for release consideration.
5. Credit Analyst assesses the credit exposure and the payment history of the last twelve months.
6. Sales Representative drafts an internal status note that explains the commercial impact of holding the order.
7. Credit Manager approves or rejects the release of the credit hold.
8. Credit Analyst prepares the credit hold release draft in Dynamics 365 Supply Chain Management for the approved order.
9. Credit Manager keeps the hold in place and escalates to the Finance Director when the order is not eligible.

## Controls

Only the Credit Manager can release a hold above the analyst override limit. Nobody releases a hold on an order that they entered themselves.

## Exceptions

Orders for customers in a legal dispute stay on hold until Legal confirms. Strategic accounts follow the executive release path in AR-POL-004.

## Records

Keep the aging snapshot, the payment history and the manager decision.

## Related documents

AR-POL-004 Executive Credit Release. AR-SOP-011 Customer Credit Limit Changes.
