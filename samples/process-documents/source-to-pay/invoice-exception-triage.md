# AP-SOP-014 Vendor Invoice Exception Triage

**Document** AP-SOP-014 | **Owner** Accounts Payable Manager | **Version** 2.1 | **Effective** 2026-01-15

## Purpose

Resolve vendor invoices that fail the three-way match in Dynamics 365 Finance so that valid invoices are paid on time and unsupported invoices are never paid.

## Scope

Applies to pending vendor invoices with a price variance, a quantity variance, a missing product receipt or a possible duplicate. It does not cover vendor bank changes, prepayments or intercompany invoices.

## Roles

| Role | Responsibility |
| --- | --- |
| AP Clerk | Works the exception queue and prepares the correction. |
| Buyer | Owns the purchase order terms and explains price differences. |
| Warehouse Receiver | Confirms what was physically received. |
| AP Manager | Approves any resolution above the variance tolerance. |

## Procedure

1. AP Clerk opens the exception from the pending vendor invoices list in Dynamics 365 Finance and records the variance type.
2. AP Clerk reads the purchase order lines and the product receipts that belong to the invoice in Dynamics 365 Supply Chain Management.
3. AP Clerk compares the vendor invoice number, the amount and the date with posted invoices to rule out a duplicate.
4. Decision: Confirm whether the invoice has a matching purchase order, a product receipt and no duplicate.
5. Buyer explains the price or quantity difference and recommends accepting, adjusting or rejecting the invoice.
6. AP Manager approves the recommended resolution when the variance is above the tolerance limit.
7. AP Clerk prepares the invoice correction draft and the resolution note in Dynamics 365 Finance.
8. AP Clerk escalates exceptions that stay unresolved after five working days and keeps the invoice on payment hold.

## Controls

The AP Clerk who prepares a correction cannot approve it. Payment stays on hold until the exception is closed. Every decision is recorded on the invoice with the name of the person who made it.

## Exceptions

Invoices for items on a framework agreement follow AP-SOP-021. If the vendor is on credit hold, the AP Manager decides the payment date.

## Records

Keep the exception record, the vendor correspondence and the approval history on the invoice.

## Related documents

AP-SOP-021 Framework Agreement Invoices. FIN-POL-003 Payment Terms and Holds.
