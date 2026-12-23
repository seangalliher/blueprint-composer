---
title: "AD-0007: Evaluation and Outcome Evidence"
description: Correlate process versions, native artifacts, human decisions and observed case results without turning projections into performance claims.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Product owner and business-outcome reviewer
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob 9ff106294fd3
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: In progress (reviewed baseline worksheet pending)
- Priority: P0 evidence contract; staged delivery
- Dependencies: AD-0002 revision identities; AD-0003 evidence access

## Context

The product has deterministic tests, authoring verification, captured read evidence
and synthetic economics. Intended metrics are correctly labeled as goals. It
does not yet correlate real cases, human reviews, native runs, actions and observed
outcomes. This limits both safety assurance and the business case for adoption.

## Proposed Decision

Create a typed case and event ledger linked to exact process, blueprint, native
artifact, policy and test revisions. Evidence records source, observation time,
correlation, access scope and quality state. Keep requested, predicted, attempted,
observed and independently verified results distinct.

Define separate evaluations for semantic fidelity, unsupported rules, source
coverage, authorization, tool behavior, recovery and factual claims. Agent graders
can assist but are not the sole judge of safety-critical behavior. Treat native
tests, isolated tests and recorded replay as different evidence classes.

Measure active human effort, waiting, rework, latency, execution failures, policy
violations, duplicate effects and attributable cost. Outcome definitions require
units, baseline, measurement window and owner. Import mining or runtime evidence
through verified read paths; do not build a general mining engine.

[AD-0011](AD-0011-process-economics-and-scenarios.md) consumes this evidence for
versioned role/rate estimates, scenario comparisons and ROI recommendations.
Predicted labor capacity is not cash savings, and a forecast is never overwritten
with actuals. [AD-0012](AD-0012-inline-agent-model-optimization.md) adds per-node
model evaluation and process-level cost/quality checks. Agent participation from
[AD-0010](AD-0010-agent-365-process-mapping.md) can support attribution only when
case and usage correlation exists; registry presence does not prove an effect.

### Contextual Decision Lab

Provide Case Evaluation within a Decision Lab scoped to an explicit process,
blueprint revision and, when relevant, a proposed design variant. Keep this
separate from AD-0013's Process Design comparison: a choice between recovery
actions for one incident does not redesign the process itself.

An evaluation configuration identifies its supported process/use-case family,
input and output schemas, units, rules and hard constraints, evaluator ID/version,
metrics, provenance and access requirements. A scenario instance pins that
configuration, its inputs and the exact process/blueprint revision. Do not infer
an executable evaluator or binding from a blueprint title, diagram or agent text.

The original Recovery view is an explicitly synthetic quality-hold sample. Its
inventory, demand, clearance, reservation and USD rules are not universal
blueprint semantics. Until a validated binding exists, present it in a separate
sample context rather than carrying it into another blueprint's workspace.
An unrelated blueprint must show No scenario configured, with a permitted setup
or sample-opening action, rather than silently displaying the recovery example.

Expose distinct no-configuration, unsupported-evaluator, missing-input,
access-denied, stale-revision, evaluated and failed states. Changing process or
blueprint context must clear or restore only that context's scenario, selection,
budget and results. An input or evaluator revision change invalidates the current
result; preserve any earlier result as a dated observation, not a current forecast.
Block stale or incompatible results from proposal preparation and generation.

Use normal, exception, rejected and missing-data cases to inspect a selected
design. Label synthetic, captured, simulated and observed evidence explicitly.
A captured input is not a verified current fact, and a hypothetical result is not
a business outcome. Multiple evaluators may share a UI shell, but their validated
domain logic, units and decision criteria remain explicit and distinct.

Proposed action packs identify the process/blueprint revision, scenario and
evaluator versions, input snapshot, selected alternative, constraints and evidence
state. Preparing or downloading a pack does not edit a blueprint, grant approval,
create a Copilot Studio workflow or execute an action. Preserve a supported
sample's behavior without treating fixture-only lab bindings as production
evaluator configuration.

Separate a workspace evidence register from evidence correlated to the active
process/blueprint/case. Uncorrelated node tests or historical ERP captures remain
workspace observations, not proof for whichever blueprint happens to be selected.
Show the supported claim, evidence kind, observation date, correlation and stale
or missing state beside the result; a record count is not an execution-success
metric. No case evidence is an honest empty state, not an inferred successful run.

## Alternatives

- A dashboard of generated model counts measures activity, not value.
- Agent-generated savings estimates cannot establish a baseline.
- Raw traces without process/version linkage are difficult to review or compare.

## Consequences

Store redacted observable decisions and tool evidence, not private model
chain-of-thought. Unknown or inaccessible telemetry remains explicit. A captured
manifest is an acceptable initial source if its provenance is retained and it
is not presented as live monitoring.

## First Implementation Slice

- [x] Define case, observation and evaluation records with exact revision references.
- [x] Import a bounded evidence fixture with duplicate and out-of-order handling.
- [x] Display intended versus observed metrics without inferred success defaults.
- [x] Test missing evidence, unknown run state, changed blueprint, mixed currencies,
      redaction, duplicate events and falsely claimed execution.
- [ ] Prepare a baseline worksheet and acceptance protocol for one reviewed process.
- [x] Bind Case Evaluation to an exact process/blueprint revision and explicit
      evaluator configuration; distinguish it from Process Design and sample labs.
- [x] Test switching from quality recovery to invoice or equipment blueprints,
      unbound and unsupported configurations, missing input, denied access, changed
      scenario/evaluator versions and stale results. No unrelated sample or budget
      may carry across contexts; exported proposals retain exact lineage.
- [x] Distinguish workspace observations from process/case evidence in the UI;
      test unrelated historical records, missing correlation and empty results
      without implying execution of the selected blueprint.

No native run, telemetry API availability, cost exemption or ROI improvement is
asserted by this slice.

## Implementation Notes

The technical evidence ledger, scoped observations, worksheet export and explicit
evaluator contracts are implemented. [Evidence tests](../../../app/server/evidence.test.ts)
cover correlation, redaction, late events, false-success rejection and a
review-pinned worksheet whose unknown baseline values remain unknown.
[Case-binding tests](../../../app/src/domain/decision-lab.test.ts),
[route tests](../../../app/server/workspace-routes.test.ts) and
[isolated Decision Lab checks](../../../app/src/ui/decision-lab.browser.test.ts)
verify exact context and empty/unavailable states. Case Evaluation stays empty
until an explicit trusted binding exists; authenticated success is TEST_ONLY,
not organizational authentication. Recovery remains a separate synthetic sample.

The unchecked criterion needs an actual process owner's reviewed baseline and
acceptance protocol; an exported fixture worksheet cannot supply them. AD-0007
remains in progress. The separately authorized observed-outcome pilot and human
acceptance also remain open despite the completed technical checks.

## Invoice outcome reconciliation (#22)

A workflow run does not establish that the invoice decision was correct.
Allow an independent controls system to attest a cohort's verdicts. The
Windows machine administrator must first register a company-specific
Ed25519 public key controlled by that system outside the personal workspace.
The operator must have no access to the signing key or the machine policy.
A self-administered installation cannot establish that separation.

Compare a detached, signed report with one retained observed cohort. Bind
the company, process and blueprint revisions, published deployment and
service revision, population, pseudonymous case IDs, scenarios and ordered
event steps and timestamps. Show mismatches and missing verdicts separately.
Only a matching case verdict can corroborate reported quality. No signature
verifies cost, duration, causality or a business goal. Never promote the
underlying operator submission, a synthetic sample or an entire improvement.
Do not persist uploaded receipts or copy verdicts into reusable patterns.
A new check must read current machine policy again. Without an independently
administered source the observation remains unverified.

## Validation and Reconsideration

A reviewer must trace a displayed outcome to the case, action, human authority
and observed result. Measure a manual baseline and repeated authorized cases
before publishing improvement claims. Keep small-sample limitations visible.

## Evidence

See [current evidence and outcome types](../../../app/src/domain/contracts.ts) and
[Power Automate process mining](https://learn.microsoft.com/power-automate/process-mining-overview).
