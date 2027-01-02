---
title: Separate Studio comparisons after setup from preflight
status: Accepted
---

# AD-0081 · Compare a saved new-company design through Studio

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob de07d224a8d3170dd161ecedb7edcb64034c3eb6
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Where the two differ, AD-0123 prevails. It adds a direct comparison with Finance after setup.
- Delivery status: Proposed for #122
- Dependencies: AD-0047, AD-0049 and AD-0080

## First Implementation Slice

A saved proposal describes the intended company even after a separate
administrator sets it up. Offer the existing manual Studio ledger comparison
without requiring the owner to clear the proposal. Keep preflight as the
default. Require a complete current proposal, and bind an explicit afterSetup
marker to the saved revision, company, environment and configuration.
Only the existing two narrow Finance reads are permitted. No private profile
values enter the workflow. Keep the same separate review, validation, draft,
activation, one-run and disable boundaries.

A preflight and a comparison can both be current for a revision. Select the
latest receipt separately for each purpose and label each in history.
A comparison cannot establish who created the company, confirm profile
fields, release a preflight collision or approve deployment. Direct ERP
discovery remains limited to preflight.

## Validation

Simulate both checks on one proposal, ordinary existing companies, changed
targets, incomplete profiles, incorrect scope markers and old receipts.
Check result isolation, Studio cleanup and private field exclusion. A live
comparison requires separate authorization for a specific sandbox workflow.
