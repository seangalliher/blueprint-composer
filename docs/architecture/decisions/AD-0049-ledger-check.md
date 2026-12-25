---
title: Compare a saved company with its Finance ledger
status: Proposed
---

# AD-0049 · Check one ledger via a manual sandbox workflow

- Human decision owner: Project maintainer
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
