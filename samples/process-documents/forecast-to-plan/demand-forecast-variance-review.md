# DP-CHK-008 Demand Forecast Variance Checklist

**Document** DP-CHK-008 | **Owner** Demand Planning Manager | **Version** 1.3 | **Effective** 2026-02-02

## Purpose

Check an abnormal forecast swing against shipment history and planning coverage before anyone overrides the statistical forecast.

## Scope

Applies to forecast variance alerts raised in Dynamics 365 Supply Chain Management demand planning for items with a variance above 25 percent.

## Roles

| Role | Responsibility |
| --- | --- |
| Demand Planner | Works the alert and prepares the draft. |
| Sales Operations Lead | Explains the commercial drivers. |
| Supply Planner | Confirms safety stock and coverage. |
| Planning Manager | Approves any override. |

## Procedure

- [ ] Demand Planner opens the forecast variance alert and records the item, the site and the forecast period.
- [ ] Demand Planner reads the forecast lines, the twelve-month shipment history and the safety stock settings in Dynamics 365 Supply Chain Management.
- [ ] Demand Planner checks that the variance and the coverage days stay inside the planning bounds.
- [ ] Decision: Confirm whether the forecast evidence is complete and the history covers the full period.
- [ ] Sales Operations Lead explains the commercial drivers behind the swing and the risk if the forecast is wrong.
- [ ] Supply Planner confirms the safety stock and the master planning coverage for the item.
- [ ] Planning Manager approves or rejects the forecast override.
- [ ] Demand Planner prepares the consensus forecast draft in Dynamics 365 Supply Chain Management.
- [ ] Demand Planner keeps the baseline forecast unchanged when the override is rejected or the evidence is incomplete.

## Controls

Overrides above 40 percent of the baseline need the Vice President of Supply Chain. Planners cannot approve their own overrides.

## Exceptions

New product introductions use DP-CHK-012 because they have no history.

## Records

Keep the alert, the evidence snapshot and the override decision.

## Related documents

DP-CHK-012 New Product Forecast Checklist. DP-POL-001 Forecast Governance.
