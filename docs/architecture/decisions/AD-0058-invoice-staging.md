---
title: Reuse synthetic invoice packs within a local company
status: Accepted
---

# AD-0058 · Local company sample packs

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 55d320049c6a7c8e186a2bec78a419d93659158e
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local rehearsal only
- Dependencies: Company adoptions, versioned synthetic invoice generator and #126

## First Implementation Slice

Use the saved company as the namespace for generated record identifiers.
Every identifier in format v1 includes the seed. Keep one immutable pack per
company and seed. Bind the initial staging receipt to the adopted process,
blueprint and revisions. Preview the record differences before saving.
Regenerate canonical data on the server, compare again in a transaction
and reject collisions. Retrying identical data reuses the original receipt.
Opening a pack changes only the examples in the local lab.

Before listing or comparing a pack, check the stored records against the
generator, receipt, company, seed and original process and blueprint revisions.
Exclude inconsistent entries from rehearsal counts and replay, preserve their
seeds and allow the remaining samples to open. Local consistency checks cannot
prove authorship or replace a workspace backup.

## Validation

Check independent companies, invalid inputs, stale revisions, retry after
restart and an intervening same-seed collision. No environment connection,
configuration changes, workflow runs or readiness claims. Retain the whole
pack locally. Removing records from an external system is out of scope.
