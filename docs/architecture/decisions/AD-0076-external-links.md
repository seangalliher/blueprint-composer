---
title: Map existing Studio workflows to company processes
status: Accepted
---

# AD-0076 · Map workflows from either direction

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 083de047d2cf3ade208f716b1ae8e820404eda9e
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #133
- Dependencies: AD-0068, versioned process catalog and company directory

## First Implementation Slice

Offer the same explicit read-only Studio discovery from process registration
and from the portfolio inventory. A person chooses an environment-scoped
workflow ID and confirms the receiving process, company context and outcome.
Keep the inventory and session checks transient. Reuse the existing process
link and optimistic version check. A link is a user assertion about business
purpose. It grants no publishing rights or verification status.

Support many processes using the same workflow. Never merge by name. Do
not infer a Cowork task, owner, blueprint match or business impact from
the workflow title. Unlinking changes only the local process record.

For a user-linked workflow, let the process owner declare the relevant
step, trigger and invoked components independently. Scope these notes to the
specific process link and blueprint revision. Preserve them with the local
process history. Exclude links from portable blueprints. Never execute notes
or treat them as Studio observations. Require goal review after a revision.

## Comparing consecutive inventory reads

Show transient differences for linked and unlinked workflows on explicit
refresh. Match unique valid IDs only within the same account session,
environment and company context. Reset on a failed read or changed scope.
Never infer deletion from a missing row, creation from new visibility, or a
service change from local registration. Mark incomplete inventories and
unknown versions. Keep the comparison in the picker without storing a second
inventory or changing assignments.

## Reviewing a link after blueprint changes

An earlier owner link stays historical until a person chooses its new
step or the whole current process, reviews the task names and confirms
the local revision. Never guess the step from a reused identifier.
Require the same company assignment, process version, blueprint ID,
old and current blueprint revisions and exact saved URL within one store
transaction. Preserve the original link date and history. Carry no
Studio verification or lifecycle claim to the new mapping. Only
owner-linked references qualify. A Studio refresh is a separate action.

## Company delivery review

Group saved Studio references by environment inside each company process.
Keep the same workflow name visible in multiple targets. Distinguish the
local blueprint revision, the service revision recorded on the link and
the later observation (which may only report a difference). Unknown or
unversioned revisions cannot establish a published version. Show the
owner's trigger category separately from named tasks and the runtime
comparison. Keep free-form start rules out of company projections.

## Workflow purpose and operating evidence

Use the model's existing revision checks for company, process and design.
Show separate objectives even when names repeat. Scope case history by
company, process, blueprint and Studio environment plus workflow ID. Link a
review only through the current model revision and result ID. An owner link
can show reported cases as context but cannot establish service verification
or causation. Keep simulated and other workflows' samples outside the
workflow-specific operating view. Reuse the process scorecard for the
broader evidence.

## Explicit definition inspection

Keep inventory refresh separate from reading a linked workflow's definition.
Check the saved process revision, link identity, signed-in session, target
environment and approved Studio contract. Discard the result if scope
changes. Inspect only the selected definition on demand with a fresh read.
Return a timestamp, fixed trigger classification, bounded recurrence values
and counts of recognized operation types. Do not send raw definition fields,
names, identifiers from actions, connection details or inputs to the client.
No imported blueprint, retained report, execution or service write.

Show what the definition declares alongside the owner's annotation and
current blueprint. Show unknowns for ambiguous starts. A connector used
inside a workflow is distinct from its trigger. Treat an ERP MCP operation
separately from a direct record lookup. Limit comparisons to the fields
actually inspected. Avoid claims about live activation, work performed,
cost, permissions or the identity of an invoked Cowork task.

## Reviewing the inventory

Join the visible Studio inventory to local process links by environment and
workflow ID. Use registration across the workspace to distinguish unlinked
workflows from those outside the current company filter. Show sharing and
differences only for the processes in view. Never infer deletion from a
missing row. A user can open the exact local process link without writing
anything. A duplicate service identity is ambiguous even when names differ.

## Validation

Exercise duplicate names, preview and standard URLs, duplicate prevention,
a changed account, partial results, an invalid ID and a second company
using the same workflow. Verify the only mutation is the selected local
process save. Verify sample mode stays disconnected.
