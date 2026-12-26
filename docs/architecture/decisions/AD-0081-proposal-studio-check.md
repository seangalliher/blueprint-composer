---
title: Separate Studio comparisons after setup from preflight
status: Proposed
---

# AD-0081 · Compare a saved new-company design through Studio

- Human decision owner: Project maintainer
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
