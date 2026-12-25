---
title: Keep saved What If scenarios separate from operating evidence
status: Proposed
---

# AD-0065 · Save scoped process scenarios as hypotheses

- Human decision owner: Project maintainer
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

## Validation

Check persistence after restart, stale revisions, cross-company isolation,
input bounds, example labels, independent alternatives, keyboard and narrow
screens. Verify that changing monthly inputs does not rewrite earlier records.
