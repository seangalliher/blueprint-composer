---
title: Company portfolios
status: Accepted
---

# AD-0028 · Company portfolios

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob ec36e95be8fe40e983251a39b762b49b4aaca130
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: The company design preview has no remote provisioning. This limit covers the first slice, not the direction in AD-0124. AD-0123 sets the direction for building a company.
- Delivery status: In progress
- Dependencies: AD-0027

## First Implementation Slice

Separate local company identities from ERP environments. Existing records stay unassigned. A process owner can adopt a shared process into multiple companies. Each adoption pins the source process and blueprint versions, creates an independent draft, and starts with no connections, evidence, workflow links or approvals. Store scope separately from portable documents. Keep company policy local. Reject stale or duplicate adoptions transactionally. Changing a shared definition leaves existing company revisions intact. Present differences before the owner reconciles them. A company filter is a local organization aid and grants no access. This change provides no new Studio grants or execution targets.

## Validation

Test migration, isolation, stale edits, attribution and scope switching before release.
## Company design preview

Offer acquisition, joint venture and professional services packs as local design starting points.
A pack describes the capability sought, its policy, foundation data, applications, technology
and dependencies on adopted processes. Configuration values are proposals only. Keep company ID
and optional ERP legal entity distinct. A blank entity is valid for a generic operating model.

Trace the current workspace to the proposed design using adoption drift, explicit process roles,
recorded outcome targets and workflow links. Report linked deployment and observed evidence
separately. Do not infer an operational environment or a working connector from a link. Store
local reviews against a snapshot of the exact configuration and dependencies. Invalidate stale
reviews and never transfer approval with a template. There is no remote provisioning, rollback,
license grant or permission change. Retain versioned local proposals for recovery.
