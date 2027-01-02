---
title: Review a deployment by process revision
status: Accepted
---

# AD-0043 · Review a deployment by process revision

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 25f3b983eead27a66944d0a33bd9e1fbe0c2c627
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Review covers one process at a time. This limit covers the first slice, not the direction in AD-0124. AD-0123 and #117 cover building a whole design in order.
- Delivery status: Desktop review implemented with simulated targets. Live multi-process deployment remains unverified.
- Dependencies: [Studio MCP](AD-0014-copilot-studio-mcp-transport.md), [environment readiness](AD-0017-environment-readiness-and-provisioning.md) and [#115](https://github.com/seangalliher/blueprint-composer/issues/115).

## First Implementation Slice

Start with saved process blueprints and imported library collections in Workflows. Keep editor changes, deployment review and operational evidence separate.

## Context

A company can use more than one Studio environment. A shared process can support several companies. A workflow link is a record of a prior action and can outlive its target or source revision.

## Proposed decision

Let the user assemble a local selection before connecting. Pin each choice to company, process and blueprint identities and revisions, including library provenance where available. A library design must have a process owner before authoring. Keep dependency planning separate from the service definition.

Review the selected set against one specific account and non-production environment. A change of scope invalidates the target review and closes the active authoring surface. Review one process at a time with the existing Studio controls. A selection cannot confer consent, create a workflow, enable it or start a run. Preserve normal per-operation confirmation, service checks and recovery. Never replay a partial deployment automatically.

## Consequences

Closing the dialog clears the active selection. An explicit local file can restore the list for review. Store only opaque fingerprints of company and process identity and the selected revision. Keep the file private. Matching is a convenience and provides no proof of authorship or authority. Resolve names, links and controls from the current portfolio. Flag missing items and require re-selection on drift. Never persist credentials, confirmations, targets, definitions or execution requests in this file.

Pin the company profile version through validation and creation, including the final pre-write check. Reject a duplicate link in the selected environment. These checks supplement the normal authoring policy.

Stored workflow links survive reopening. Show links as recorded evidence with their revision and target and require service verification for current state. Missing or stale links cannot establish what happened after an interrupted call. Keep proposed company configuration, standalone agents, apps and skills explicit until their own adapters support verified actions.

## Validation

Use the invoice collection to review two designs. Switch environments after confirmation and check that creation requires a fresh review. Simulate a successful first draft and a lost second response. Verify that the first link stays visible and that no request repeats automatically. Server tests must refuse a changed sign-in, target, blueprint or compiled definition before creation.

Business Core offers an explicit read of one linked Studio workflow. Require the
company snapshot and saved design revision on both sides of the read. Pin the
signed-in sandbox and check a fresh definition against the retained plan. Keep
the reported lifecycle, service revision, local blueprint version and definition
comparison separate. A point-in-time read never changes a link, marks a process
as operating or confirms the ERP connection. No automatic reads on opening.

Two subsidiaries may adopt the same process at the same version. Give new
company-local review drafts a stable reference before the version using the last twelve hex digits of
the random adoption process ID. Show it before validation. Do not append a
company label or legal entity code. Preserve shared names and old authoring
snapshots. Continue to bind and verify by full identities and the compiled
definition. Never infer ownership from a display name or assume it is unique.

## A proposed start stays a design choice

Use the same manual-start limit in local selection, single-draft review
and compiler diagnostics. A proposed event, recurrence or agent call is
never downgraded silently. Show its kind before connection, retain its
place in a mixed selection, and withhold draft validation and creation
for that revision. A user may separately save a manual revision. This
does not disable inspection or recovery of existing links. Neither a
manual start nor a supported agent count establishes deployability.

## Check a recorded deployment without leaving the selection

The planner may request the same explicit sandbox read for an existing
service-verified workflow, including a shared process without a company.
Pin the signed-in session, sandbox, process version, blueprint identity
and version, company assignment and profile version. Check the saved link
before and after the read. Match the retained plan to the requested workflow.
Changing the target or design invalidates the displayed result. Keep this
read separate from validation, creation, retry and operation.

## Read an interrupted creation candidate

For a failed attempt without a recorded URL or resolution, the owner can select an
exact-name inventory result and compare the Studio definition against the immutable
plan and retained connection binding. Recheck the sign-in, selected sandbox,
candidate name, workflow ID, environment ID and attempt. Return only a dated
comparison and lifecycle. Never claim attribution from matching content, adopt a link,
clear a write latch or retry. Require independent manual reconciliation.

Exercise a simulated lost response after persistence, missing and changed identities,
model or definition differences, a stale session, and a concurrent resolution.

## Restore a local link after an explicit identity check

Keep comparison advisory. A separate, owner-initiated action can restore a missing
local link after the owner verifies the workflow ID in Studio. Require a recent
single-use comparison tied to the job, selected sandbox, sign-in, workflow and
service revision. Read the connection binding and definition again and recheck
the identity, lifecycle and exact revision against the original plan. Refuse changed
processes or blueprints, already-linked workflows and resolved attempts.

Atomically retain the URL, append the local process revision and record how the
failed job was recovered, including its prior stage and error. Only release a
matching uncertain-write marker for that exact job. No creation, activation,
publishing or execution occurs. On ambiguity, refresh the saved history before
any further action.
