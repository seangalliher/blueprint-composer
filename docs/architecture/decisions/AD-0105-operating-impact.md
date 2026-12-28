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

## Validation

Exercise stale or interrupted coverage, unknowns, conflicting saves,
different companies, evidence replay, corrections and accessible layout.
