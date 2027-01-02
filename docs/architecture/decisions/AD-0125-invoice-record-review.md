---
title: Review sandbox invoice inputs before Studio deployment
status: Accepted
---

# AD-0125 · Review sandbox invoice inputs before Studio deployment

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob b19f954db5e0293db826272edfcff1062e28a4ef
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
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
