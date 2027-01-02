---
title: Reuse a reviewed invoice limit from a local change plan
status: Accepted
---

# AD-0121 · Share a rule from a change plan

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob f1a0857a3a2670a2f0464c8ba159261417f17c00
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #124 and #142

- Dependencies: AD-0106, company change plans and local price simulation

## First Implementation Slice

Share a single reviewed invoice tolerance as a portable policy design.
Regenerate synthetic expectations from the proposed basis points alone.
Using the original comparison cases could reveal the source company's
threshold through the boundary examples. Omit the original plan, operating
evidence, approvals, names, source limits and all other edits. Export only
after an explicit preview and a fresh revision check.

An import must match the versioned synthetic design. Compare its expected
routes with the destination's saved baseline. Require an explicit choice to
stage an edit. Keep other edits intact and use the existing local save and
owner review. Import grants no approval, publication or deployment authority.

## Operating corrections

For a plan started from an operating impact review, recheck the exact review
and report coverage in the local store both at owner review and when preparing
a download. A correction can replace the decision without changing the design
fingerprint. Preserve the old plan for inspection. Offer a new plan from the
current decision when appropriate. Generate the export from the saved plan in
the same transaction as the evidence check. Never include review data.

## Validation

Test equivalent limits with different private histories, modified expectations,
unsupported versions, stale reviews and a second plan with unrelated changes.
