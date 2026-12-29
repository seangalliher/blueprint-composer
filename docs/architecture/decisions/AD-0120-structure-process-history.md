---
title: Pin company process designs to structure revisions
status: Proposed
---

# AD-0120 · Processes in enterprise history

- Human decision owner: Project maintainer
- Delivery status: Proposed under #141
- Dependencies: AD-0101, process and blueprint revision journals

## First Implementation Slice

Record the process and blueprint revision keys of local adopters in the
same transaction as each new structure save. Limit scope to participants
in ownership, service or decision relationships. Retain an empty snapshot
when the participating companies have no processes. Never backfill an
older structure with today's portfolio. A process designed at save time
may differ from the one operating on the structure's effective date.

Resolve each reference from both revision journals and check its company
adoption and content hashes before returning a compact read-only summary.
Omit inaccessible process details. Identify gaps rather than substituting
current values or inferring that a company stopped a process. Never return
workflow URLs, prompts or case records. Do not include these references in
portable designs. Opening history makes no changes to the workspace or Studio.

## Shared workflow evidence

Group links to each pinned design by a digest of the Studio environment
and workflow identifier. Return the display name and, only for saved service
checks, lifecycle and a digest of the known revision. Keep grouping local
to the selected companies. Report a changed revision only with a continuing
company and process, complete revisions and agreement within each save.
A difference describes saved evidence. It cannot date an upgrade or prove
that every adopter received it.

## Validation

Compare two saves on one effective date with a changed owner, a new process,
and an independent company. Check saved revisions after reopening and after
a later edit. Verify legacy gaps, restricted records, company filtering,
keyboard access and narrow layouts. Do not infer an acquisition caused a
process change, or claim a workflow was running from the existence of a link.
