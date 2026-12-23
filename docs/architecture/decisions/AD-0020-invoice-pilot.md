---
status: Proposed
title: AD-0020 Invoice exception pilot
description: A bounded process-to-workflow pilot for an isolated environment.
---

# AD-0020 Invoice exception pilot

- Human decision owner: Project maintainer
- Delivery status: Sandbox pilot
- Dependencies: AD-0014

## Guided Finance boundary (#20)

Generate a separate read-only manual workflow for the guided duplicate
check. Bind only the reviewed Finance connection. Accept only the specific
CHECK input, verify source and company, and compare the returned marker
identity before reporting a match. The generated definition has no agent,
approval, message, ERP create or update operation. Treat missing or
contradictory action evidence as inconclusive. A negative result confers
no permission to write. Retain the experimental AD-0021 compiler separately
for prior supervised-note scenarios. Do not upgrade existing Studio assets
implicitly. Continue to require confirmation for Studio changes, readback
and deactivation. Service validation of this definition remains pending.

## First Implementation Slice

Use an explicit, reviewed SOP mapping for the single-line Procure to Pay pilot.
Keep the original evidence and process identity. Only reviewed policy fields
can become logic. Treat all other text as evidence. An agent explains the
decision and cannot select actions, approve, send or change anything.

Use a manual trigger in a named sandbox. Read only the minimum demo evidence.
Distinguish imported snapshots from live connector reads and synthetic
variations from observed records. Do not persist demo records in source control.
Check the saved definition before single-revision publication and testing.
Only this pilot may use a dedicated set_enabled grant for cleanup. Restrict
it to enabled=false on the newly created workflow in the selected sandbox,
after explicit authorization. Verify the state and never retry ambiguous writes.
Keep normal Studio grants unchanged.

## Validation

Count review outcomes separately from financial outcomes. Any time saved
remains an estimate until compared with observed human review time.
