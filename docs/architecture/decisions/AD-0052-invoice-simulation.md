---
title: Immediate invoice policy checks
status: Accepted
---

# AD-0052 · Run invoice examples before saving

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 0674af44092faa3db388bbacd74c07f0fe91ea1e
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Only the 1% and 2% invoice workflows can reach Studio this way. This limit covers the first slice, not the direction in AD-0124.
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
