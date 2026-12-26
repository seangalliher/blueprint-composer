---
title: Review company template revisions before reuse
status: Proposed
---

# AD-0069 · Revise a company template without changing existing companies

- Human decision owner: Project maintainer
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
