# WH-RB-003 Cycle Count Variance Reconciliation Runbook

**Document** WH-RB-003 | **Owner** Warehouse Manager | **Version** 2.4 | **Effective** 2026-01-12

## Purpose

Investigate a cycle count discrepancy against recent inventory transactions and open warehouse work before the stock record is adjusted.

## Scope

Applies to counting journals in Dynamics 365 Warehouse Management whose variance value is above the posting threshold.

## Roles

| Role | Responsibility |
| --- | --- |
| Inventory Controller | Records the variance and prepares the adjustment. |
| Warehouse Supervisor | Investigates the root cause on the floor. |
| Cost Accountant | Confirms the value of the adjustment. |
| Warehouse Manager | Approves the adjustment. |

## Procedure

Run these steps in order. The example payload after the steps shows what the first step attaches.

1. Inventory Controller records the cycle count variance and attaches the count sheet payload.
2. Inventory Controller reads the on-hand quantity, the open warehouse work and the recent transactions for the location in Dynamics 365 Warehouse Management.
3. Inventory Controller calculates the variance value and checks the location for open work that conflicts with an adjustment.
4. Decision: Confirm whether the location is clear of open work so that the reconciliation can continue.
5. Warehouse Supervisor investigates the root cause, such as a mis-pick, a late put-away or a unit of measure error.
6. Warehouse Manager and Cost Accountant approve the adjustment value.
7. Inventory Controller prepares the inventory adjustment journal draft in Dynamics 365 Warehouse Management.
8. Inventory Controller orders a recount and holds the adjustment when the location is not clear.

Example payload for step 1:

```json
{
  "journal": "CNT-004512",
  "location": "A-12-03",
  "item": "FG-1180",
  "countedQuantity": 118,
  "bookQuantity": 124
}
```

## Controls

Nobody adjusts stock for a location that still has open work. Adjustments above USD 5,000.00 need the Cost Accountant.

## Exceptions

A variance on lot-controlled items goes to Quality before any adjustment.

## Records

Keep the count sheet, the investigation notes and the approved adjustment.

## Related documents

WH-RB-007 Recount Procedure. WH-POL-002 Inventory Accuracy.
