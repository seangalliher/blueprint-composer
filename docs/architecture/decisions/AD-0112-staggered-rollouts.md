---
title: Align operating reviews by days since adoption
status: Accepted
---

# AD-0112 · Staggered rollouts

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 4ab3bfcd6488855f28bfe52e9f213c1ba6db86e4
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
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

## Planned waves in operating history (#141)

Show the sites of one process in one company as of the selected recording
cutoff. Group by planned adoption date, without inferring a shared project.
A plan must remain visible before a review exists. Show adoption only from
a matching eligible follow-up to the pinned report. Withhold conflicting
dates. A missed measurement date says nothing about whether a site went
live. Keep excluded evidence separate and do not pool site results.
This is a read-only projection of existing local plans and owner reports.

## Validation

Test delayed adoption, partial rollout, changed sources, date offsets,
historical visibility, missing dates, comparison mode switches, local
regressions and access by keyboard on a disposable workspace.
