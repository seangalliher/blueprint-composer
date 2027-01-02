---
title: Reconcile operating reviews with separately signed case measurements
status: Accepted
---

# AD-0113 · Independent measurements for a saved operating review

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 727cac74bf7fbea36fdafbf0321f8ce70b72df71
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #22 and #118
- Dependencies: AD-0042, AD-0085, AD-0111

## First Implementation Slice

A company can authorize an independent records reviewer through a dedicated
machine policy. Invoice quality reviewers do not automatically receive this
authority. Offer a local scope file for a current closed review. Include
the site, eligibility rule, periods, pinned process and blueprint identities,
steps and eligible published links. Omit reported readings, costs, owners,
comments and case identifiers. Require deliberate export.

Verify a bounded signed statement locally against that exact scope.
Count distinct pseudonymous cases and sum recorded staff time and reopens.
Require an explicit completeness assertion for both periods. Match step
indices and any claimed execution references to pinned versions. Preserve
missing, disputed, matched and unconfigured states. Never infer outcomes
from run duration or infer a deployment from a manual case. Reject stale
readings and recheck scope after asynchronous policy access.

No outbound service calls, private signing keys, receipt persistence,
automatic decisions, cost claims or changes to operating history. An
attestation establishes what the configured reviewer signed. Trust depends
on the organization controlling the signing service and source coverage.

## Validation

Use disposable keys and synthetic cases. Exercise wrong policy, stale and
future statements, changed periods, repeated cases or executions, unknown
steps, mismatched revisions, partial evidence, local UI and accessibility.
Keep live acceptance open until an independent authority supplies evidence.
