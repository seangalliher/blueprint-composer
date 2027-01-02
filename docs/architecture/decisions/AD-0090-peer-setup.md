---
title: Compare recorded setup across existing companies
status: Accepted
---

# AD-0090 · Compare evidence across companies

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 98c63c6b70e9462884d60463cd8880ac36404d59
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #139
- Dependencies: AD-0088 and the local implementation overview

## First Implementation Slice

Use the most recent saved design for each selected company. Only compare distinct
Dynamics 365 targets with scoped evidence. Preserve separate observation and
import dates. Treat local names as references requiring human interpretation,
even inside one environment. A comparison choice applies only to that pair
until refresh, selection change or close. It grants no exception, approval,
deployment or baseline change. Show people responsible for linked processes.

## Validation

Exercise missing, contradictory and absent evidence, duplicate targets, mixed
environments, and the case where equal names denote different definitions.
Verify a temporary mapping clears and neither company's history changes.
