---
title: "AD-0005: Capability-Aware Copilot Studio Generation"
description: Compile against verified target capabilities and retain exact lineage and observations for native workflow artifacts.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Solution architect and target-environment owner
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob a5d8302a0ea0
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P0
- Dependencies: AD-0002 revisions; AD-0003 deployment authority

## Context

The existing compiler selects one to four agent nodes and creates a review
sequence. It correctly lists unconfigured business-control nodes. Version
alignment does not detect an independently edited native workflow. Documentation
for other Power Platform artifacts is not a verified import contract for this
project's target experience.

## Proposed Decision

Keep the new GitHub Copilot harness in Copilot Studio as the only execution
target. Separate a tool-free review projection from an executable process plan.
Compile the latter only against a versioned capability manifest that identifies
verified triggers, actions, tools, typed outputs, branches, human tasks and limits.
Unsupported semantics are explicit blockers, never silently flattened.

[AD-0009](AD-0009-microsoft-automation-modernization.md) adds existing Power
Automate and Azure Logic Apps definitions as sources for reusable blueprints
and reviewed agentic variants. Source-format support is not target-runtime
support. A source construct, connector or approval must pass this decision's
target mapping and authority checks before inclusion in an executable plan.

Record process, blueprint, source, compiler, model/prompt, capability and binding
versions, plus the native artifact identity and observed fingerprint. Track
authored, readback-verified, tested, published and observed states independently.
Never infer publication or execution from an authoring success.

[AD-0010](AD-0010-agent-365-process-mapping.md) adds persistent-agent participation
references; an inventory mapping must not bypass callable-capability checks.
[AD-0012](AD-0012-inline-agent-model-optimization.md) adds reviewed per-node model
recommendations. Verify the actual override scope, selected model binding and
readback in the generation manifest, including externally owned shared agents.
Do not change models or invoke a mapped agent merely because it appears cheaper.

Use documented interfaces when verified; preserve the bounded browser adapter as
the current authoring path until [AD-0014](AD-0014-copilot-studio-mcp-transport.md)
verifies the Copilot Studio MCP transport. Reconcile only authorized workflows
through verified read methods. Missing access produces Unknown, not Current. Create
candidate revisions rather than overwrite approved native artifacts automatically.

### Generation and Status Experience

Separate viewing retained sources, staging generation inputs, generating a
blueprint, and creating a Copilot Studio review draft. Each command identifies
the artifact it creates and the pinned process/blueprint revision it uses.
Before a new native operation, show a compact preflight containing target scope,
review state, included agent roles, omitted or unconfigured business-control
steps, verified capabilities, current blockers and applicable cost uncertainty.
Confirm the intended operation; do not treat opening a source or comparison as
consent to send content or start paid generation.

Keep configured, authenticated/observed access, target capability, artifact
readback, tested, published and observed-execution states distinct, with source
and last-check time where available. The current generatorReady flag establishes
configuration/worker readiness, not a fresh successful authentication or a fully
executable business process. A workflow version link says which blueprint it
references; it does not prove current native content alignment.

Disabled commands and failures must expose their specific blocker and a permitted
next action, including unsaved edits, unsupported nodes, missing authorization,
stale versions and uncertain prior creation. Tool-free review drafts may have a
different gate from executable workflows; do not hide that distinction under a
single Ready badge or require unsupported execution claims to create a review draft.

Provide process-scoped operation history from retained jobs and observations so
refreshing the client does not lose access to an in-flight or partial artifact.
Inspect or verify a retained draft before offering a new creation. Keep stop
monitoring distinct from cancellation; expose cancellation only if the service
actually supports and confirms it. Do not invent job success, stale-safe replay
or durable recovery from client state alone.

## Alternatives

- Browser clicks without readback cannot establish artifact fidelity.
- A universal BPMN-to-workflow compiler overstates target support.
- Replacing the runtime with another workflow engine or harness violates current
  scope.

## Consequences

Mapping and test coverage grows capability by capability. A stricter executable
mode will reject processes that can still produce useful review drafts. That is
an intentional distinction, not a generation failure to hide.

## First Implementation Slice

- [x] Produce a capability report for every node and edge, with supported,
      needs-configuration, unverified or unsupported status.
- [x] Persist a versioned generation manifest and expected native fingerprint.
- [x] Compare an authorized readback with the expected artifact and report changed,
      missing, unchanged or unknown observations with a timestamp.
- [x] Test branching/loop rejection, source/prompt changes, missing permissions,
      partial authoring, and retained-artifact recovery without duplicate creation.
- [x] Preview the exact review-draft scope and blockers before creation; test
      unconfigured/unknown access, stale versions, disabled-action reasons and
      separation between blueprint generation and native workflow authoring.
- [x] Restore operation observations and retained-artifact actions after client
      reload using fixtures, without starting another creation or implying that
      stopping monitoring cancelled the server job.

No new authoring API, publication, business action or cross-tenant deployment is
assumed or authorized by this first slice.

## Implementation Notes

[Capability tests](../../../app/src/domain/capabilities.test.ts) verify per-node
and edge coverage, pinned manifests, exact owned-content fingerprints and honest
unknown states. [Worker tests](../../../app/server/studio-jobs.test.ts) and
[route tests](../../../app/server/workspace-routes.test.ts) cover exact-scope/cost
confirmation, retained-artifact recovery and bounded history of up to 100 entries.
Incomplete history does not authorize another creation.

Unknown readiness may permit an explicitly consented, configured review-draft
attempt, not unconditional creation. The real author's `beforeCreate` gate
performs a fresh read-only probe: GET inventory plus a visible, uniquely enabled
create control. [Author fixtures](../../../app/server/studio-author.test.ts)
verify this wiring and refusal paths without native calls. This observation is
not proof of a server-side create grant and never authorizes publish or run.

The new GitHub Copilot harness in Copilot Studio remains the sole runtime. No new
live operation or future executable-process coverage is claimed.

## Validation and Reconsideration

A native instruction or binding change must be distinguishable from a blueprint
version change. Validate any new target interface in an approved environment
before changing the adapter or claiming executable coverage.

## Evidence

See [the draft compiler](../../../app/src/domain/studio-draft.ts),
[native authoring](../../../app/server/studio-author.ts),
[workflow alignment](../../../app/src/domain/process-catalog.ts#L55), and
[Copilot Studio agent nodes](https://learn.microsoft.com/microsoft-copilot-studio/workflows-experience/agent-node-workflow).
