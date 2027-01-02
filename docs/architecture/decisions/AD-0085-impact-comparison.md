---
title: Compare handling effort and rework across sites
status: Accepted
---

# AD-0085 · Review effort and quality together

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 2f131b95ee41a1b26e039abe7de7a24a1db9ed00
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #118 and #141
- Dependencies: AD-0066 and the independent evidence review in #22

## Context

A faster invoice review can send more work back to accounts payable.
A large site can also hide a regression at a small one. The model needs
to retain both effects when an owner reviews a rollout.

## First Implementation Slice

Use a local, read-only calculation over explicitly supplied aggregates.
Keep the source, adoption date, site, environment and operating revision
with each comparison. Pool compatible counts and totals only. Block
incomplete cohorts and retain all site warnings. Use one optional
unchanged reference site for a descriptive comparison of trends.

Treat the inputs as assertions. Never infer rework from a deviation or
handling time from the duration of a flow. A later integration must bind
the figures to versioned case evidence before displaying verified results.
No change to journal storage, deployment permissions or goal values.

## Validation

Check the invoice example, scope mismatches, corrections, partial rollout,
zero denominators, an unchanged reference and a masked local regression.
Never infer realized savings or causation.
