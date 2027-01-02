---
title: Replay enterprise design relationships and company names
status: Accepted
---

# AD-0101 · Enterprise structure history

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob f921ae8595e57b0f857cb7824551c674d4972f59
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: History should still show a company that has been sold or closed. #141 tracks this.
- Delivery status: Proposed for #141
- Dependencies: Local directory, ownership_history and AD-0086

## Tracing a draft

Keep the original company ID and optional reason in local history, separate
from the current structure. Only show them when the source and saved design
are fully visible. Resolve the company name at the source revision. Compare
the exact source version, even for same-day corrections. This is a starting
point chosen by the editor, not proof of approval or an automatic rollback.

## First Implementation Slice

Company structure gains a read-only History view. Keep one optional
metadata row per new structure revision with the UTC save time and
labels as recorded. Capture company name and qualifier changes in a
separate local journal. Both writes share the corresponding save
transaction. No historical rows are fabricated at upgrade. Company
names are known on save, without an inferred legal effective date.
The first relationship is a design record, not proof of acquisition.

Allow comparison of two effective dates or exact revisions, including
same-day corrections. Apply the evidence cutoff before choosing either
revision. Exclude undated legacy evidence under an explicit cutoff.
Preserve version order as the tie breaker. An unknown earlier state is
not an empty baseline. Only compare relationships when both endpoints
remain in the current local directory. Omit inaccessible profile records.
Read only the selected structure snapshots. Keep this local history out
of portable blueprints. No connected tenant authorization is implied.

## Start a new structure draft

In History, explicitly select one company and a past revision. Compare
the direct owners and responsibilities assigned to that company with
the latest structure, using current company identities. Require a complete
directory and an unfiltered recording date. Keep unrelated relationships
and keep current assignments if the older record lacks assignment evidence.
Do not infer an empty company from a missing participant. Reject cycles,
identifier collisions and stale base revisions. This action only stages
editor inputs. A separate save appends a dated structure with the source
revision as design provenance. Later edits can differ from that source.
Do not reuse past approvals, authorizations, goals, deployments or results.

## Validation

Exercise a partial acquisition, a shared service, a same-day correction,
a renamed company, a restricted directory, unknown legacy metadata,
restart, keyboard and narrow viewport. Confirm the original directory
and active design are unchanged by inspection.
