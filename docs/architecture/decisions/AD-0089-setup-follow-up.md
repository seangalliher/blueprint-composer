---
title: Preserve private follow-up decisions on configuration differences
status: Proposed
---

# AD-0089 · Record local follow-up without changing a baseline

- Human decision owner: Project maintainer
- Delivery status: Proposed for #139
- Dependencies: AD-0088, the local workspace and company design revisions

## First Implementation Slice

Create one additive SQLite journal keyed by workspace company, owner-reviewed
baseline, setting and sequential entry. The workspace backup covers this table.
Existing workspaces start with an empty journal. Older clients ignore the
additional table. No migration of proposals or automatic disposition.

A local user can assign a check, document a temporary exception, propose
an amendment or record a remediation plan. Record a responsible owner and
reason. For an exception require an inclusive UTC end date and explicit
local acknowledgment. These are human-entered records, without identity
attestation. They never override implementation checks, authorize a write
or establish a deployed state.

Recompute the finding inside the append transaction. Check target, baseline,
latest saved revision, current dependency fingerprint and previous journal
sequence. Reject exceptions on missing, ambiguous or outdated evidence.
Limit an exception to a reported variance from the unchanged baseline.
Retain older decisions for reference. Only the latest decision for the same
saved version, fingerprint and finding can apply. Expiration is derived at
read time. Review history via a dedicated local endpoint, separate from
blueprint files, proposals, analytics, agents and service transports.

## Validation

Test append conflicts, target isolation, unknowns, expiry, supersession,
restart, immutable reviews, history across new versions, application
navigation and accessible use. Exercise only synthetic workspace records.
