---
title: Compare recorded setup across existing companies
status: Proposed
---

# AD-0090 · Compare evidence across companies

- Human decision owner: Project maintainer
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
