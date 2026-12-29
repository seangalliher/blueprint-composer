---
title: Compare setup evidence with a selected owner review
status: Proposed
---

# AD-0088 · Investigate possible configuration drift

- Human decision owner: Project maintainer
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
