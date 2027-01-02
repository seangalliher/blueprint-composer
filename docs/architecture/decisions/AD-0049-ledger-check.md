---
title: Compare a saved company with its Finance ledger
status: Accepted
---

# AD-0049 · Check one ledger via a manual sandbox workflow

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 3fd438fd2e5b68fa4fd8976dde64e672c1a210d3
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Sandbox validation
- Dependencies: [AD-0048](AD-0048-finance-discovery.md)

## First Implementation Slice

Distinguish connector metadata from business records. Use Studio discovery
including resolve_dynamic_schema (read only) to check GetItems fields.
A fixed, manually triggered ledger check can compare one company code,
accounting currency, fiscal calendar and chart of accounts against one
saved design revision. No free-form prompt or company address is needed.
Send only simple validated business keys to the sandbox. The ERP query
uses an exact filter, a narrow projection and at most two rows.

Studio validation is separate from creation and execution. Use existing
guided sandbox grants, scoped confirmations, revision read-back and
deactivation. A failed check or a missing row never proves absence.
Only interpret explicit comparison branches from a matching run. Do not
mark legal entity creation safe, change Finance or unlock deployment.

## Validation

Test selection and revision drift, unsafe values, failed calls, ambiguous
action evidence and successful comparisons. Verify against a sandbox only
within the operator's approved scope.
