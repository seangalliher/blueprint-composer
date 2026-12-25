---
title: Immediate invoice policy checks
status: Proposed
---

# AD-0052 · Run invoice examples before saving

- Human decision owner: Project maintainer
- Delivery status: Local invoice policy simulation
- Dependencies: [AD-0051](AD-0051-implementation-progress.md)

## First Implementation Slice

Use the supplied-data invoice rehearsal to compare a source price limit with
a proposed limit. Recompute on each edit without persisting temporary values.
Show changes separately from broken controls. The illustrated USD line limit
remains $100. Test quantity and prior posting precedence regardless of price.
Withhold a comparison when the source is stale, incomplete or unsupported.

Only the existing 1% and 2% workflow definitions can use this path in Studio.
A hypothetical percentage in a company plan must never change the generated
workflow. No external calls, model entitlement, ERP evidence or approval
can be inferred from these checks.

## Validation

Check both boundaries, decimal precision, edits, undo, missing inputs, stale
plans and unchanged controls. Exercise the guide and company editor offline.
