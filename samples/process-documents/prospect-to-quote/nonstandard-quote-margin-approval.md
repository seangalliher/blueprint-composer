# SL-GATE-005 Non-Standard Quote Margin and Discount Approval

**Document** SL-GATE-005 | **Owner** Deal Desk Manager | **Version** 3.1 | **Effective** 2026-01-30

## Purpose

Check the margin of a discounted sales quotation against item cost, freight and the discount bands before the deal desk approves it.

## Scope

Applies to quotations in Dynamics 365 Supply Chain Management that carry a discount above 15 percent or terms outside the price list.

## Roles

| Role | Responsibility |
| --- | --- |
| Sales Representative | Submits the quote and talks to the customer. |
| Deal Desk Analyst | Checks cost, margin and the discount tier. |
| Finance Business Partner | Confirms the margin and the payment terms. |
| Deal Desk Manager | Approves the quote. |

## Procedure

| # | Role | Action | System |
| --- | --- | --- | --- |
| 1 | Sales Representative | Submits the non-standard quote with the customer, the discount and the requested terms. |  |
| 2 | Deal Desk Analyst | Reads the item costs, the trade agreements and the payment terms of the quote. | Dynamics 365 Supply Chain Management |
| 3 | Deal Desk Analyst | Computes the landed margin with freight and finds the approval tier for the discount. |  |
| 4 | Deal Desk Analyst | Decision: Confirm whether the pricing inputs are complete. |  |
| 5 | Deal Desk Analyst | Prepares the deal desk margin brief with the margin, the discount tier and the risks. |  |
| 6 | Deal Desk Manager | Approves the quote together with the Finance Business Partner. |  |
| 7 | Sales Representative | Prepares the quote approval update draft. | Dynamics 365 Supply Chain Management |
| 8 | Sales Representative | Returns the quote for repricing when the margin is below the floor. |  |

## Controls

Quotes with a margin below the floor need the Finance Business Partner. The Sales Representative cannot approve their own quote.

## Exceptions

Government contracts follow SL-GATE-009 and have fixed discount bands.

## Records

Keep the quote, the margin brief and the approval.

## Related documents

SL-GATE-009 Government Contracts. SL-POL-003 Discount Authority.
