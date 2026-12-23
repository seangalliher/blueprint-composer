---
title: Company portfolios
status: Proposed
---

# AD-0028 · Company portfolios

- Human decision owner: Project maintainer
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
