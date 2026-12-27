---
title: Replay manual operating evidence by effective and recorded dates
status: Proposed
---

# AD-0086 · Replay owner reports without backdating evidence

- Human decision owner: Project maintainer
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
