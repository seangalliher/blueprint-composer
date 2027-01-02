---
title: Plan process grouping without execution authority
status: Accepted
---

# AD-0033 · Process agent references

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob cb62a2e28a900ff195a8d8a7c64a98c1e2086fc0
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Drafts are never published from here. This limit covers the first slice, not the direction in AD-0124. Accepting this record authorizes no write to a sandbox.
- Delivery status: Sandbox draft adapter under validation for #10

- Dependencies: AD-0014, exact environment and asset identity, read-only service discovery

## First Implementation Slice

A process agent can describe a business outcome and reference existing
workflows or agents. A reference must never authorize an invocation. Inline
agents belong to their workflows and do not have standalone asset identities.

Start with a local preview built from a reviewed goal, an ordered list of
steps and verified asset references in one sandbox. Pin the environment,
process and blueprint revisions, step mapping, asset identities and revisions.
Recompute the scope after fresh reads. Discard approval when anything changes
or the review expires. Require a new explicit confirmation for each operation.

The observed Studio contract allows implicit publication on legacy creation.
Always set publish to false. Omit account configuration, authentication
changes, Work IQ, execution and sharing. Do not infer a write grant from a
successful read. Read the process-operations guide and action schemas in the
selected environment before preparing a definition.

The preview provides no write authority. The separate adapter
must persist intent before sending a request, consume authorization once and
reconcile unknown outcomes by readback before retrying. Verify the saved
asset list against the preview. Keep operational inspection separate from
business outcome verification under AD-0007.

## Offline confirmation

Pin the local company identifier alongside the process and blueprint revisions.
Keep the company identifier and sign-in key out of the Studio payload. The
in-memory review expires after three minutes. Consume it on the first attempt,
including a refusal or a mismatch. A successful local confirmation returns
only an unpublished draft. The service adapter requires fresh server evidence,
a separate policy grant and durable reconciliation.

## Connected preview

In Portfolio, open Workflows and expand **Preview a Studio process**.
Choose up to ten Composer-verified workflows for the current blueprint
in one sandbox. The server checks the company assignment, sign-in,
process guide and creation schema. It reads each definition afresh
and requires the returned environment, workflow ID, revision and owned
fields to match. A pending publication blocks the preview.

The ordered view shows coverage by inline agents and configured decision
rules. Uncovered steps may still have automation outside the retained
plans. This view does not certify execution or replace the branching
blueprint. Standalone creation remains pending.
Changing the selection or name discards the result. Draft writes must
repeat verification and obtain a separate confirmation.

## Independent process inspection

Allow a person to enter a saved process agent ID in the connected sandbox.
Keep this separate from local blueprint adoption. Require the approved tool
inventory and a fresh read-only, non-destructive inspect contract. Check the
account, environment and process identity before displaying results. Limit
the query to seven days and twenty recent runs per workflow. Do not page
through assets. Flag partial evidence and unknown values. Keep only aggregate
percentages in the transient view. Never infer business success, bind a
local process, or retain raw runs, credit figures or diagnostic messages.

## Compare a saved Studio definition

An optional saved process agent ID requests a fresh read in the selected
sandbox. Require an unchanged tool descriptor, a non-destructive read-only
get action, and the same account and environment throughout. By default read only the
definition and revision. Recheck the local company assignment, process,
blueprint, and each workflow revision under the same conditions as preview.
Compare display name, process name, goal, ordered steps, references and
schema. Treat extra fields as a difference. Do not return remote definition
text, step labels or instructions to the browser. A match is a point-in-time
comparison, never evidence of execution, ownership, publication or permission.
An ordinary comparison stores no association. No process is created or updated.

## Standalone references in a saved definition

Use the existing process definition read to distinguish references to
standalone agents from the inline agents of a verified workflow. Return
only per-comparison ordinals and step positions. Join a saved step to a
local step only by a unique ID and identical label. Show moved steps in
their respective positions. Never guess when the reference list is missing,
ambiguous or malformed. A schema name and an ID are different keys unless
the service resolves them. No identifier, agent definition or role text
leaves the server. This read grants no permission to invoke or link an
agent and cannot establish that it is available. A reference absent from
the local workflow projection remains a difference and blocks kit export.

## Portable setup after comparison

A reviewer may download a process kit from an exact comparison. Keep the
Studio association out of the workspace. The kit records a historical
match, time and workflow count for the local process and blueprint
revisions. Compare each selected reference with its local verified link
and revision before packaging. Exclude sandbox, account, workflow and
process agent identifiers from the grouping note. Keep the ordinary
offline kit unchanged. The ordinary evidence excerpts can still contain
private information and must be reviewed before sharing.

The receiving owner must recreate or locate the process in their own
environment and check references again. The note carries no service
authority. It provides neither proof of current state nor instructions
for an agent to invoke a workflow.

## Optional linked asset check

An explicit selection for a particular saved process can include asset
states in that same sandbox get request. Use the recorded guide's status
vocabulary. Treat the response layout as provisional until a live check.
Join by unique typed identity only. Incomplete or ambiguous evidence stays
unknown. Return only per-kind ordinals and bounded states. This separate
snapshot cannot alter the definition comparison, enter a kit or authorize
execution. Never retry an unread asset automatically.

## Performance from the portfolio

With separate opt-in, inspect a saved process only after a fresh exact
comparison. Read the definition again after inspection. Reject revision,
identity, account or definition changes. Recheck the local projection before
returning aggregates. Never attach the seven-day window to a specific
workflow version. It may include executions before the current design.
Keep the results ephemeral and out of portable kits. Inspection confers no
authority to run or modify an asset.

## Recovery after interrupted creation

Reserve one durable SQLite row per sandbox and local process before
dispatch. A single insert consumes the confirmed review and reserves the
slot. Reject competing reviews even when the company, name or version
changes. Store digests of the scope, operation and receipt, plus timestamps.
Keep raw Studio IDs, sign-in keys, instructions and definitions out of this
journal. Never clear a reservation on timeout, cancellation or restart.

A user can reconcile a pending row by explicitly selecting the saved
process to check. Require current sandbox access, matching workflow
revisions, the original scope and a fresh exact saved definition. The
receipt binds the supplied process ID and returned revision. It proves
the selected equivalent exists, without attributing its creation to a
specific request. A different or missing record leaves the slot blocked.
A confirmed match also blocks duplicate creation. This version provides
no reset or automatic retry. The reservation must succeed synchronously before sending a creation request.

## Unpublished draft dispatch

Only the interactive application can request one workflow-backed draft.
Keep probe, generic authoring and evaluation grants unchanged. Require a
separate explicit review request and one confirmation naming the sandbox,
process and all workflow IDs and revisions. Bind the rendered definition,
company, process, account and workflow scope to a server-held review. A
new review replaces the prior one. Consume it before any repeat checks.
Recheck the guidance, creation schema, account, workflow revisions and
workspace. Use the policy and synchronous before-send reservation. Refuse
additional fields, publication, account setup, invocation and linking
after creation. Standalone agents still need independent identity checks.

Use the returned ID for fresh readback. Record an exact definition match
without implying publication state or successful execution. Keep an
unconfirmed result blocked even after an error. A returned ID is a lead
for reconciliation, never evidence on its own. No actual sandbox write
is authorized by this decision. A live test needs separate approval.

## Standalone agents selected for a step

The operator can name a saved agent ID for a local agent step. Read the
outline only through a reviewed read-only action in the same sandbox.
Require matching environment and agent IDs, an unambiguous bot schema name
and a revision. The outline response format still needs sandbox validation.
Refuse unrecognized responses. Never forward instructions or skill files.

Use the schema name for Studio references. Show only the operator-provided
ID, a revision fingerprint and local step mapping in the review. Bind all
three and the resolved schema to the one-use confirmation. Recheck before
sending and after creation. A reference confers no invocation rights. Do
not imply that the referenced agent replaces the workflow's inline agent.
Keep standalone references out of workflow-only portable kits.

## Validation

Use synthetic references to verify that the preview matches the discovered
creation schema. Reject ambiguous mappings, stale revisions, mixed environments
and any publish flag supplied by the caller. Before live authoring, test
one-time confirmation, failure recovery and readback in an authorized sandbox.
