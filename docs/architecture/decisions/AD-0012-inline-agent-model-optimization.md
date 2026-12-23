---
title: "AD-0012: Inline Agent Model Optimization"
description: Recommend the lowest expected process cost among eligible inline-agent models that meet evaluated quality, policy, capability and latency requirements.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Process owner, evaluation owner and target-environment owner
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob d7a7f971c862
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P1 optimization after capability and evaluation foundations
- Dependencies: AD-0002 revisions; AD-0003 authority; AD-0005 target capabilities;
  AD-0007 evaluation; AD-0011 economics

## Product Direction

Determine an appropriate model for each inline agent and recommend changes that
improve process cost and ROI. Different roles can use different models: a simple
classification step and a complex exception-planning step need not make the same
trade-off. Best means best among evaluated, eligible candidates under an explicit
workload and constraint set, not a claim of a universally optimal model.

## Context

The current compiler creates bounded, tool-free review agents. It does not
benchmark model candidates, optimize assignments or verify model changes as part
of the native artifact. Model-name familiarity and public token prices cannot
establish process quality or billed workflow cost.

Microsoft documents a model dropdown for a new inline agent in the selected
Copilot Studio workflow experience. That is evidence of a user-interface
capability, not proof that the current authoring adapter can set and read back
the model or that every model is available in the customer's environment.

## Proposed Decision

### Candidate Eligibility and Binding

For each node, pin the task contract, input distribution and volume, prompt,
knowledge/tool permissions, output schema, model ID/version or observed alias,
generation settings exposed by the target, and capability observation. Record
the available override scope and how the model is authored and read back.

Filter candidates using verified target support, context and output limits,
tool use, structured output, modalities, language needs, region, data-handling
policy, provider approval, availability, lifecycle and commercial eligibility.
Unknown support is not eligibility. Respect preview and external-provider
controls; do not enable models, cross-region processing or providers to make a
cheaper candidate eligible.

If per-node selection, exact version pinning or readback is unavailable, report
that constraint and remain advisory. Keep the current target and a recommendation
record; do not silently use a different runtime or fabricate a model pin.
An existing published agent can be externally owned and shared across workflows.
Its model setting is not a local inline override; any proposed shared-agent change
requires its owner's review and an assessment of every affected process.

### Evaluation and Objective

Use a representative, permitted evaluation set with source-linked expected
results, normal and exception paths, missing or conflicting information,
adversarial instructions and realistic workload sizes. Pin dataset and rubric
versions, sample counts, model configurations and evaluation time. Keep tuning
examples separate from held-out evaluation and repeat cases when needed to show
variability. Do not present one successful response as a quality guarantee.

Apply hard quality, safety, schema, tool-permission and latency requirements
before comparing cost. Use deterministic assertions and accountable human review
for safety-critical criteria; agent graders are supporting evidence, not the
sole safety judge. Measure unknown or missing outcomes explicitly.

Rank eligible configurations by expected total process cost per successful case
under the approved workload, using AD-0011's verified price and cost contract.
Include model/platform consumption, retries, fallback, downstream rework,
human escalation and review, and amortized evaluation/change cost. A cheaper
inference that increases manual review or failure may cost more overall.

Node-wise rankings are candidate recommendations, not proof of a globally optimal
process. Changed outputs alter downstream quality, branch probabilities, context,
latency and costs. Compare complete assignments for the affected process path
before recommending adoption, with an explicit search scope and budget.
Show cost-quality-latency trade-offs when no candidate dominates. Return no
eligible model or insufficient evidence rather than force a winner.

Use the selected Copilot Studio harness's billing meter. Building, testing and
evaluation can consume Copilot Credits before publication, so exploration itself
needs a budget and authority. Do not substitute standard-harness credit rates or
direct-model token prices for verified target billing. Preserve estimates,
captured telemetry and billed actuals as different evidence classes.

### Workload Scenarios and Recommendation Lifecycle

Evaluate per-node recommendations across AD-0011 scenarios for case frequency,
document or record volume, token/context size, branch/loop visits, cache state,
exceptions, retries, escalation and concurrency. Report context overflow or
capacity constraints, not a deceptively linear cost curve.

Each proposal identifies the affected node, current and candidate model binding,
benchmark results, quality/latency gates, expected cost and ROI delta, uncertainty,
price date, test budget, rollout scope, human reviewer and rollback conditions.
Recommendations can include leaving the node unchanged or using a deterministic
step through a separately reviewed process change.

[AD-0013](AD-0013-agentic-process-redesign.md) owns structural redesign, such as
changed handoffs, parallel evidence gathering and responsibility allocation.
Model optimization can inform those alternatives but must not silently change
the process structure or treat same-structure tuning as a redesign outcome.

Approval produces a candidate process revision and generation manifest, not an
immediate mutation of an approved native workflow. AD-0005 must verify save and
readback of the model binding. Any native evaluation, test run, publication or
execution still needs the appropriate separate authority and cost budget.
Runtime routing, adaptive model switching and fallbacks are not enabled unless
their target support and policy are independently verified.

Correlate later actual quality, latency, human effort and cost with the adopted
version through AD-0007. A model retirement, alias movement, new price, changed
prompt/tool, source change or shifted workload can invalidate a recommendation;
re-evaluate instead of silently changing the model. Preserve the earlier result.

## Alternatives

- One strongest model for every node ignores workload-specific cost trade-offs.
- The lowest token price can lose on failures, human effort or platform charges.
- Unconstrained model routing changes control and data boundaries at runtime.
- A model's own confidence score is not evidence that a quality gate is met.

## First Implementation Slice

- [x] Define node/model candidate, eligibility, benchmark and recommendation
      records linked to capability, dataset, rubric, price and process revisions.
- [x] Use synthetic offline measurements for two different inline roles and at
      least two candidates, showing why the recommended assignment can differ.
- [x] Reject the cheaper candidate when a required quality, policy or latency
      gate fails; include a case where human-review costs reverse the ranking.
- [x] Compare candidate assignments under low/high execution frequency and data
      volume, retaining end-to-end costs and explicit unsupported constraints.
- [x] Test no eligible candidate, missing/stale metrics, unavailable per-node
      selection, model alias changes, context overflow, prompt changes, correlated
      downstream errors, failed fallback and benchmark-budget exhaustion.
- [x] Produce a human-review diff and an isolated authoring/readback fixture.
      Assert zero paid model calls, live tests or native changes in this slice.

Synthetic ranking check: at USD 60 per review hour and ten minutes per review,
a USD 0.01 inference with a 25% review probability costs USD 2.51 per case before
other shared costs. A USD 0.05 inference with a 1% review probability costs
USD 0.15. These invented measurements test ranking logic, not model performance
or current platform prices; both candidates must first pass the same quality gates.

## Implementation Notes

[Model-optimization tests](../../../app/src/domain/model-optimization.test.ts)
verify offline per-role eligibility, hard quality/policy/latency gates, full
process costs, review-cost ranking reversal, affected-process checks, stale pins
and exact synthetic readback. They retain advisory/no-eligible outcomes and
explicit selection without automatically changing a model or binding.

The Decision Lab model comparator is an explicitly synthetic modal, covered by
[isolated browser checks](../../../app/src/ui/decision-lab.browser.test.ts), not
a live benchmark or a measured comparison for the selected blueprint. Native
model selection/readback and paid evaluation remain unverified future work.
This bounded first slice does not establish production optimization, and accepting
this AD does not change that.

## Validation and Reconsideration

A reviewer must reproduce eligibility and ranking from pinned evidence and
understand the choice per node and for the process as a whole. An optimization
claim must state its candidate set, constraints, workload and evidence limits.
Reconcile forecast benefit after separately authorized adoption before calling
it realized savings. Retain rejection and no-change outcomes.

## Evidence

Official documentation reviewed on 2026-09-11:

- [Inline-agent model selector and node evaluation](https://learn.microsoft.com/microsoft-copilot-studio/workflows-experience/agent-node-workflow)
- [Model availability and administrator controls](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/authoring-select-agent-model)
- [GitHub Copilot harness billing](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/billing-credit-overview)
- [AD-0011: role rates and process economics](AD-0011-process-economics-and-scenarios.md)
- [AD-0005: target verification](AD-0005-capability-aware-generation.md)
- [AD-0007: evaluation and outcome evidence](AD-0007-evaluation-and-outcomes.md)

Native node evaluation has documented scope and usage limits and uses the latest
test output; changing the node requires a fresh test. The evaluation grader's
model is not the node's selected model, and the documented evaluation experience
does not expose a custom grader-model choice. Verify these limits and permissions
before an online benchmark; no such benchmark has been run.
