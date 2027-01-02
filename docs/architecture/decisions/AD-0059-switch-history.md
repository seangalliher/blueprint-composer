---
title: Preserve the synthetic checks behind invoice policy changes
status: Accepted
---

# AD-0059 · Reproducible local invoice comparisons

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 87399dcb12f45f8410f0f15d984ed2e932c9387b
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local invoice rule switches
- Dependencies: Company adoptions and the two supported AP-SOP-014 policies

## First Implementation Slice

Save the fixed suite version, both sets of expectations, input lines and
observed routes in the same SQLite transaction as the company revision.
Keep both process and blueprint revisions, company design versions, the
responsible role and aggregate peer coverage. Do not retain peer identities
or other companies' records. A failed transaction cannot leave a successful
check behind. Earlier changes have no reconstructed results.

Load this history on request for the adopted company process. Keep it out
of the design fingerprint, public blueprint and trial expectation export.
A local result describes a point in time and confers no deployment authority.

## Validation

Switch in both directions and reopen after restart. Verify the baseline,
cent boundaries, receipt and prior posting controls. Check company isolation,
rollback, no fabricated backfill and the installed Business Core walkthrough.
