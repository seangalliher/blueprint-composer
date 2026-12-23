# FS-WI-010 Critical Work Order Parts and SLA Dispatch

**Document** FS-WI-010 | **Owner** Field Service Director | **Version** 1.5 | **Effective** 2026-02-09

## Purpose

Decide how to dispatch a technician to a critical work order by checking part availability, service entitlement and the SLA clock.

## Scope

Applies to priority 1 work orders for customers with an active service agreement in Dynamics 365 Supply Chain Management.

## Roles

| Role | Responsibility |
| --- | --- |
| Service Coordinator | Logs the work order and escalates exceptions. |
| Dispatcher | Checks entitlement and parts, and books the technician. |
| Parts Planner | Compares sourcing options for the parts. |
| Service Manager | Approves the parts plan. |

## Procedure

The Service Coordinator logs the critical work order with the customer, the asset and the SLA start time. The Dispatcher reads the service entitlement, the van stock and the warehouse stock in Dynamics 365 Supply Chain Management. The Dispatcher checks that the entitlement covers the work and that the parts are available within the SLA window.

The Dispatcher confirms whether the entitlement and the part availability are verified. The Parts Planner compares the dispatch options and the parts sourcing options and recommends one. The Service Manager approves the parts plan before the technician is booked.

The Dispatcher prepares the parts allocation draft for the work order in Dynamics 365 Supply Chain Management. If the order is not covered or the part is out of stock, the Service Coordinator escalates to the Service Manager.

## Controls

A technician is never booked before the Service Manager approves the plan. Parts are never taken from another technician van without the owner agreeing.

## Exceptions

Orders for life-safety equipment follow FS-WI-002 and are dispatched first.

## Records

Keep the work order, the options compared and the approved plan.

## Related documents

FS-WI-002 Life-Safety Equipment. FS-POL-001 Service Level Agreements.
