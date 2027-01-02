---
title: Compare setup evidence with a selected owner review
status: Accepted
---

# AD-0088 · Investigate possible configuration drift

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob cedf039cfa88c13d34c0cf72f1f52ec68407ed9c
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed first review for #139
- Dependencies: AD-0082, AD-0087, company design history and the setup dependency graph

## First Implementation Slice

A reviewer explicitly selects a local owner-reviewed design for comparison.
Use only a saved revision from the same workspace company, exact legal
entity and environment. An observation cannot set a baseline. An owner
review is a local reference, never evidence of approval in Finance or of
an effective deployment. Keep the selection transient and reset it when
the target or saved version changes. No migration or connected operation.

Show the reviewed target, current design and recorded values for all setup
fields. Distinguish a proposed change, possible drift, evidence matching
the proposal and competing edits. Report conflicts, absent entries, missing
observations and evidence predating review separately. Manual entries
have UTC day precision. Ledger import time cannot date a source change.
Keep unverified and stale information visible without inferring deletion.
Use the existing graph to trace downstream processes and distinguish
linked steps from suggested ones.

## Validation

Exercise two saved revisions and unsaved edits, scope mismatches, partial
records, manual and ledger disagreement, older entries, a repeated check,
process ownership and navigation. No automatic rebaseline, exception
approval, remediation or ERP write.

## Ledger observation time (#139)

Keep the optional owner-reported UTC read instant separate from local import
time. Never infer a read from the paste time. An undated import remains useful
for manual comparison but cannot independently establish drift, alignment or
peer coverage. An independently dated manual entry can still support the same
value. Conflicts stay visible regardless of dates. Check dated reads against
the reviewed revision instant, and manual entries at their stated day precision.
An import must not contain a read later than its own timestamp. Do not retain
times across new pastes or target changes. Existing undated evidence stays intact.

## Record effective intent separately from design review (#139)

An owner review is a candidate. Only a deliberate record of an external
approval designates a local baseline. Scope it to company, legal entity
and environment. Append the approver, decision reference, UTC effective day,
recording instant, saved design, dependencies and prior decision number.
Do not collect credentials or imply the named approver signed in here.

Reject stale or duplicate changes, backdating before review or the prior
effective day, and future dates. Keep the current decision available past
the last thirty revisions. A new draft never designates itself. Apply the
later of review and effective date to observations. Retain earlier decisions
and follow-ups, without carrying exceptions into a new approval. This record
is workspace-only. Do not export it or change any external system.

## Recheck evidence across consecutive saves (#139)

Use one review and effective date for both sides. Compare adjacent saved
designs only within the same company, entity and environment. A later save
or paste is not a later observation. Compare reported read instants from
the same ledger host or calendar days from the same manual source. Keep
mixed sources and uncertain timing separate. Show missing coverage and
retain prior discrepancies without inferring deletion or closing a decision.

## Setting history (#139, #141)

Read one setting across the local revision window from the selected review
onward. Separate the proposed value, the date saved and the date read. Use
the same review and cutoff throughout, even when looking back. Do not infer
that this review governed an earlier save. Mark excluded saves and missing
versions as breaks. Never compare across a break, disclose excluded values
or substitute the current value for a missing observation. Keep this view
read-only and separate from current follow-up actions.

Summarize only the latest uninterrupted target history. For a current
difference, identify the earliest save in the continuous series with the
same observed value and source. Repeated saves with the same observation
date count once. Stop at coverage gaps, multiple sources, changed values,
changed sources or uncertain ordering. When the latest observation is
missing, identify the previous evidence separately. Never carry its value
into the current comparison or infer how long the ERP setting was in effect.
