---
title: Separate ERP access assumptions from workflow bindings
status: Accepted
---

# AD-0074 · Separate ERP access assumptions from workflow bindings

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob bb1ce6e22693cbf35e55b48b6de126048d0014e7
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #123

- Dependencies: Decision Lab credit simulation and process kit exports

## First Implementation Slice

Let people model direct connector operations or ERP MCP calls independently
for reads and actions in Decision Lab. These are assumptions for a revision.
Neither option binds tools, grants permissions or changes deployment.
A connector step counts as one deterministic workflow operation. Its actual
billing, licensing and connector fan-out need independent verification.
MCP steps use the configured calls per step and their payload and schema
overhead. Agent turns remain separate so an existing agent is not double
counted. Additional reasoning requires a modeled agent step.

Keep earlier estimates reproducible. When an access choice is absent,
use the original MCP assumptions and identify that baseline in the UI.
Keep call counts available for comparison even when the connector is selected.
Show active methods in the downloadable kit and Word report.

## Validation

Compare identical paths across both methods, mixed methods, early exits and
legacy inputs. Check that only modeled charges change and that exports
identify the selected assumptions. No observed usage or live changes.
