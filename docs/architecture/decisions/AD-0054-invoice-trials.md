---
title: Keep trial feedback with the reviewed company revision
status: Accepted
---

# AD-0054 · Rehearse the same invoice before and after a change

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 1d6514720c181e51e994283e7f1c93441bcb9c32
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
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

After a lost save response, read the local journal without resubmitting.
Only confirm a single matching append after the same prior review IDs.
Compare all normalized input fields including the original request and retry.
Keep notes visible while history is unavailable or has diverged.

## Validation

Rehearse one unit at $101.50 against $100. Preserve the original 2% result
through a switch to 1% and restart. Check that a second company's design
remains unchanged. Reject stale saves, duplicate submissions, altered
expectations on retry and portable suggestions with extra fields.
