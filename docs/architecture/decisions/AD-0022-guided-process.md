---
title: AD-0022 Guided sandbox deployment
description: Tie an operator-reviewed SOP to a reversible manual sandbox test.
status: Accepted
---

# AD-0022 Guided sandbox deployment

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 43a0d4c9647b8284f1c8f5ca25121c72fb3615b5
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: The connected recipe works with one procedure. This limit covers the first slice, not the direction in AD-0124. #224 covers any written procedure.
- Delivery status: Pilot
- Dependencies: AD-0014, AD-0020 and AD-0021

## First Implementation Slice

Start with a business outcome, source steps and reviewer. Local parsing works
for other documents. Only a digest-matched AP-SOP-014 can use the connected
recipe. Scope the workflow to one sandbox, named operator and explicit invoice.
Only use existing owned bindings. Never derive connection choices from text.

Enable supervised deployment only by explicit local launch option. Validate
before a separate creation click. Verify the exact revision before the
operator authorizes activation, a single check-only test and deactivation.
The additional test and set_enabled grants are limited to that session.
Only disable the new workflow. Do not add update, delete or connection writes.
Retain normal authoring permissions outside this session.

## Validation

The test marker selects a path that cannot send a card or write a note.
Prove duplicate prevention by inspecting the branch taken and the skipped
write. Never infer success from a client timeout. Look up the run without
resending it. Keep the workflow link for manual recovery. Distinguish actual
sandbox evidence from local simulations and projected value.
