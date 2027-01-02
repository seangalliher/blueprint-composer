---
title: Review a Python calculation before Studio handoff
status: Accepted
---

# AD-0073 · Review a Python calculation before Studio handoff

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob d66e847e7bf54ecff0f3f849813253af6aeb05e9
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Code steps stay manual until the contract, authorization and round-trip test this record asks for are in place. See #131.
- Delivery status: Proposed for #131
- Dependencies: AD-0014, the invoice starter and the [Studio Code preview](https://learn.microsoft.com/en-us/microsoft-copilot-studio/workflows-experience/code-node-workflow)

## First Implementation Slice

Use native workflow expressions for simple comparisons. Show a maintained
Python 3.12 example alongside the recurring invoice matching rule for cases
with multiple receipts. Make its assumptions, input, typed result, tests
and manual setup visible before someone copies it. Keep connector calls,
human approval and writes separate. Use synthetic records only.

Bundle a fixed version of the source as text. A blueprint can never supply
code to run. Do not spawn an interpreter from Composer, embed code in the
workflow compiler or mark this example as deployed. No new MCP grant.
The workflow authoring references checked in December 2026 did not establish
the Code node wire format. Require a verified contract, explicit authorization
and successful round-trip testing before implementing connected delivery.

The second example groups receipt rows by order and line within a single
synthetic USD invoice. A separate reviewed text input supplies the 1% or 2%
policy. Both use a $100 limit per line. The UI shows precomputed fixtures.
Repeated row IDs, incomplete groups or invalid policies return no partial
totals. All outcomes require human review. This example does not change
the company's saved policy or the generated Studio workflow.

## Validation

Run the reviewed source against normalized synthetic examples in isolation.
Compare exact outputs on repeated runs, test split receipts and malformed
values and route uncertain evidence to review. Verify the displayed source
and the manual handoff in Edge. Neither a local calculation nor a successful
workflow validation proves sandbox availability or zero usage charges.

## Compare equivalent rehearsals

In Monthly economics, compare a chosen alternative with Python on the same
synthetic invoice batch. Collect only manually observed aggregate seconds
and metered credits, including retries. Require confirmation of equivalent
outcomes, controls and measurement boundaries. Clear that confirmation when
the observations change. A missing meter is unknown even if time is known.

Project only the credit difference for the stated monthly subset at the
current model rate. Do not convert elapsed seconds to labor savings or add
the difference to a model that might already include those calls. These
temporary observations never enter pins, exports, telemetry or Studio.
