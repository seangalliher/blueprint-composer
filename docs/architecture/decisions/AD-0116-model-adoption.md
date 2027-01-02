---
title: Review a scoped company model before local adoption
status: Accepted
---

# AD-0116 · Scoped local adoption

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob ead0a48bb0d0dd70146265b6cf0dc963443f06e3
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Parts can be adopted from the sample company, and standalone assets stay as references. This limit covers the first slice, not the direction in AD-0124. #230 tracks adopting and sharing single components.
- Delivery status: Proposed under #154
- Dependencies: AD-0114, AD-0115

## First Implementation Slice

Resolve one selected root from a validated Summit example. Include its
descendants, required resources, control owners and parent context. A
parent used for context does not pull in its siblings. Keep optional
Finance access as a design reference only. Copy the invoice process via
the existing pack importer and company adoption logic when in scope.
Standalone assets stay as local design references. Store an immutable
source snapshot separately from scoped bindings.

Preview the exact selection, company, local owner and reviewer. Recheck
the source and destination inside a synchronous transaction before
saving. Reuse identical source objects by stable identity only. Reject
a second copy of the same process or an incompatible source. Never
overwrite a local edit. Export only the clearly identified original
example and its shareable assumptions. Keep private adoption records,
names, decisions, approvals and connections local.

## Validation

Exercise cancellation, changed company and process versions, conflicting
copies, rollback, two targets, scoped inclusion, optional exclusions,
shared dependencies and re-export in isolated stores. Confirm the new
process is usable from the company portfolio without ERP access.
