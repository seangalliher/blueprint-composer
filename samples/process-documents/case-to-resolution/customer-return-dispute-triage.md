# CS-SOP-017 Customer Billing and Return Dispute Triage

**Document** CS-SOP-017 | **Owner** Customer Service Manager | **Version** 2.3 | **Effective** 2026-01-22

## Purpose

Resolve a customer billing dispute using the sales invoice, the packing slip and the return authorization, and issue a credit only when the evidence supports it.

## Scope

Applies to disputes about invoiced quantity, price or returned goods. Disputes about tax or payment application are handled by AR-SOP-015.

## Roles

| Role | Responsibility |
| --- | --- |
| Customer Service Agent | Logs the dispute and keeps the customer informed. |
| Warehouse Clerk | Confirms what came back on the return receipt. |
| AR Specialist | Verifies the evidence and prepares the credit. |
| AR Manager | Approves credits above the agent authority limit. |

## Procedure

1. Customer Service Agent logs the dispute with the invoice number, the disputed amount and the reason the customer gives.
2. Customer Service Agent reads the sales invoice, the packing slip and the return merchandise authorization in Dynamics 365 Supply Chain Management.
3. Warehouse Clerk confirms the quantity that came back against the return receipt.
4. AR Specialist verifies the evidence and checks that no credit note already covers the same lines.
5. Decision: Confirm whether the dispute evidence is complete and no duplicate credit exists.
6. AR Specialist summarizes the root cause, such as a shipping shortage, a pricing error or a late return.
7. AR Manager approves the credit proposal when the amount is above the agent authority limit.
8. AR Specialist prepares the credit note draft in Dynamics 365 Finance.
9. Customer Service Agent escalates the dispute to the AR Manager when the evidence is still incomplete after three working days.

## Controls

No credit is issued without a packing slip or a return receipt that supports it. The AR Specialist who prepares a credit cannot approve it.

## Exceptions

Disputes about tax follow AR-SOP-015. Credits for customers on legal hold need written approval from Legal.

## Records

Keep the dispute log, the evidence copies and the credit decision.

## Related documents

AR-SOP-015 Tax and Payment Disputes. CS-POL-004 Customer Credits.
