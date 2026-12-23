---
title: "AD-0010: Agent 365 Process Mapping"
description: Map persistent agent records from Microsoft Agent 365 to process versions and responsibilities without confusing inventory, identity, invocation or business authority.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Process governance owner and Microsoft 365 agent administrator
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob 934e8b08be29
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P1 optional integration after revision and review foundations
- Dependencies: AD-0002 revisions; AD-0003 access and authority; AD-0005 capability
  checks; AD-0007 correlated evidence

## Product Direction

Integrate with Microsoft Agent 365 so persistent agents can be mapped to business
processes, their responsibilities and their evidence. Support one agent across
many processes and multiple agents within a process, with an inspectable reverse
view from the agent to affected process versions and workflows.

Agent 365 supplies external inventory and governance context, not a new workflow
execution target. The new GitHub Copilot harness in Copilot Studio remains the
execution target. Mapping an agent does not register, deploy, enable or invoke it.

## Context

Before the first implementation slice, the process catalog associated processes
with owner-role text, blueprint versions and native workflow URLs, without a
persistent-agent registry reference or reviewed participation mapping. An inline
node scoped to a workflow is not automatically a separately registered,
persistent agent.

Microsoft documents Agent 365 inventory access through package list and detail
APIs. The package detail contract includes package, manifest and application
identifiers and nested element metadata. Those identifiers are not interchangeable
with Entra agent identities, runtime instances or this project's IDs.
Metadata alone does not prove complete inventory, health or callable capability.

## Proposed Decision

### Inventory and Identity

Add an optional, read-only Agent 365 adapter behind a versioned inventory
contract. Begin with sanitized captured fixtures or an owner-supplied inventory
snapshot. Use documented endpoints only after verifying their exact API version,
license, cloud, permissions, pagination and returned entity types.

Use a compound reference containing tenant scope, source system, entity kind and
stable source ID. Retain package ID, manifest ID/version, application ID and
agent identity or runtime ID separately when actually supplied and verified.
Never merge two agents by display name, conflate an app with every contained
agent, or invent a persistent identity for an inline workflow node. An identity
blueprint is also distinct from this product's business-process blueprint.

Retain observed name, publisher, supported hosts, blocked/deployment state,
source version, owner or sponsor references when available, observation time,
provenance, access scope and retrieval completeness. Inventory display fields
and external definitions are untrusted data, not instructions or executable URLs.
Minimize imported directory and access-list data; do not pull credentials,
unnecessary personal details or unrestricted tenant inventory into a process pack.

### Reviewed Process Participation

Create a many-to-many, revision-bound mapping between a process or step and a
persistent-agent reference. Record the business role, intended responsibility,
scope, effective dates, local human owner, external-owner provenance, purpose,
review state, and any separately verified native binding or capability reference.
Distinguish proposed participation from observed participation in a case.

Show process-to-agent and agent-to-process views, reused agents, unbound roles,
and affected workflows when an agent's observed metadata or availability changes.
An external agent owner or registry approval is not automatically the process
reviewer, deployment approver or exact-action business approver. Preserve the
separation between identity ownership, process accountability and authority.

An agent selected as a participant is not automatically callable from the chosen
workflow. Any invocation mapping must pass AD-0005 capability checks and AD-0003
authority, with AD-0006 gates before consequential action. Do not follow arbitrary
inventory endpoints or grant tools based on registry descriptions.

### Reconciliation and Evidence

Treat readback as a timestamped observation. Registry name or version changes,
blocked status and authoritative retirement produce impact findings and review
proposals, not silent process edits. A partial page, denied request or failed
refresh yields Unknown or stale state; it does not delete mappings or imply
that the agent is retired. Only a complete, authorized source observation can
support an absence finding, which remains distinct from a verified deletion.

Preserve mapping and source history subject to access, retention and deletion
requirements. Stop dependent actions when authority cannot be verified; do not
bypass Agent 365 or runtime enforcement using cached permission claims. An
adapter outage must not disable unrelated standalone process work.

Use AD-0007 correlation to connect observed agent involvement and shared usage to
cases. Inventory membership alone cannot attribute actions, cost or outcomes.
Feed only appropriately correlated cost evidence to
[AD-0011](AD-0011-process-economics-and-scenarios.md), retaining unallocated shared
costs and an explicit allocation method rather than charging each process twice.

## Alternatives

- Name-only tags collide across tenants, apps and agent versions.
- Registering every inline node adds a persistence and governance claim the
  target may not support.
- Replacing Agent 365 inventory or governance duplicates its authority and creates
  conflict over lifecycle state.
- Making a live tenant connection mandatory prevents standalone adoption.

## First Implementation Slice

- [x] Verify a dated compatibility matrix for the documented package list/detail
      contract and distinguish inventory records from persistent agent identities.
- [x] Import a bounded sanitized fixture with tenant-scoped IDs, source versions,
      nested elements, observed state and explicit incomplete/unknown fields.
- [x] Map one persistent agent to two process versions and two agents to one
      process; expose the reverse impact view and review history.
- [x] Test duplicate names, cross-tenant ID collisions, an inline-only node,
      multiple agents in one package, changed versions, blocked or retired agents,
      incomplete pagination, access denial, stale snapshots and deleted references.
- [x] Verify no inventory mutation, identity provisioning, invocation, permission
      grant or external call occurs in the fixture path; independent process work
      remains available when the adapter is disconnected.
- [x] Document the minimal read scopes and administrator consent needed for a
      separately authorized tenant validation, without requesting them in this slice.

## Implementation Notes

[Inventory-domain tests](../../../app/src/domain/agent-inventory.test.ts) verify
identity separation, permission filtering before reuse ranking and explicit
incompatible/unknown candidates. [Service tests](../../../app/server/agent-inventory.test.ts)
cover durable fixture observations, proposed many-to-many participation, reverse
impact, history and revocation across current and historical reads. A selected
reuse candidate remains a proposal, not a callable native binding or approval.

[Workspace-route tests](../../../app/server/workspace-routes.test.ts) cover the
registered integration with trusted TEST_ONLY identities. Production is
default-deny, with no organizational sign-in or live Agent 365 adapter. The
[compatibility record](../../implementation/agent-inventory-compatibility.md)
retains the future tenant consent and license gates. No tenant discovery,
permission grant, agent invocation or human AD acceptance is included in Verified.

## Validation and Reconsideration

Every mapping must resolve to an exact process revision and a distinct source
entity with observed provenance. Ambiguous identity or capability remains
unresolved. Do not ship a live adapter from documentation examples alone; verify
the chosen endpoint, tenant behavior, visibility and licensing first.

No Graph consent, app registration, agent creation, tenant inventory query,
execution or paid service is authorized by this roadmap item.

## Evidence

Official documentation reviewed on 2026-09-11:

- [Agent 365 registry and details Graph API guidance](https://learn.microsoft.com/microsoft-agent-365/admin/graph-api)
- [Copilot package details, fields and permissions](https://learn.microsoft.com/microsoft-365-copilot/extensibility/api/admin-settings/package/copilotpackagedetail-get)
- [Agent Registry convergence with Microsoft Agent 365](https://learn.microsoft.com/entra/agent-id/agent-registry-convergence)
- [Copilot Studio inline and existing-agent nodes](https://learn.microsoft.com/microsoft-copilot-studio/workflows-experience/agent-node-workflow)

The package-detail documentation distinguishes v1.0 and beta routes, lists
`CopilotPackages.Read.All` for reads, states an Agent 365 license requirement and
lists global-cloud availability. The admin guidance also specifies administrator
roles. Verify the chosen route and permission mode together; do not assume a
console reader role supplies API consent or that beta contracts are production
contracts. Older Entra Agent Registry contracts are not the default integration.
