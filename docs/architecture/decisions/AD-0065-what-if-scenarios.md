---
title: Keep saved What If scenarios separate from operating evidence
status: Accepted
---

# AD-0065 · Save scoped process scenarios as hypotheses

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 93ee68bb88fb1bd0e98cc0cfe89d902617140dbc
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Private scenarios stay private. Public example costs and scenarios on the website are tracked in #232.
- Delivery status: Proposed local comparison history under #123
- Dependencies: AD-0064, company assignments and blueprint revisions

## Context

People need to revisit estimates after reviewing a process with a colleague.
An example, a team estimate and an observed outcome have different meanings.
A company may use the same underlying design as another organization.

## First Implementation Slice

Save monthly assumptions only following a named, explicit action. Keep the
model version, which inputs were edited, company, process and design revisions
with each scenario. Validate scope and numbers in the local service. Reject a
stale save. Keep older scenarios read-only and offer reuse only on the exact
revision. Never overwrite a saved alternative. Show how the leading AI and
non-AI options compare in each scenario. Do not compare unlike populations
as if they were competing implementations in the same business case.

Keep the guided sample and single-route walkthrough disposable. Do not upload,
deploy or include estimates in outcome records or public blueprint exports.

## Read-only check against a case sample

A process owner may examine minutes of effort per case alongside a prior
projection in the target review. Compare only a selected option for the
same company, process and blueprint revisions, saved before the sample.
Require explicit estimates for the effort inputs, confirmation of the
cohort and method, complete operator data and a matching Studio check
after the last event. A scenario does not identify a deployment, so the
owner must confirm that the implementation matches. No automatic choice
of the closest option. Neither side updates the other. This check cannot
certify case evidence, assign causation, change a target or claim savings.

## Validation

Check persistence after restart, stale revisions, cross-company isolation,
input bounds, example labels, independent alternatives, keyboard and narrow
screens. Verify that changing monthly inputs does not rewrite earlier records.
