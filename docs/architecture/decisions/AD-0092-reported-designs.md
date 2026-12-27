---
title: Inspect the exact design referenced by an operating report
status: Proposed
---

# AD-0092 · Follow an operating report to its process and blueprint

- Human decision owner: Project maintainer
- Delivery status: Proposed for #141 and #124
- Dependencies: AD-0086 and the existing local revision journals

## First Implementation Slice

Read the exact process and blueprint revisions pinned by a manual report.
Resolve both sides of the comparison from the company journal using the
same date, cutoff, site and sequence rules as the timeline. Reject changes
to the selected reports. Never accept a client-supplied revision as the
lookup authority. Check stored identities, hashes and timestamps. Leave
a gap when a design is unavailable, without using the current draft.

Show the historical business goal, measure, review status, step assignments
and paths. Compare steps only inside one blueprint by stable ID. Compare
saved workflow links by scoped identity on the server. Return business
labels and differences only. Exclude connector IDs, prompts, source text,
addresses and raw definitions. Design review does not prove deployment,
operating authority or performance. This adds no event store, migration,
external access or historical membership inference.

## Validation

Check late corrections, unavailable designs, cross-company requests,
renamed or moved steps, route changes, historical snapshots after editing
and restart, and identical workflow names. Verify empty coverage and date
changes clear the selected details and preserve the original journal.
