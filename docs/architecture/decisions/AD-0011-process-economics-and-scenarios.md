---
title: "AD-0011: Process Economics and What-If Scenarios"
description: Estimate human and agent process costs, manage role rates, compare workload scenarios and recommend ROI improvements with explicit assumptions and evidence.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Finance reviewer and business-process owner
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob 1ec67ad3cd28
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P1 decision-support capability after the revision and review foundations
- Dependencies: AD-0002 revisions; AD-0003 access and authority; AD-0007 evidence

## Product Direction

Estimate process cost and ROI, recommend ways to improve ROI, and support what-if
analysis across execution frequency, data volume and operating assumptions.
Manage roles and rates so a process owner can compare human-led, hybrid and
agent-led variants on the same workload and outcome basis.

Cost optimization is not permission to weaken controls, replace an approved
workflow, change a model or make employment decisions. Agent-led variants still
include required human supervision, approvals and exception handling.

## Context

[AD-0007](AD-0007-evaluation-and-outcomes.md) defines observed case and outcome
evidence. It does not define a workforce-rate catalog, process-cost estimator,
scenario engine or reviewable economic recommendations. The existing recovery
example compares synthetic business alternatives, not total workflow ownership
cost or measured labor savings.

Keep prediction, scenario comparison, observed cost and independently reviewed
benefits separate. An intended outcome or shorter modeled activity duration is
not an observed financial return.

## Proposed Decision

Use deterministic, versioned calculations over explicit assumptions and approved
rate cards. An agent may explain results and propose changes; it may not invent
rates, measurements, causal benefits or missing workload distributions.

### Roles and Rate Cards

Maintain reusable business-role records with stable IDs, effective dates,
currency, rate unit, applicable geography or organizational scope, cost basis,
source and accountable owner. Distinguish salary-only, fully loaded, contractor
and overtime rates. Do not add overhead twice when a rate is already loaded.

Assign active minutes, expected visits and role requirements to process steps
for each variant. Track approval, supervision, exception, rework and maintenance
effort explicitly. Waiting time is not paid active effort by default, and
concurrent activities must not double-count the same person's time.

Separate estimated hours of capacity released, economic value of that capacity,
and realizable cash savings. Salary capacity does not become a cash saving
without a reviewed realization mechanism such as avoided overtime or contract
spend. Keep realization assumptions, adoption and ramp-up visible. Do not infer
headcount reductions or rank individual employees from this feature.

Role-level aggregate rates are the default; individual payroll data is neither
required nor appropriate in software work items or exported public packs. Apply
AD-0003 access controls to rate cards, assumptions and derived economics. Redact
or omit confidential rates from shared templates without silently treating them
as zero.

### Cost and Price Contract

Pin every estimate to process and blueprint revisions, the scenario and rate
card versions, billing period, currency, pricing date and price provenance.
Represent unknown, stale, unsupported and not-applicable values distinctly.

Include applicable model or platform consumption, tool/connector operations,
retrieval, storage, data movement, supporting automation, human review, failed
attempts, retries, fallback and ongoing operation. Separate one-time assessment,
implementation, integration, evaluation, training and change-management costs
from recurring support, licensing and consumption.

Use the verified billing meter for the selected Copilot Studio harness and
commercial arrangement. Do not assume direct-model token prices equal the
platform bill or add both prices for the same inference. Identify included
entitlements, allocated subscription costs, marginal overage and shared-agent
overhead separately; allocate a shared fixed cost once, not once per process.
Do not equate credits, tokens, actions and currency without a dated conversion.
Price changes produce a new estimate, not a rewrite of a reviewed baseline.

The selected GitHub Copilot harness documentation states that Copilot Credits
cover LLM tokens, tools/knowledge and the harness, including building, testing
and evaluation before publication. Include these design-time costs; do not use
standard-harness rates or assume that a review-only draft is free to test.

### Scenario Inputs and Outputs

Compare baseline human work, current automation, hybrid work and proposed
agent-led work on a common time window, case mix, quality requirement and scope.
Allow the process owner to vary:

- Initial cases per period, adoption rate, operating calendar and peak arrival rate
- Documents, pages, records, bytes and estimated input/output tokens per case
- Branch probabilities, loop bounds, pagination, batch sizes and expected visits
- Exception, retry, fallback, escalation and human-review rates and effort
- Concurrency, context limits, latency targets and platform capacity assumptions
- Role mix, effective rates, price cards, fixed costs and realization assumptions

Data volume can change retrieval, pagination, loop counts, context overflow,
batching and exceptions. Do not assume all costs scale linearly with case count.
Wall-clock duration, active labor time, throughput and capacity are different
outputs. A simple cost sensitivity calculation is not a validated queueing or
runtime simulator; report infeasible or unmodeled capacity limits explicitly.

Return cost per attempted case, expected cost per successfully completed case,
period cost, human effort, capacity released, cash effect, net benefit, break-even
and sensitivity to uncertain inputs. Use downside/base/upside scenarios or
evidence-backed distributions; never label an arbitrary range as a statistical
confidence interval. Retain shared assumptions and correlations between variants.

For each step, expected cost is expected visits per initial case multiplied by
per-visit consumption and active labor cost. A visit count already containing
retry or loop attempts must not be multiplied by those attempts again. Failed
and abandoned cases still incur cost. Unknown completion probability must not
produce a fabricated cost per successful outcome.

For an explicitly named period, let baseline operating cost be `B`, target
operating cost be `A`, and one-time incremental investment be `I`:

- Net benefit is `B - A - I`, before separately evidenced additional benefits.
- ROI on one-time investment is `(B - A - I) / I`, only when `I > 0`.
- Total-cost reduction is `(B - A - I) / B`, only when `B > 0`.
- Payback is the first period whose cumulative net operating benefit covers `I`;
  report not reached within the horizon rather than inventing a payback date.

Produce separately labeled economic and cash views with the same accounting
boundary. Do not count labor capacity in both views as cash or add a benefit
already reflected in reduced operating cost. Add revenue, risk or service
benefits only with a separate reviewed attribution basis. Reject mixed currencies
without a dated, explicit exchange-rate convention. Use decimal or scaled-integer
money, explicit units and documented rounding, not binary floating-point totals.

### Recommendations and Human Review

Rank feasible proposals such as smaller eligible models, reduced context,
permitted retrieval/caching, batching, deterministic rules, fewer avoidable
retries, targeted human review and process simplification. Cache or batch only
where freshness, isolation, permissions and target behavior allow it. Avoid
optimizing away mandatory approvals, segregation of duties or evidence.

Each recommendation records its candidate change, process/step and version,
expected delta and range, assumptions, implementation cost, quality and latency
trade-offs, affected controls, required evaluation and accountable approver.
Show status as proposed, reviewed, tested, adopted or observed with evidence.
No change and insufficient evidence are valid recommendations. Acceptance of a
forecast does not authorize a model switch, workflow publication or live action.

[AD-0012](AD-0012-inline-agent-model-optimization.md) owns per-inline-agent model
eligibility and evaluation. It consumes this economic contract and returns
evidence-backed candidates, not an automatic lowest-price routing policy.
[AD-0010](AD-0010-agent-365-process-mapping.md) supplies optional persistent-agent
participation references; a registry mapping alone cannot attribute billed cost.

[AD-0013](AD-0013-agentic-process-redesign.md) owns structural process alternatives
before generation. This economic contract compares those alternatives on the
same workload and accounting basis; a lower-cost estimate cannot override a
failed control, quality or target-capability gate.

### Decision Lab Comparisons

Present economic assumptions and results in the selected process/revision/variant
context, beside the applicable Process Design or Case Evaluation activity.
Recovery's incremental purchase/freight budget is a domain-specific sample input,
not the generic process operating-cost, model-budget or ROI contract.

Keep baseline, recommended alternative and user-selected alternative distinct.
When assumptions change the ranking, show the changed recommendation and metric
deltas without silently switching the user's selection. If that selection is
missing, stale, incompatible or infeasible, explain the state and require an
explicit valid choice before preparing a proposal. Merely highlighting a row
does not approve a recommendation or choose a generation revision.

Use a concise comparison summary with expandable calculation, assumption,
constraint and provenance detail. Show the denominator, period, units, currency,
rate version and estimated/observed state with the metric. Persist only scoped
scenario assumptions and compare equivalent workloads; unrelated process
navigation must not reuse another scenario's budget or ranking.

## Alternatives

- Token-only comparisons omit platform charges, human review and failure cost.
- Treating all released labor time as cash savings overstates the business case.
- A single annual run count conceals data-volume, branch and peak-load effects.
- Free-form model-generated arithmetic is not a reproducible estimate.

## First Implementation Slice

- [x] Define versioned role/rate, platform price, scenario, estimate and
      recommendation contracts using one synthetic process and currency.
- [x] Compare a human baseline and hybrid variant with residual review, fixed
      investment, usage charges, assumptions and source references visible.
- [x] Run a what-if grid for execution frequency and data volume, plus changes
      to exception/review rates; display unsupported capacity assumptions.
- [x] Generate one reviewable ROI-improvement proposal with deterministic deltas,
      quality/control gates and no automatic application.
- [x] Test dimensional units, zero volume, zero investment, missing/stale rates,
      currency mismatch, repeated costs, branch/loop/retry accounting, failed
      cases, inaccessible role rates and no feasible or beneficial recommendation.
- [x] Keep estimated, hypothetical and observed values distinct and link later
      measurements through AD-0007 without silently replacing the original estimate.
- [x] Test a changed budget that changes the recommendation while preserving
      the explicit selection, then invalidates that selection; show contextual
      deltas and block proposal preparation until a valid choice is confirmed.

Synthetic arithmetic fixture only: 100 cases per month, six active human minutes
per baseline case, two residual minutes per hybrid case, USD 60 per hour and
USD 0.50 usage per hybrid case give `B = 600` and `A = 250`. With `I = 1000`,
first-month economic net benefit is `-650` and ROI on investment is `-65%`.
Released capacity is 400 minutes. If none of that capacity is cash-realizable,
labor cash savings are zero and incremental monthly usage is a USD 50 cash cost.
These invented fixture rates are not a pricing quote or a customer ROI claim.

No customer payroll import, bill access, paid inference, live workflow change or
cash-savings claim is authorized by this slice.

## Implementation Notes

[Economics tests](../../../app/src/domain/economics.test.ts) verify versioned
rates/prices/scenarios, decimal micro-unit accounting, workload sensitivity,
residual human review, hard controls and separate cash/capacity results. Unknown
rates and completion probabilities remain unknown. Recommendation changes never
silently replace the explicit selection, and stale/infeasible choices block
proposal preparation.

[Route tests](../../../app/server/workspace-routes.test.ts) bound offline analysis;
[Decision Lab browser checks](../../../app/src/ui/decision-lab.browser.test.ts)
cover the explicitly synthetic modal cost comparator. It is not measured
economics for any selected blueprint, production rate administration or a
customer ROI result. Human acceptance, real prices and observed benefits remain
separate gates.

## Validation and Reconsideration

A reviewer must reproduce an estimate from its pinned inputs and explain which
assumption changes the decision. Reconcile a later estimate with actual billed
usage, human effort and observed outcomes before claiming realized savings.
Investigate variance and sample limitations; do not retrofit the baseline to
make an adopted recommendation look successful.

## Evidence

- [AD-0007: evaluation and outcome evidence](AD-0007-evaluation-and-outcomes.md)
- [AD-0005: verified target capabilities](AD-0005-capability-aware-generation.md)
- [AD-0003: accountable access and review](AD-0003-human-authority-and-review.md)
- [GitHub Copilot harness billing and cost components](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/billing-credit-overview)

The bounded calculations and synthetic fixture are implemented, not observed
business results. Product pricing and billing-meter compatibility must still be
verified for the selected target environment; the AD's later phases remain
unimplemented.
