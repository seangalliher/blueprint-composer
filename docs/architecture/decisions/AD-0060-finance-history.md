---
title: Compare historical Finance checks across company revisions
status: Proposed
---

# AD-0060 · Review changes in Finance evidence

- Human decision owner: Project maintainer
- Delivery status: Local comparison of completed checks
- Dependencies: Versioned company designs and private Finance receipts

## First Implementation Slice

Read the existing receipts on demand for the selected saved company,
environment and entity only. Order by saved sequence. Label the source host,
design version, workflow revision and check time. Compare a result only with
the previous record on that target, and only when host and check type agree.
If a planned value changed, show the two values without inferring an ERP
change. Visibility checks cannot establish absence. A reference lookup
cannot establish that a company uses a particular ledger setting.

Keep prior receipts separate from current readiness. Do not initiate a
connection, restore an earlier plan or publish receipts in reusable designs.

## Validation

Exercise unchanged and changed targets, company isolation, stale requests,
host changes, partial preflight, mode transitions and narrow-screen review.
Verify that a previous check never satisfies the current revision.
