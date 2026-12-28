---
title: Carry the reference company in one portable file
status: Proposed
---

# AD-0115 · Portable reference company

- Human decision owner: Project maintainer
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
