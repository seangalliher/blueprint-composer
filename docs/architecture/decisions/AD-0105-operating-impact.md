---
title: Pin retrospective impact reviews to operating reports
status: Accepted
---

# AD-0105 · Impact from operating history

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob cd1d9cf8e7ff2901690875bb0432ac7e0a6abf2b
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #118 and #141
- Dependencies: AD-0104 and saved operating reports

## First Implementation Slice

Compare equal windows ending on two selected operating days for one
company, process and reported site. Verify both historical designs and
every day of coverage when saving. A reporting change does not establish
a deployment. Never infer activation, company savings or causation.

Append local reviews with the exact reports, baseline, measurement rules,
source, follow-up, owner decision and next review date. Require an unchanged
series baseline for later measurements. Keep earlier decisions visible when
reports are superseded. Use the reporting cutoff on reads and reject historical
cutoffs on writes. Keep these local records outside shared exports.

Optional supporting versions belong to the dated owner report. Retain
its source reference with each period. Show these labels as reported,
without inferring run history or matching them to today's inventory by
name. Keep references and labels local. A missing version remains unknown.
Allow a reviewer to trace the confirmed group totals to each included
site's numerator, denominator and supporting evidence.

The source coverage date is the last UTC day represented by the totals.
It is separate from the date the owner saved the report. Reject dates past
the reporting cutoff and baselines known to end early. Keep incomplete
follow-ups as evidence without deriving impact. Missing dates remain
unknown, preserving the interpretation of earlier reviews.

Store a company label, company revision and explicit measure definitions
from the server with each new prospective plan. The planned process,
blueprint and site come from the checked report. Keep one baseline per
site, allowing distinct rollout schedules. Never substitute today's rules
for an earlier plan missing definitions. A linked company result pins its
objective and target. Unlinked plans remain visibly unlinked.

Project only categorical report differences into goal history. Compare
component names and versions only if both reports supply them. Different
operating reports alone do not establish a changed implementation.

## Validation

Exercise stale or interrupted coverage, unknowns, conflicting saves,
different companies, evidence replay, corrections and accessible layout.
