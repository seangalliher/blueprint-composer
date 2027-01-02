---
title: Save a measurement plan before rollout
status: Accepted
---

# AD-0108 · Prospective operating baselines

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob b9f614091dc674b6e0f651fac6fa6395a931eaf5
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #118 and #141
- Dependencies: AD-0105 and AD-0107

## First Implementation Slice

From a single reported operating day, save a local hypothesis and an
immutable performance baseline for one company, process and site. Include
the owner, measurement rules, case totals, source, planned adoption,
first follow-up window and review date. A strategic link, when chosen,
belongs to the baseline revision. Record currency and unit rate assumptions
separately from reported totals. Do not infer savings or activation.

When comparing the same baseline day with a later day, use the saved plan
and ask for reported adoption. Only a plan saved before reported adoption
qualifies. Require complete report coverage and exclude transition days.
Pin the original goal across model edits. Keep retrospective comparisons
distinct. Neither a plan nor a reported adoption establishes deployment.

## Read a rollout from the first follow-up

In the operating timeline, show the pinned baseline and the first eligible
review together. Preserve the recording cutoff, corrections and report
coverage used by followUps. Show planned adoption as a comparison to the
reported date, never as an observed event. Retrospective evidence supplies
its own transition dates. Missing dates stay unknown. Measure calendar
differences in whole UTC days.

Plot effort and reopening separately with labeled values and one scale per
measure across the selected series. Show the original decision and allow
keyboard navigation to the exact saved evidence and back. Keep insufficient
readings visible as gaps. Reuse the same adoption calculation beside a goal
revision without disclosing source text or treating a report as proof of
deployment.

## Validation

Exercise clock boundaries, changed revisions, corrections, company scope,
overlapping periods, missing totals, restart and installed accessibility.
