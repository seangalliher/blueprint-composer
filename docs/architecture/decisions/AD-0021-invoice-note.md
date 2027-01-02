---
title: AD-0021 Supervised invoice note
status: Accepted
description: Connect one manual sandbox workflow to Finance and a named human reviewer.
---

# AD-0021 Supervised invoice note

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob aeb1205893556424a6118fc68e72eeb2163c3a12
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: This records one past, specific authorization. Accepting it allows no new write to Finance or Studio.
- Delivery status: Sandbox trial only
- Dependencies: AD-0014 and AD-0020

## First Implementation Slice

A separate compiler accepts only operator-selected sandbox bindings, a single demo
company, invoice, purchase order and named reviewer. No model or document selects
service tools, IDs, fields, approval recipients or write content. Read current
Finance rows. Use an inline agent for review only. Show a fixed resolution
note to the named reviewer in a private Teams card. Reject other identities,
other decisions, stale records, ambiguous headers and existing notes with the
pilot marker. Allow only a single internal note creation with retries disabled.
Never change posting, amounts, balances, approval status or payment.

Use the existing Studio policy, publisher and evaluator with exact workflow
and revision approval. Only the pilot cleanup session may grant set_enabled
for the specific authorized sandbox workflow with enabled false. Do not
change application defaults or provision connections. Keep tenant information
and run content outside the repository.

## Validation

Verify live schemas, connected owner references and persisted actions. Re-read
the note after writing. Check disabled state after the run. Stop and reconcile
uncertain outcomes from service history before any other change. A human
must approve the actual card. The operator cannot respond on their behalf.

## Scoped revision

The first recheck safely stopped on differing connector-generated ItemInternalId
values. With exact owner authorization, a separate update grant is limited to
the same disabled workflow and its current revision. Compare the full saved
definition, allowing only the three field comparisons to change. Exclude
only ItemInternalId. Retain the OData version and all ERP fields. Verify
readback, republish and require a fresh Teams approval before any write.
