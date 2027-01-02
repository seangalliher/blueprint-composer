---
title: Review company template revisions before reuse
status: Accepted
---

# AD-0069 · Revise a company template without changing existing companies

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 8212bb144608f0baadadce4ed6b6e41debe970cb
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #117
- Dependencies: Immutable process and blueprint revisions, local template storage and collection validation

## First Implementation Slice

When shared sources change, compare the saved references to the current
shared revisions. Show business fields and a summary of control and step
changes. Preserve the process identities, order, and required or optional
choices. A change of blueprint identity requires a new manual selection.
Missing history prevents an automatic revision.

The user reviews the comparison and supplies a distinct name. The local
server rebuilds the proposal in the save transaction and compares every
reference to the reviewed list. Save a new template with a parent template
ID. Do not alter the parent, edit an adoption or copy connection details,
approvals, execution evidence or workflow links. Existing adoption checks
still run separately for the selected company and optional processes.

## Validation

Check a changed process owner and approval, competing edits during review,
a stale optional process, tampered selections, retention after reopen and
independent adoption. Verify that existing local variants remain unchanged.
