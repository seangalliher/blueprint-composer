---
title: Map existing assets to company processes without deployment
status: Accepted
---

# AD-0078 · Owner-maintained asset references

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob af3601598ecc04fecbb91b4867de4e3eb4032158
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #134
- Dependencies: AD-0076, AD-0077, company adoptions and process revisions

## First Implementation Slice

An AP lead knows their team uses a supplier agent, even if they cannot
inspect it in Studio. Let them record it once, then explicitly choose
where it is used. Give each local reference a generated ID. Same names
are valid. Only an explicit choice to reuse an existing ID represents
the same asset. Keep the provider, environment label and technical owner
separate from each use's business owner, responsibility and expected result.

Save in the local workspace, outside reusable blueprints, collections,
the sample tour, model requests and deployment contracts. A reference
confers no permission, remote identity, verification or operating evidence.
Do not merge with inline agents, registry entries or workflow annotations.
Users can record unassigned assets and remove a single use or forget a
disconnected reference. No remote reads or writes. Store business labels
only. Exclude credentials, URLs, payloads and real personal information.

Pin each association to a company adoption, process revision, blueprint
revision and optional step. Preserve outdated uses until reviewed. Require
the current revision and a new explicit choice of step before replacing
one. Keep concurrent edits from overwriting each other. A missing step
or a different adoption cannot silently become a process-wide assignment.

## Review after a process change

The cross-company review should show the current business owner and the
name of each linked local reference for this adoption. Include a short
local identifier to separate namesakes. If an assignment is outdated,
flag it for review and suppress its previous role and goal. Do not surface
provider details, service credentials or responsibilities for unrelated
companies. A proposed start change can affect downstream steps even when
the process diagram still has the same arrows.

## External agent steps on a saved workflow

Recognize the [Studio connector](https://learn.microsoft.com/en-us/connectors/microsoftcopilotstudio/)
by the exact provider and operation. Distinguish ExecuteCopilot and
ExecuteCopilotAsyncV2 from inline agent definitions. Show the step number,
branch and wait behavior in the local comparison. Do not retain invocation
parameters, agent IDs, prompts or responses. Never match an asset by name.
A connector step can be skipped. Its presence establishes neither a specific
callee nor execution. Earlier generic connectors require a fresh map.

## Identify a Cowork step locally (#134)

Allow an owner to point a workflow-to-task assignment at a generic connector
or unrecognized action after checking the step in Studio. Bind only the
snapshot ID and step number to that assignment. Check the latest snapshot,
current assignment, target and asset revision in the save transaction.
Do not classify a name as a Cowork invocation. A newer snapshot requires
another review even if its steps look identical. Replacing the assignment
drops the selection. Never export the selection as execution evidence.

## Identify an external agent call locally (#134)

An owner can identify a specific call in a workflow that calls an external
agent. Use the same snapshot and assignment checks as the Cowork reference
but a separate field and action. Only recognized external agent calls qualify.
Show the branch and whether the workflow waits. Inline agents, generic
connectors and agents that start the workflow cannot serve as that call.
The owner supplies the association. The definition cannot confirm agent
identity or execution. Recheck after each new snapshot.

## Validation

- Map one agent across two companies with different goals and a namesake
  in the same workspace. Reopen and trace the correct process in each.
- Change a design. Verify an earlier use needs review, remains removable
  and cannot be saved with an invalid step or against the wrong company.
- Reject stale concurrent edits, unexpected fields and duplicate uses.
  Confirm unlinking one company preserves the other and the source.
- Exercise the empty view, keyboard navigation and narrow layouts.
  The sample tour must not load workspace references.
