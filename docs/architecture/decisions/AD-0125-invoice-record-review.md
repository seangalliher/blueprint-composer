---
title: Review sandbox invoice inputs before Studio deployment
status: Proposed
---

# AD-0125 · Review sandbox invoice inputs before Studio deployment

- Human decision owner: Project maintainer
- Delivery status: Experimental, simulated evidence only
- Dependencies: AD-0055, AD-0123, AD-0124 and #168

## First Implementation Slice

A newly created ledger carries no guarantee of purchasing activity. Offer an explicit
read-only lookup for a user-specified draft invoice and purchase order before Studio
validation. Keep the existing Finance account review and short-lived session. Require
the saved new-company target, Source to pay, confirmed creation and ledger and a
fresh matching comparison. Pin each lookup to that legal entity, including the MCP
company context. Never fall back to the registration's placeholder company.

Use fixed bounded lookups of invoice header, pending status and purchase order line.
Expose only the stage that could not be confirmed and the check time. Exclude vendor
accounts, amounts, notes and attachments. Do not create records, store results,
select an expected answer or grant deployment. Missing visibility is inconclusive.
Studio must still verify identity, account and marker in its own connection.

## Validation

Exercise cancellation, expired comparisons, mismatched scope, ambiguous rows and
successful lookups using synthetic responses. Before claiming connected support,
verify the entity names, enum encoding and company scoping against an authorized
Finance sandbox. Unsupported representations must stop the lookup.
