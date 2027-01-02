---
title: Operating model lifecycle across scopes
status: Accepted
---

# AD-0042 · Evolve a running business

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 1e65e7c21ce7d476a8beaa97f52de9e6531299c4
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local manual operating history and change plan comparisons.
- Dependencies: [group model](AD-0040-group-model.md) and [governed actions](AD-0041-governed-actions.md).

## First Implementation Slice

Start with a process blueprint, its Studio workflow revision and evidence
from a reviewed test. Allow optional strategy and configuration references.
Keep broader lifecycle modeling outside the first public Alpha release gates.

## Decision proposed

Model the operating business over time. A company can keep paying suppliers
while a new acquisition adopts its policies and a team tests another invoice
rule. A single phase field on a company or process loses that distinction.

A change plan identifies its owner, effective period, scope, baseline and target
revisions. Scope may be the whole group, a venture, one capability, a process
variant or a component. Keep independently changing parts linked by stable IDs.
A legal entity, ERP environment or workflow is never the identity of the company.

Offer three views wherever the user starts.

| View | What it shows |
| --- | --- |
| As-is | Operating revisions and dated observations, with gaps and stale evidence marked |
| To-be | Proposed revisions and assumptions in the selected change plan |
| Compare | Added, retained, replaced and retired work, dependencies, controls, owners, cost and expected outcomes |

Design, simulation and build activity attach to proposed revisions. Operation
requires evidence scoped to the actual company, revision, target and date.
A published workflow alone cannot prove a process is operating. For manual work
allow an accountable person's dated confirmation with its source. Keep simulation
estimates separate from observations. A partial rollout can have multiple
operating revisions across targets. Preserve superseded evidence for audit.

## Navigation and feedback

Keep actions in the company model beside the selected item. When filtering by
phase, count
distinct processes once in each matching phase and once overall. Show which
revision matched. For a group, summarize coverage and blockers. Never assign
every child the parent phase or infer that a company is live from a single asset.

After rollout compare the observed outcome with the original objective and
baseline for the same population and period. Record uncertainty. A reviewer can
use this evidence to propose another change or contribute a reusable blueprint.
Exclude local data, credentials and target bindings from shared designs.
Never deploy, write back or publish a proposal as a side effect of comparison.

## Validation

A parent acquires a subsidiary. Keep the parent operating on invoice review v1
and simulate v2 for the acquisition. Compare shared and local controls. Roll
out to one reviewed target. Verify both views after reopening, check that
unrelated subsidiaries are unchanged, and reject stale baseline changes.
Trace one observed measure back to the correct revision and goal. Repeat with
a company that has no ERP binding and make the missing evidence explicit.

## Local manual evidence

Record bounded UTC periods for an owner-confirmed manual process at a named
site or team. Preserve the source reference, observed control, reviewer,
company, process and blueprint revisions in an append-only local history.
Overlapping reports for a target use the most recently recorded correction
for the overlap only. Keep earlier reports visible. Outside a confirmed period
coverage is unknown. Never carry draft ERP settings into an observation.
Compare against the saved plan baseline and exceptions even if the current
design has moved. Keep these reports out of plan copies and exports.

## Portfolio coverage

Group comparisons use dated ownership and manual evidence with the current
catalog. Identify each shared source once across subsidiaries, retain local
variants and show distinct phase counts. Navigation by capability or component
selects related processes only. Never infer operation of a component from its
parent process. Show missing links and out-of-date evidence explicitly.
Read the saved local projections without calling live services or exporting
case details. Distinguish saved designs and simulation evidence from service
verification of build revisions and from reports of manual operation.

## Compare individual responsibilities and workflow links

Scope each component choice by company as well as object identity. A shared Studio URL does not merge the operating reports of two companies. The current map explains the design. For the selected day, distinguish owner-confirmed process responsibility, activity reported against the exact published workflow and visits to a related step. A step visit does not establish that its agent, app or skill ran. Keep case identifiers and event details out of group coverage.

Compare saved role and agent-task fields with their own baseline only where the company, process, design and applicable strategy revisions still match. A local plan changes responsibilities without proving any change to a deployed asset. Plans that have drifted remain visible but cannot supply a current component assignment.

A decision to keep the design on a current follow-up review can open a reusable receipt-check preview. Reconstruct it entirely from the bundled public starter and the prevention transformation. Preserve the source credit and parent hash. The download is a draft with no evidence of effectiveness, even when the review used observed cases. Never transmit the file or change workspace sharing as a side effect. Require service verification for a published workflow to count as the current revision of an observed sample.

## Rollout comparison

Use the same full company baseline fingerprint as Change plans when displaying
proposed assignments, reviewers and local policy exceptions. The date chooses
ownership and reported activity. It does not rewind the workspace baseline.
Keep stale proposals visible for review and withhold them from current comparisons.
Count each local variant once before filtering by phase. Separate owner reports
for earlier revisions, matching reports, mixed revisions and unknown coverage.
A nonmatching service reference is context only. A local report does not prove
completion at other sites. Count matching approved links separately from activity.

## Compare signed case verdicts with a quality goal

A saved operator review supplies a mapping to a company result. A separate
signed report covers individual verdicts only. Recheck the saved review,
company goals, process, publication and case scope after reading the reviewer
key. Show a temporary percentage-point difference only for complete, matching
verdicts in a closed, owner-mapped reporting period. A target comparison cannot
certify the operator's scope, attribute value to automation or measure savings.
Leave the journal, shared design and company result unchanged.

For reported invoice cases, resolve the Studio target from the saved company
journal and current published service link before and after a bounded read.
Use an exact owner-supplied run ID within the signed-in environment. Only
status and interval overlap cross back into the case view. No persisted join,
payload inspection, version inference or upgrade to independent verification.
An absent or ambiguous result stays unknown.
