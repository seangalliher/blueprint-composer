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
