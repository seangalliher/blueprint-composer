---
title: AD-0022 Guided sandbox deployment
description: Tie an operator-reviewed SOP to a reversible manual sandbox test.
status: Proposed
---

# AD-0022 Guided sandbox deployment

- Human decision owner: Project maintainer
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
