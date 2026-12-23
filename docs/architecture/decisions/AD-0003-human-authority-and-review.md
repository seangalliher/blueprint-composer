---
title: "AD-0003: Human Authority and Review"
description: Make accountable human decisions, workspace permissions, and distinct approval scopes first-class lifecycle records.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Project owner plus security and business-control reviewers
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob f6cc5bec469d
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P0 before shared use
- Dependencies: AD-0002 revision identity

## Context

An owner-role string and a reviewed flag are not an authenticated human decision.
The local API is intentionally not a shared-user service. Agents cannot obtain
business authority by submitting a reviewed field, calling their own review
endpoint, or using the browser session of an authorized person.

## Proposed Decision

Introduce explicit human and service principals, workspace-scoped permissions,
and durable review tasks. Each decision records actor, rationale, exact revision
or action hash, scope, timestamp and any expiry or delegation.

Keep three gates independent: process/policy acceptance, deployment permission,
and business-action authorization. Separate maker, reviewer and executor where
the process's risk policy requires it. Agents can propose, gather evidence and
request review, but cannot accept their own policy or authorization changes.

The review queue presents semantic changes, source evidence, test outcomes,
affected workflows, unresolved risks and the exact requested authority. Support
reject, request changes, superseded and expired states; a review request is not
an approval. Organizational authentication and source ACL enforcement gate any
shared hosting. A local test identity is never production authentication.

## Alternatives

- Keep a boolean flag: appropriate only for local model annotation.
- Use a connection-owner email response as all approvals: does not establish
  reviewer role, scope or exact-action binding.
- Ask for approval on every tool call: obscures important decisions and defeats
  bounded agent operation without necessarily improving control.

## Consequences

Identity integration and deployment topology require a separate evaluated choice;
do not provision infrastructure from this decision. Keep the working local mode
isolated, and clearly separate it from any authenticated shared mode.

## First Implementation Slice

- [x] Define principal, authorization policy, review task and decision schemas.
- [x] Bind reviews to immutable revisions and invalidate superseded requests.
- [x] Enforce reviewer authorization on the server; deny self-approval by agents.
- [x] Test wrong workspace, wrong role, spoofed identity, delegation expiry,
      concurrent edits, rejected review and repeated submissions with isolated identities.
- [x] Verify a human can inspect a diff and record a decision without editing it.

No live ERP approval, production identity setup or public endpoint is authorized.

## Implementation Notes

Revision-bound reviews, direct reader/reviewer authorization, exact delegation,
expiry/revocation, denial replay and atomic audit records are implemented in the
[governance tests](../../../app/server/governance.test.ts). Registered
[workspace routes](../../../app/server/workspace-routes.test.ts) compose trusted
request-local identities only through TEST_ONLY fixtures. The production resolver
denies by default; organizational authentication is not implemented.

The reviewer UI is mounted in Decision Lab and truthfully reports unavailable
with the default resolver. [Isolated review-queue checks](../../../app/src/ui/review-queue.browser.test.ts)
verify inspection and decisions using a human test principal, not a real human
business approval. Shared hosting, production identity and human architectural
acceptance remain outside this Verified slice.

## Validation and Reconsideration

An unauthorized principal must fail even with a valid-looking request body.
Measure reviewer effort and rework, not just number of approvals. Reconsider the
queue design if people cannot identify the concrete decision and its consequences.

## Evidence

See [the local API boundary](../../../app/server/app.ts#L84) and
[the model contract](../../../app/src/domain/contracts.ts).
