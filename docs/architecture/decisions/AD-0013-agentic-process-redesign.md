---
title: "AD-0013: Agentic Process Redesign Before Generation"
description: Propose and compare evidence-linked process transformations for human, deterministic and agent execution before generating a reviewed Copilot Studio workflow.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Business-process owner, control owner and solution architect
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob a2b39584687d
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P1; design alongside the lifecycle foundations
- Dependencies: AD-0002 revisions; AD-0003 authority; AD-0004 proposal lifecycle;
  AD-0005 target capabilities; AD-0007 evaluation; AD-0011 economics
- Optional inputs: AD-0008 process packs; AD-0009 automation reconstruction;
  AD-0010 persistent-agent mappings; AD-0012 model recommendations

## Product Direction

Optimize the operating model before generating a Copilot Studio workflow. Do not
limit agent adoption to replacing human performers in an unchanged sequence.
Propose structural changes that become feasible or economical with agents while
retaining business intent, explicit controls and human accountability.

Apply the same redesign stage to procedure documents, manually maintained process
models, permitted BPM content and reconstructed Power Automate or Azure Logic Apps
automation. Imported or generated source models describe declared behavior, not
proof of actual performance, valid policy or permission to act.

## Context

Before the first implementation slice, generation produced one bounded source-linked
blueprint, and the draft compiler sequenced its existing inline-agent nodes.
Neither path searched alternative operating models or compared their
process-level value before native generation.

AD-0009 separates faithful automation reconstruction from a proposed agentic
variant. AD-0011 compares economic scenarios and AD-0012 ranks model assignments.
This decision owns the missing structural redesign stage and its selection gate.
Do not weaken source extraction to make a redesign appear to be documented fact.

## Proposed Decision

### Baseline, Goals and Invariants

Retain a versioned as-declared baseline with sources, owners, assumptions, inputs,
outputs, actors and known dependencies. Record any observed process evidence
separately. An owner supplies the outcome objective, acceptable risk, quality,
service target, budget and constraints; an agent cannot invent them.

Identify mandatory approval and segregation-of-duties requirements, authorization
boundaries, data residency and access rules, accounting and quality controls,
evidence obligations and failure/stop conditions. Distinguish a genuine business
dependency from a handoff or schedule that exists only because humans organized
the work that way. Unclear dependencies require review, not automatic removal.

### Candidate Operating Models

Offer three comparable classes of candidate, plus retaining the baseline:

1. Preserve: maintain the process and its responsibilities; propose bounded
   task automation where justified. Include a deterministic-automation comparator.
2. Augment: agents collect, interpret and prepare evidence while existing human
   decisions and responsibilities remain explicit.
3. Redesign: change sequencing, handoffs, task grouping, triggers, coverage or
   allocation between human, deterministic and agent work within approved bounds.

Do not force a different design for every class or choose the most agent-heavy
option. Return infeasible, insufficient evidence or no beneficial change when
appropriate. More agents and fewer humans are not optimization objectives.

Use typed, bounded transformation proposals rather than arbitrary executable
code. Each operator has an ID/version, applicability conditions, forbidden cases,
source-to-candidate step correspondence, expected benefit mechanism, affected
controls, required capabilities, verification checks and rollback implications.
Source documents and external research remain untrusted reference content.

Candidate operators include:

- Parallel evidence gathering only when data dependencies, read/write effects,
  source consistency, access, quotas and resource contention permit it
- Merge redundant context collection or administrative handoffs while retaining
  independent control owners, approvals and evidence boundaries
- Split deterministic calculations from agent interpretation and assign the
  smallest sufficient actor or tool, without replacing fixed policy with prompts
- Move from periodic batches to event-driven exception detection where trigger,
  freshness, capacity, service windows and cost constraints can be validated
- Prepare multiple recovery options for a constrained comparison before a human
  chooses; proposed alternatives must not execute competing real-world actions
- Expand assessment coverage where evaluation supports it, rather than treating
  agent availability as proof that every case can be handled correctly
- Route bounded routine work using validated rules and approved standing policy;
  retain required approvals and exception escalation, never model confidence alone
- Reuse permission-controlled case evidence across responsibilities without
  leaking context or treating a shared agent as independent approval

These patterns are not necessarily unique to AI. Record whether a benefit comes
from standard automation, removal of unnecessary work, agent interpretation or a
combination.

### Search, Evaluation and Selection

Search within an explicit operator set, candidate count, depth, time and cost
budget. Keep candidate provenance and reasons for rejection. An agent can propose
and explain changes; deterministic checks and accountable reviewers enforce
invariants. Do not execute generated code or make live tool calls to explore a
candidate. Any paid design/evaluation calls require separate approved budgets.

Bound inner retries and regeneration loops as well as outer search rounds.
Candidate archives can retain diverse viable designs, but a mandatory-control
violation is infeasibility, not a penalty that lower cost can outweigh. Feed
observable diagnostic results into proposal refinement; do not require private
model chain-of-thought or unrestricted traces as audit evidence.

Evaluate candidates in stages: source and structural consistency; control and
capability feasibility; synthetic case walkthroughs; workload and cost scenarios;
then separately authorized isolated runtime evaluation when warranted.
Reject missing or bypassed controls before scoring potential gains.

Use a common case mix and evaluation basis across baseline and candidates.
Include normal, exception, conflicting/missing-data, stale-state, concurrency,
timeout and duplicate-effect cases. Keep tuning and held-out cases distinct.
Repeated measurements and human judgment are needed for uncertain model behavior;
an agent judge, simulated success or graph schema alone cannot establish safety.

Compare cost per successful outcome, cycle time, active human effort, review load,
quality, risk and implementation effort through AD-0007 and AD-0011. Show trade-offs
and uncertainty rather than hide them in an unexplained weighted score. Use
validated measurements or explicit assumptions; do not invent durations, branch
probabilities or monetary savings. Shared fixed costs and labor capacity must
retain AD-0011's allocation and cash-realization distinctions.

Simulation is a conditional what-if result, not execution evidence or a causal
claim. Distinguish active effort, waiting and wall-clock time. An event-driven,
parallel or feedback design outside the current model/compiler contract remains
an unsupported proposal, never a silently flattened executable plan.

Each option presents a before/after process, added/removed/reallocated steps,
source correspondence, why agents change feasibility, unchanged controls,
assumptions, expected deltas, required model/tool/identity capabilities and tests.
The process and control owners select or reject an exact candidate revision.
Only that selected, validated revision can enter AD-0005 generation. Blueprint
selection, workflow creation, publication and business-action authority remain
separate. Keep the new GitHub Copilot harness in Copilot Studio as the only
workflow execution target.

### Decision Lab Experience

Expose Process Design in a contextual Decision Lab for the selected process and
blueprint revision. Show the retained baseline beside Preserve, Augment, Redesign
and no-change options, with changed steps, unchanged controls, assumptions,
capability gaps, evaluation evidence and economic trade-offs available for review.
Scope selection to an exact candidate revision; selecting a comparison row is not
an approval or a command to generate a workflow.

Case Evaluation, owned by AD-0007, tests normal and exception scenarios against
one of those designs using an explicitly configured domain evaluator. It does
not reuse recovery inventory calculations for arbitrary blueprints. The current
quality-hold Recovery lab remains a separate labeled sample until validated
scenario bindings exist. An unconfigured blueprint has an honest empty state.

Keep the active process, blueprint revision, variant and evidence mode visible
when moving between design, case evaluation, economics, workflows and results.
Preserve the user's scoped selection and filters, but invalidate selections and
results when their pinned revisions change. Surface blockers with the affected
step and a permitted next action. Generation uses a separately confirmed, current
candidate after capability and authority checks; it is not a side effect of
comparison, simulation or action-pack download.

### Learning and Reuse

After separately authorized adoption, compare observed results with the retained
forecast and baseline. Use variance and review feedback to propose a new version
or improve the operator library, not to self-modify a running process. A reusable
pattern must retain its applicability limits and evidence. Do not share customer
procedures, confidential rates or examples across customers without permission.

## Alternatives

- Translating the current procedure alone preserves inefficiencies and misses
  changes to the operating model.
- Prompt or model optimization alone cannot remove unnecessary handoffs or
  reallocate process responsibilities.
- Unrestricted agent-team search may violate controls, overfit benchmarks and
  increase costs without improving the business outcome.
- Direct self-modification mixes proposal, authorization and production operation.

## First Implementation Slice

- [x] Define baseline, invariant, transformation-operator, candidate, evaluation
      and selection records with exact source/process/policy revisions.
- [x] Use one synthetic quality-hold procedure to produce bounded Preserve,
      Augment and Redesign proposals, or explicit reasons a class is infeasible.
- [x] Include a structural transformation such as parallel independent reads and
      a removed administrative handoff, not only renamed nodes or model changes.
- [x] Preserve quality-release, spend and segregation-of-duties controls; reject
      candidates that remove approvals, reorder dependent writes or share evidence
      across unauthorized roles. Show a deterministic-only comparator.
- [x] Compare candidates on the same normal, rejected and missing-data cases and
      low/high workload assumptions, using reproducible illustrative calculations.
- [x] Compare structural redesign with faithful translation, deterministic-only
      simplification and same-structure agent/model tuning; record which changes
      specifically need agent interpretation instead of attributing all gains to AI.
- [ ] Record a human-selected candidate revision and an isolated generation gate;
      reject stale selections and unsupported target semantics without flattening.
- [x] Exercise the Process Design and Case Evaluation views using explicit
      process/revision/variant context; verify unconfigured and sample states,
      context switching, before/after inspection and stale-selection blockers.
- [x] Assert zero live source, ERP, tenant, model or native workflow calls in the
      fixture path. No production migration, publication or measured ROI claim.

## Implementation Notes

[Process-design tests](../../../app/src/domain/process-design.test.ts) verify
bounded structural operators, source correspondence, control/dependency guards,
comparators, reproducible synthetic costs and exact selection/generation gates.
Parallel or otherwise unsupported target semantics remain design-only, never
flattened into a runnable workflow. The selection contract is fixture-validated;
the unchecked human-selected-revision criterion still needs actual process/control
owner disposition. No fixture identity is recorded as that human acceptance.

Decision Lab shows any selected blueprint as its baseline. Process Design uses
explicit JSON configuration for its invariants and evaluation facts, not inferred
business semantics. Case Evaluation remains empty until a trusted, exact binding
exists; current authenticated bindings are TEST_ONLY. Separate synthetic samples
and the cost/model modals do not populate unrelated blueprint results.
[Route tests](../../../app/server/workspace-routes.test.ts) and
[isolated browser checks](../../../app/src/ui/decision-lab.browser.test.ts)
cover these boundaries.

Verified covers the offline implementation, not a human-selected production
design, paid search, native parallel execution or future live learning phases.

## Validation and Reconsideration

A reviewer must explain the changed operating model, trace its evidence and
controls, reproduce its comparison, and identify why it is preferable to simple
automation or no change. Reject proposals that improve a proxy while increasing
unacceptable business risk or hidden human work. Full quality-hold execution and
native parallel semantics remain outside the implemented first slice.

## Research and Adoption Gate

Evaluate open-source implementations and AI research for bounded workflow search,
dependency planning, evaluation feedback, simulation and constrained scheduling.
Record primary sources, paper/version dates, repository state, exact license,
what was inspected, benchmark limits and the pattern to adapt.

Public code or a paper is not permission to copy it. Verify code, data and model
licenses separately before dependency adoption, attribution or redistribution.
Use research patterns behind this product's canonical model, review and target
compiler; do not adopt another workflow runtime implicitly. No repository code
will be installed or executed merely to complete this research.

Initial candidate patterns are constrained graph operators informed by
[MermaidFlow](https://arxiv.org/abs/2505.22967v1), bounded workflow search informed
by [AFlow](https://github.com/FoundationAgents/AFlow), diagnostic evaluator adapters
informed by [GEPA](https://github.com/gepa-ai/gepa), and dependency planning informed
by [LLMCompiler](https://github.com/SqueezeAILab/LLMCompiler). Retain canonical JSON;
do not replace it with Mermaid or execute arbitrary evolved code.

Assess [OR-Tools](https://github.com/google/or-tools) for a later constraint-analysis
component. Treat [Prosimos](https://github.com/AutomatedProcessImprovement/Prosimos)
as a simulation reference pending license clarification and
[PM4Py](https://github.com/process-intelligence-solutions/pm4py) as a licensing-gated
future evidence option. [ADAS](https://github.com/ShengranHu/ADAS) contributes
candidate-archive ideas, not permission for untrusted code execution. The
[2026 survey](https://arxiv.org/abs/2603.22386v1) informs the separation of static
design, per-run planning and runtime adaptation. None is an approved dependency.

## Compare approval outcomes across revisions

Match named decisions by their unique label. For an unlabeled exit use
only a one-to-one link between destination steps. Flag ambiguous branches
for human review. Trace mapped actions as well as final outcomes until
the next visit to the same approval. Check for lost required work even
when both routes reach the same end.

Check sequential approvals as well as preparation tasks. If a proposed
reviewer shares a role with a preceding approval for the first time,
identify that step. If a designer maps two sequential approvals with
different roles to one approval, flag the combined decision even if its
role is new. Ignore parallel alternatives and work possible only after the
first visit to this approval. Preserve the original links for review.

A new reviewer on a route around the previous alternatives warrants a
responsibility check. Report that separately from a route with no reviewer.
An additional sign-off that still requires an original reviewer is not
a replacement. These are local reachability checks and cannot establish
that a person has permission to approve a transaction.
