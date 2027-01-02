---
title: Keep reported cash spending separate from labor capacity
status: Accepted
---

# AD-0093 · Compare invoice spending with operating outcomes

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 5a43db4b0a94101672d75246252ef466ce0dd1f6
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: AD-0110 adds local storage for spending records.
- Delivery status: Proposed for #118
- Dependencies: AD-0085 and money arithmetic from AD-0011

## First Implementation Slice

Allow a site to include optional cash records with each correction of its
invoice totals. Use actual payroll or contractor payments, usage charges,
licensing and other operating expense for the same eligible population.
Record the incremental implementation investment once in the later period.
Accept explicit zero and distinguish it from unknown. Supplied figures and
the reviewed allocation basis remain assertions.

Use the latest revision of both periods, with complete operational evidence,
matching volume per site, a single currency, distinct allocation references
and reviewed costs. Exclude the comparison site. Subtract later spend from
earlier spend, then subtract implementation once. Divide this net change
by positive implementation spend for a descriptive single-period ratio.
Do not annualize or monetize hours freed. Suppress the ratio when scope or
inputs are uncertain. Preserve quality warnings independently.

This preview adds no storage, pricing assumptions or external connections.
Do not treat the ratio as verified savings or a causal estimate.

## Validation

Cover incomplete and superseded records, duplicate allocations, zero
investment, mixed currencies, volume shifts, offsetting costs, exact
money arithmetic, operating regressions, and keyboard and narrow layouts.
