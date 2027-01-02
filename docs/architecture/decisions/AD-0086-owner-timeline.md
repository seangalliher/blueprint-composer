---
title: Replay manual operating evidence by effective and recorded dates
status: Accepted
---

# AD-0086 · Replay owner reports without backdating evidence

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 7f9a985efaaa98cec2954f72056779389279fba8
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: The timeline covers owner reports for one company. This limit covers the first slice, not the direction in AD-0124. #141 tracks history for the whole enterprise.
- Delivery status: Proposed first manual evidence view for #141
- Dependencies: AD-0042 and the existing company operating report journal

## First Implementation Slice

Project the currently accessible reports for one company into an optional
read-only timeline. No storage migration. Preserve the existing inclusive
UTC day fields. The boundary after the last confirmed day marks a gap or
resumption of earlier evidence. It cannot prove work stopped.

Use the journal sequence (previous count) to resolve overlapping reports
within one company, process and normalized target. The recorded date limits
which rows participate before resolving precedence. Preserve historical
names and revisions. Never join by name or infer a historical portfolio
from present plans. Keep this view separate from the current design and
all-company coverage. A later cross-object event store and migration need
a separate decision.

## Validation

Replay late and overlapping reports in different input orders, at equal
timestamps, across leap days and filtered scopes. Compare coverage at two
dates. Exercise keyboard navigation, missing evidence and switching back
to the existing plan comparison without modifying the journal.
