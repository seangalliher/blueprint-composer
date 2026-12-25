---
title: Preserve the synthetic checks behind invoice policy changes
status: Proposed
---

# AD-0059 · Reproducible local invoice comparisons

- Human decision owner: Project maintainer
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
