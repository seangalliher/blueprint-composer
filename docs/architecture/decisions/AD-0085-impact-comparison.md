---
title: Compare handling effort and rework across sites
status: Proposed
---

# AD-0085 · Review effort and quality together

- Human decision owner: Project maintainer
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
