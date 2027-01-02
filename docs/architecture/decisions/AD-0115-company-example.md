---
title: Carry the reference company in one portable file
status: Accepted
---

# AD-0115 · Portable reference company

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 878799c8a2db29c0bce25123236b52e2097c24de
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: The single-file format covers the sample company. This limit covers the first slice, not the direction in AD-0124.
- Delivery status: Proposed for #152 and #153
- Dependencies: AD-0114, AD-0109

## First Implementation Slice

Use one bounded JSON document for the Summit Pumps model, collection
and rehearsal. Pin the canonical source independently of the envelope.
Keep display names and simulated review capacity separate from the original.
Only explicitly supported fields and an existing object selection may travel.
Compute an integrity digest over the complete payload. A matching digest
does not verify the sender. Preserve original authorship and license and
identify modifications on every customized preview.

Opening a file starts a temporary preview. Export is an explicit local
download. Importing the process still requires the separate review and
owner assignment. Local companies, bindings, run history and simulated
decisions stay out of the exchange. Whole-company adoption into a workspace
is a different transaction under #154.

## Validation

Rebuild from source and compare canonical bytes. Change names and capacity,
export and reopen in a fresh session. Reject wrong revisions, changed source
content even with a recomputed outer digest, private fields, invalid limits
and unknown selections. Verify the process review handoff and return path.
