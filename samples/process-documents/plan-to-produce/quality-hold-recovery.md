# QA-WI-012 Quality Hold Recovery

**Document** QA-WI-012 | **Owner** Quality Director | **Version** 1.0 | **Effective** 2026-02-20

## Purpose

Recover customer commitments when a batch is put on quality hold, without releasing product that is not safe and without spending outside the approved budget. The only action this procedure drafts is a transfer of cleared stock.

## Scope

Applies to finished goods batches placed on hold in Dynamics 365 Supply Chain Management after a failed inspection or a customer complaint.

## Roles

| Role | Responsibility |
| --- | --- |
| Quality Engineer | Records the incident and owns the evidence. |
| Demand Planner | Traces the commitments and applies the planning rules. |
| Procurement Buyer | Proposes recovery options and prepares transfers. |
| Finance Analyst | Explains the cost of each option. |
| Customer Service Lead | Tells the customer what will ship and when. |
| Quality Manager | Approves the plan together with the Finance Manager. |

## Procedure

When a batch goes on quality hold, the Quality Engineer records the incident and reads the held batch in Dynamics 365 Supply Chain Management. The Demand Planner then traces the customer commitments that depend on the held batch and reads the open demand and the replacement supply. Before any option is considered, the Quality Engineer confirms whether the evidence is complete and current.

The Procurement Buyer proposes recovery options: wait for the batch, transfer cleared stock from another warehouse, or buy from an approved supplier with an expedite. The Demand Planner applies the eligibility, allocation and budget rules and drops any option that breaks one of them. The Finance Analyst explains the service level and the cost of each remaining option.

The Customer Service Lead drafts the customer recovery brief that states what will ship and when. The Quality Manager and the Finance Manager approve the chosen plan before anything is created. When the approved plan is a transfer of cleared stock, the Procurement Buyer prepares a draft transfer request in Dynamics 365 Supply Chain Management.

If no allowed plan exists, or the approved plan is a wait or a supplier purchase that this document does not cover, the Quality Engineer stops, escalates to the Quality Director and changes nothing.

## Controls

Nobody releases held product to meet a promise date. Spend above the recovery budget needs the Finance Manager.

## Exceptions

Regulatory holds follow QA-WI-020 and are never recovered by transfer. A wait or a supplier purchase follows QA-WI-040 and is drafted there, not here.

## Records

Keep the incident record, the options considered and the approved plan.

## Related documents

QA-WI-020 Regulatory Holds. QA-WI-040 Supplier Expedite Recovery.
