---
title: Align operating reviews by days since adoption
status: Proposed
---

# AD-0112 · Staggered rollouts

- Human decision owner: Project maintainer
- Delivery status: Proposed for #118
- Dependencies: AD-0108, AD-0111

## First Implementation Slice

Preserve the default calendar comparison and offer a separate comparison
by days since full adoption. Use reported adoption for a prospective plan.
For retrospective measurements allow an optional owner-supplied rollout
start, full adoption date and source. Pin that evidence with the first
review in the series. Retrospective reports cannot stand in for verified
deployment or a prospective baseline.

Exclude the entire transition from both windows. Compare equal lengths at
equal offsets before and after full adoption. Require the same process and
population checks as calendar comparisons. Reset choices on a mode change.
Keep unchanged references in the calendar comparison only. Show local
dates and adoption sources so owners can assess calendar differences.
Exclude a site from reference use when another reported rollout intersects
the period. Never infer rollout timing from scheduled dates or version
timestamps.

## Validation

Test delayed adoption, partial rollout, changed sources, date offsets,
historical visibility, missing dates, comparison mode switches, local
regressions and access by keyboard on a disposable workspace.
