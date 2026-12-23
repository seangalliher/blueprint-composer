---
title: "AD-0006: Bounded Agent Action"
description: Enforce exact-action authorization, freshness, idempotency and recovery outside model reasoning before allowing consequential work.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Business-control owner and security reviewer
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob bb9057ad545d
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P0 gate for an operational pilot
- Dependencies: AD-0003 authority; AD-0005 capabilities; AD-0007 evidence

## Context

The current generated workflow cannot perform business actions. The original
plan already requires exact-action approval, state freshness, bounded retries
and readback. A reasoning agent's instruction to act safely is not enforcement.
Agent operation must not collapse into either unrestricted writes or a human
manually completing every step.

## Proposed Decision

Represent proposed effects as typed action intents. A deterministic execution
boundary checks actor, workspace, target, parameters, approved process/policy,
allowed tool, action hash, expiry, budget and current business-state preconditions.
Keep read and write identities separate. The model cannot create its own approval.

Support policy-defined modes: observe, propose, execute bounded reversible work
under standing authorization, and execute an exact consequential action after
human approval. Unknown evidence or changed preconditions fail closed.
Record intention, authorization, attempted effect, observed result and unresolved
state separately. Never equate an intended outcome with physical completion.

Persist idempotency and correlation keys. On uncertain timeout, reconcile an
existing effect before retrying. Define maximum retries, stop/disable controls,
escalation and compensation where a verified business operation supports it.
Do not claim exactly-once execution across systems without such guarantees.

## Alternatives

- Prompt-only guardrails do not constrain credentials or tool effects.
- Blanket approval permits later changes to bypass the human's actual decision.
- Approval on every low-risk step needlessly returns routine work to humans.

## Consequences

Copilot Studio remains the orchestrator. The authorization-checking boundary can
use verified native capabilities or a narrow deterministic adapter. Its concrete
deployment and identity design require review before any native pilot.

## First Implementation Slice

- [x] Define action intent, standing policy, exact approval and execution evidence schemas.
- [x] Implement checks against an isolated deterministic test adapter, with no ERP writes.
- [x] Test rejected, expired, mismatched and self-issued approvals; wrong identity,
      changed state, missing evidence, repeated keys and ambiguous timeouts.
- [x] Show one approved intent causes at most one effect in that test adapter.
- [x] Document the additional permissions and evidence needed for a native pilot.

A later real pilot requires specific owner approval for environment, records,
action, identity and limits. This slice does not authorize those writes.

## Implementation Notes

[Governance tests](../../../app/server/governance.test.ts) verify exact intents,
independent approval, separate read/write identities, durable budget reservation,
policy-integrity checks, at-most-one isolated effect and bounded reconciliation.
Restart, uncertain outcomes and denied replays cannot issue another effect.
[Registered route tests](../../../app/server/workspace-routes.test.ts) exercise
this path with TEST_ONLY identities and an isolated SQLite adapter, not ERP or
native workflow calls. Production identity remains default-deny.

The [native-pilot prerequisites](../../implementation/governed-lifecycle.md#validation-and-remaining-gates)
remain distinct from live authorization. Verified covers this isolated first
slice only; architectural acceptance and any real action require human review.

## Validation and Reconsideration

Require zero unauthorized effects in the negative test set. Test interruption
and reconciliation before any live action. If a target cannot enforce approved
scope, keep it in proposal-only mode rather than widening permissions.

## Evidence

See [current review-only boundaries](../../../app/src/domain/studio-draft.ts#L8) and
[deterministic recovery logic](../../../app/src/domain/recovery.ts).
