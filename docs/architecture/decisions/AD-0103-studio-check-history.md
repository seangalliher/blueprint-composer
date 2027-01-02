---
title: Preserve scoped Studio workflow observations
status: Accepted
---

# AD-0103 · Studio comparison history

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 1068fbbfeea78841f33ff9757c42a8b8cd927a1a
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #141 and #124
- Dependencies: Service-verified company links and the existing explicit Studio drift check

## First Implementation Slice

Keep the latest-check cache for readiness. Append a local observation and
update that cache together after an authorized comparison. Verify the
process version, adoption and exact link again inside the transaction.
Record the check time, local save time, process and linked blueprint versions,
service revision, definition alignment and service lifecycle. Never retain
credentials, definitions, prompts, sign-in keys or connection data here.

Scope reads to a current company assignment and service-verified workflow
in one environment. Label earlier bindings separately. Preserve the last
legacy check before the first new observation and disclose missing fields.
Opening history uses local reads only. Use sequence order for tied times.
A published observation establishes neither the moment of deployment nor
execution, and a missing workflow can reflect lost access.

## Validation

Check repeated reads, company and environment isolation, changed links,
legacy data, restart, stale input, evidence cutoff, narrow layouts and
keyboard interaction. Exercise the Studio route only with fixtures.
