---
title: Keep reported cash spending separate from labor capacity
status: Proposed
---

# AD-0093 · Compare invoice spending with operating outcomes

- Human decision owner: Project maintainer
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
