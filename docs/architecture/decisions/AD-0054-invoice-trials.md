---
title: Keep trial feedback with the reviewed company revision
status: Proposed
---

# AD-0054 · Rehearse the same invoice before and after a change

- Human decision owner: Project maintainer
- Delivery status: Local simulation only
- Dependencies: [AD-0053](AD-0053-invoice-alignment.md), [AD-0052](AD-0052-invoice-simulation.md)

## First Implementation Slice

Use one fixed synthetic line and a reviewer-selected expected route. Derive
the simulated result from the saved adoption on the server. Record the company,
process, blueprint, linked price step, saved design and versions alongside
the role, feedback and decision. Retain previous attempts and require a fresh
review for each replay. Reuse the original expectation when retesting.

Store the journal locally. Do not add it to community exports or conformance
metrics. A portable suggestion contains only the versioned case and a choice
of route. Review the suggestion before saving a new local entry. Never import
a decision, reviewer, target, free text or reported execution result.

Connected trials require separate authorization and evidence. Local results
cannot establish sandbox readiness, approve a change or trigger deployment.

## Validation

Rehearse one unit at $101.50 against $100. Preserve the original 2% result
through a switch to 1% and restart. Check that a second company's design
remains unchanged. Reject stale saves, duplicate submissions, altered
expectations on retry and portable suggestions with extra fields.
