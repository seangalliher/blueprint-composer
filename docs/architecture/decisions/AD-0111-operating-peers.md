---
title: Compare operating reviews across sites
status: Accepted
---

# AD-0111 · Site comparisons for operating reviews

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob bc935669f0b0608aee5942e1e676dceba9902a0a
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #118
- Dependencies: AD-0093, AD-0105, AD-0110

## First Implementation Slice

Let an owner explicitly examine local reviews across the workspace for
the same reporting windows and population. Require the same process or
matching process names with owner confirmation. Select a subset of sites
with distinct case populations. Sum counts and effort before computing
ratios. Preserve each site's own thresholds and surface local regressions.
Never average site percentages or infer a portfolio target.

Optionally compare against one separately selected site with stable
reported design and controls. Require owner confirmation of comparable
case mix, exposure, definitions and absence of overlapping changes.
Keep this read-only analysis outside the decision record and exports.
A difference of changes describes an association only.

## Validation

Check supersession, historical cutoffs, mismatched windows, distinct
populations, uneven volumes, missing values, changing controls, a delayed
adoption, duplicate inclusion, local regressions and keyboard access.

## Test the effect of a change in site volumes

Where site shares change, offer a sensitivity check alongside the reported
totals. Apply each site's follow-up minutes and reopening rate to its share
of baseline cases. Compare the observed and fixed-share trends against the
same baseline. Flag opposite directions separately for time and reopening.
Use complete, aligned group members only and exclude the reference. Repeat
within each company. A different mix of cases inside a site remains unknown.

Use this explanation in local invoice comparisons and operating reviews,
including adoption-aligned windows. It never replaces observed performance,
a threshold breach, a decision, a cash figure or the reference calculation.
