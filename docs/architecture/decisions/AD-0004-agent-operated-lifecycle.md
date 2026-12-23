---
title: "AD-0004: Agent-Operated Process Lifecycle"
description: Let agents maintain process knowledge through typed, scoped change proposals and human review instead of unrestricted edits.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Product owner and business-process reviewer
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob 637c8b36ee1e
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P0
- Dependencies: AD-0002 revisions; AD-0003 authority; AD-0007 evaluation contract

## Context

The process library is still maintained mainly through human form edits.
Agent-operated process management requires agents to detect and propose changes,
explain impact, and advance accepted work through explicit lifecycle commands.

## Proposed Decision

Provide typed application commands for retrieving a permitted process, proposing
a source update, validating a change set, requesting review, generating from an
approved version, reconciling artifact status and submitting observations.
Expose the same authorization-enforcing service through UI and a future MCP or
API adapter. Do not give an agent generic SQL, arbitrary URL fetch, or unrestricted
browser authority as the product's maintenance interface.

Every command carries workspace, principal, expected revision, correlation ID,
idempotency key, resource scope, and budget/deadline where relevant. The output
includes evidence, observable rationale, uncertainty, impact and a next permitted
action. Content from documents and returned tools is untrusted reference data.

Library-maintenance agents and business-execution agents have different roles
and credentials. An agent may draft an improvement from run evidence, but never
change approved policy or deploy its own revision silently.

## Alternatives

- Chat-only guidance leaves the work with the human.
- Autonomous full-record updates make changes difficult to inspect and control.
- A separate agent framework for every operation duplicates the business rules
  already needed by the app.

## Consequences

Start with one steward task, not a large agent organization. Reuse existing
validation and persisted jobs. A proposed MCP interface is not a commitment to a
particular agent framework, model vendor, or new runtime.

## First Implementation Slice

- [x] Given a permitted old and new source revision, propose a typed process diff.
- [x] Attach passage evidence and list affected process variants and workflows.
- [x] Run structural and source checks; preserve unknown or conflicting rules.
- [x] Create a review task, leaving the approved revision and native artifact unchanged.
- [x] Test replay, stale base revision, unauthorized source access, prompt injection,
      budget exhaustion and an interrupted job.

## Implementation Notes

The source steward creates one typed proposal and review atomically from exact
permitted source revisions. It retains passages, impact references and unresolved
semantics without rewriting business logic or installing an approved revision.
[Governance tests](../../../app/server/governance.test.ts) cover prompt-injection
isolation, budgets, source-access rechecks, replay and interrupted-transaction
recovery; [route tests](../../../app/server/workspace-routes.test.ts) cover the
registered, default-deny integration with isolated TEST_ONLY identities.

This is a deterministic source-proposal service, not a live source monitor,
unrestricted maintenance agent or automatically adopted change. It does not confer
production authentication, and accepting this AD does not change that.

## Validation and Reconsideration

A changed source should produce one reviewable proposal, not a production edit.
Compare active human maintenance time and accepted/reworked proposals against
the same manual task. Expand autonomy only after measured accuracy and review
load justify it.

## Evidence

See [current generation jobs](../../../app/server/jobs.ts).
