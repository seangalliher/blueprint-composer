---
title: Preserve scoped Studio workflow observations
status: Proposed
---

# AD-0103 · Studio comparison history

- Human decision owner: Project maintainer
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
