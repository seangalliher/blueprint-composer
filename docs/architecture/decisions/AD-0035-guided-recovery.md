---
title: Confirm the exact interrupted invoice operation
status: Accepted
---

# AD-0035 · Guided invoice recovery

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob ab77af221582dff8309fb9511b88b4bd0533e52a
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local recovery implementation under #20
- Dependencies: Guided invoice journal, local session and Studio link validation

## Context

Two tabs may show different attempts. A generic acknowledgement can clear a
newer interruption after someone checks an earlier draft. The local service
also restarts independently of browser tabs.

## Decision

Give each new journal entry a unique identifier. Return an opaque confirmation
reference bound to the current service session and the complete journal entry
only when idle. Check it again synchronously before removing the entry.
A stale response requires a fresh review. Support older and incomplete entries
without returning arbitrary file content. Only display a recognized generated
draft name and a validated Studio workflow link.

## First Implementation Slice

A person confirms reconciliation in Studio. Clearing the reminder performs
no service action, grants no permission, and provides no independent proof
of deactivation. It cannot clear the separate uncertain test start record.
Keep the existing single-writer workspace assumption.

## Validation

Replace an entry between review and acknowledgement. Check that the new
entry survives, that a current acknowledgement works once, and that stale
or untrusted details never produce an external link.
