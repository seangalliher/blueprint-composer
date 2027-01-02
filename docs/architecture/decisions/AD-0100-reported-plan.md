---
title: Propose responsibilities from a reported revision
status: Accepted
---

# AD-0100 · Turn a reported design into an editable responsibility plan

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 7a14fa6356d8945a0ddbd5aab00b28d73069a8cf
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #141
- Dependencies: AD-0086, company change plans and immutable design revisions

## First Implementation Slice

Keep timeline inspection read-only. From either inspected day, explicitly
create a local change plan for the same company and process. Revalidate
the report selection and pinned revisions inside the transaction, with
the current design fingerprint and company journal length. Reject stale
views and duplicate plans for a report. Preserve report provenance across
plan edits and updates.

Use the current design as the comparison baseline. Seed editable exceptions
from the historical owner, reviewer and matching human step lanes. Match
by blueprint, node ID, kind and label. Count unmatched roles. Never infer
agent ownership from a lane or carry old workflows, policies, transactions,
evidence text, approval or operating status across. This is a responsibility
proposal, not a historical workflow reconstruction or deployment.

## Validation

Exercise both comparison sides, stale and mismatched inputs, late correction,
duplicate submission, edit, restart and isolation. Verify the original
process, blueprint, reports and other companies remain unchanged.
