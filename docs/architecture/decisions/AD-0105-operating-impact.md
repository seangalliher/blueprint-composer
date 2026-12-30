---
title: Pin retrospective impact reviews to operating reports
status: Proposed
---

# AD-0105 · Impact from operating history

- Human decision owner: Project maintainer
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

## Validation

Exercise stale or interrupted coverage, unknowns, conflicting saves,
different companies, evidence replay, corrections and accessible layout.
