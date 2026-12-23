# ENG-WI-004 Engineering Change Order Impact Review

**Document** ENG-WI-004 | **Owner** Engineering Manager | **Version** 2.0 | **Effective** 2026-01-20

## Purpose

Check what an engineering change order does to bills of materials, open production and stock before the change is released.

## Scope

Applies to engineering change orders that alter a released bill of materials or route in Dynamics 365 Supply Chain Management.

## Roles

| Role | Responsibility |
| --- | --- |
| Design Engineer | Submits the change and prepares the release. |
| Production Planner | Reads the production and stock impact. |
| Manufacturing Engineer | Explains the effect on bills of materials and routes. |
| Engineering Manager | Approves the release with the Operations Manager. |

## Procedure

The Design Engineer submits the engineering change order with the affected products and the reason for the change. The Production Planner reads the active bills of materials, the open production orders and the on-hand stock for the affected products in Dynamics 365 Supply Chain Management. The Production Planner calculates the inventory exposure of the old components and checks the cutover date against open production.

The Production Planner confirms whether the impact data is complete and limited to the products named in the change. The Manufacturing Engineer explains how the change affects the bill of materials, the routes and the cutover. The Engineering Manager and the Operations Manager approve the release of the change.

The Design Engineer prepares the change release draft in Dynamics 365 Supply Chain Management once both approvals are recorded. When the data is incomplete, the Design Engineer holds the change and revises it with the Manufacturing Engineer.

## Controls

No change is released while production orders that use the old bill of materials are in progress unless the Operations Manager agrees. The Design Engineer cannot approve their own change.

## Exceptions

Emergency safety changes follow ENG-WI-009 and are reviewed after release.

## Records

Keep the change order, the impact calculation and both approvals.

## Related documents

ENG-WI-009 Emergency Safety Changes. ENG-POL-002 Change Control.
