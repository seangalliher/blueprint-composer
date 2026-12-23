---
title: Agent 365 Inventory and Reuse Compatibility
description: Dated package-read compatibility, permission-scoped fixture inventory and reuse proposals, identity boundaries, and remaining tenant-validation gates.
ms.date: 2026-09-11
---

## Delivery Boundary

Compatibility is recorded against `AGENT365_COMPATIBILITY` in
[agent-inventory.ts](../../app/src/domain/agent-inventory.ts) and the official
references reviewed on 2026-09-11. The adapter is `unconfigured` and
`tenantValidated` is `false`. No tenant query, consent, agent invocation, or
vendor operation was performed for this record.

The implemented slice consists of a bounded sanitized-fixture contract,
permission-filtered inventory and reuse recommendations, and local proposed
participation with immutable history and reverse impact. It is not a live Graph
adapter or a production identity integration.
[AD-0010](../architecture/decisions/AD-0010-agent-365-process-mapping.md) is
accepted as direction; this implementation evidence does not change its acceptance
record or complete its checklist.

Agent 365 supplies inventory context, not another runtime. The new GitHub Copilot
harness in Copilot Studio remains the workflow target. Inventory availability,
API authorization, package deployment, and source/resource permissions are
separate from callable capability, native binding, and business-action approval.

## Documented Read Compatibility

The values below reflect the current domain constant and the already-reviewed
official sources, not observed tenant responses. The read paths are package list
and package detail, linked to their official request documentation. The constant
does not pin a concrete Graph request URI, query options, pagination-token shape,
or response schema; none is implemented as a callable adapter here.

| Surface             | Recorded scope                                   | Verification boundary                                   |
| ------------------- | ------------------------------------------------ | ------------------------------------------------------- |
| Package list read   | [Agent 365 Graph API guidance][agent365-graph]   | Documented inventory read; no tenant call               |
| Package detail read | [Package fields and permissions][package-detail] | Documented detail read; no tenant call                  |
| API versions        | `v1.0` and `beta`                                | Recorded versions, not two verified adapters            |
| Beta support        | `betaProductionSupported: false`                 | Do not treat beta as a production contract              |
| Minimum read scope  | `CopilotPackages.Read.All`                       | No permission or consent requested or granted           |
| Permission modes    | Delegated work/school account and application    | Validate the selected route and mode together           |
| Administrator roles | AI Administrator or Global Administrator         | Documented admin context, not runtime authority         |
| License             | Microsoft Agent 365                              | Documented prerequisite; tenant entitlement unverified  |
| Cloud               | Global only                                      | No national-cloud or tenant-availability verification   |
| Local adapter       | `unconfigured`; `tenantValidated: false`         | Fixture behavior does not establish Graph compatibility |
| Fixture calls       | `fixtureCallsExternalServices: false`            | Synthetic local path; no remote discovery or invocation |

The documented roles do not substitute for Graph consent, and a consented
application does not inherit the signed-in administrator's runtime privileges.
Any future validation must establish the selected permission mode, authorized
administrator consent for `CopilotPackages.Read.All`, applicable role, license,
cloud and tenant visibility together. No broader write permission is needed for
this recorded read-only scope. Personal-account support, sovereign-cloud support,
and complete visibility of every persistent agent are not claimed.

Package metadata can describe applications and multiple nested elements; neither
a list result nor a detail result proves complete persistent-agent discovery,
health, owner authority, tool access, or invocation support. The older Entra Agent
Registry contract is not the default; consult the recorded
[registry-convergence guidance][registry-convergence] before choosing a source.

## Identity and Fixture Contract

`AGENT_INVENTORY_SCHEMA_VERSION` is `1.0`, a local contract version, not a Graph
API version. `validateAgentInventoryFixture` accepts a strict sanitized local
shape, not an unmodified Graph response. Tenant, package, element, application,
manifest, owner, agent-identity and runtime-identity values use `fixture:` IDs.
Unknown fields and raw tenant GUIDs fail validation; display names are never keys.

| Identity or field | Retained distinction                                              |
| ----------------- | ----------------------------------------------------------------- |
| Stable reference  | Tenant, source, entity kind, package ID and source element ID     |
| Package           | Package ID/version; one package may contain several agents        |
| Application       | Separate nullable application ID, not an agent or package alias   |
| Manifest          | Separate nullable manifest ID and version                         |
| Element           | Source element ID, kind and source version                        |
| Agent identity    | Nullable ID with verification time and evidence reference         |
| Runtime identity  | Separate nullable ID with its own verification/evidence fields    |
| Observation       | Snapshot ID/sequence, observation/expiry, completeness/provenance |
| Local target      | Process/version, exact blueprint revision/hash and optional step  |

`agentReferenceKey` includes all five stable-reference components. Equal names
or element IDs across packages or tenants do not merge. `sameAgentVersion` also
pins package/source/manifest versions, optional identities and the snapshot.
Conflicting references are removed from the reuse index rather than guessed.
`inlineWorkflowNode` and `unknown` remain explicit kinds; they are not eligible
persistent-agent substitutes. An Entra identity blueprint is not a business-process
blueprint, and an inline Copilot Studio node is not automatically a registered agent.

`createSampleAgentInventoryFixture` creates one synthetic package with two
same-named synthetic agents. Its default observation is 2026-09-11 at 12:00 UTC
with a one-day interval. Its all-`a` provenance hash, identity verification fields,
`verified-capability` label, quality score and evidence confidence are fixture
values, not a captured tenant export, measured evaluation or cryptographic
attestation. The alternate `owner-supplied-sanitized` provenance label likewise
does not verify the supplier's rights or the truth of the supplied evidence.

## Permission and Retrieval Boundaries

The pure domain functions consume an explicit access context; they do not
authenticate a caller. Permission filtering precedes both indexing and scoring:

- Workspace and inventory-source grants select which snapshots can be considered.
- Package and element access must be `granted`, with their source IDs permitted.
  `denied` and `unknown` do not expose searchable agent metadata.
- Owner metadata is returned only with its separate source grant; otherwise it is null.
- A capability profile requires its evidence grant and every declared tool and
  knowledge-resource grant. An inaccessible profile is not indexed or scored.
- No unrestricted directory, access-list, credential or endpoint fields are
  imported. Metadata is untrusted text, never instructions or a URL to follow.

`AgentInventoryService` in
[agent-inventory.ts](../../app/server/agent-inventory.ts) adds a trusted-principal
resolver contract and process-scoped `reader` grants. Fixture import and mapping
proposal additionally require `steward`, a human principal, and `isolated-local`
mode. Import checks every source represented by the fixture, including owners,
evidence, tools and knowledge; a supplied access flag alone is insufficient.
Shortlisting and proposals pin the current process version, blueprint revision
hash, optional step and permitted blueprint sources. Payloads cannot supply their
own principal or promote their own permissions.

In production mode, fixture-backed inventory and mapping views are unavailable,
and fixture imports or mapping proposals fail closed. Registered routes do not
establish production authentication: the current app resolver is test-only, as
recorded in [automation-compatibility.md](automation-compatibility.md#local-intake-integration).
No production request-scoped identity provider, Graph permission resolver or
authenticated tenant ACL enforcement is claimed by these local contracts.

Retrieval distinguishes `complete`, `partial`, `denied` and `failed`; expired or
future observations become `stale`, and an absent adapter is `unconfigured`.
Complete fixtures must account for every declared page. Partial fixtures retain
missing or unknown pages; denied/failed fixtures contain no inventory data.
The latest observation governs visibility, without fallback to an older permitted
snapshot. Denied or failed retrieval hides existing-agent mappings from current,
history and reverse-impact views without deleting stored history. Non-agent
proposals and unrelated standalone work remain independent.

An absence in complete authorized inventory yields `not-observed`, not verified
retirement or deletion. Partial, failed or denied observations yield uncertainty;
blocked, retired, stale and metadata-changed observations trigger review findings,
not silent process changes. Persisted history is not a retention/deletion policy.

## Reuse Recommendations and Participation

`recommendAgentReuse` performs deterministic matching against permitted structured
profiles, not embedding search, model inference or a match on description alone.
It checks task, domain, input/output contracts, exact tool and knowledge IDs,
supported host, comparable quality evaluator/version/context, quality threshold,
evidence version, age, validity, confidence and assessment. It does not combine
incompatible profiles into an invented complete capability.

Candidates are `eligible-proposal`, `needs-validation`, `incompatible` or `blocked`.
Self-description alone, incomplete/stale inventory, unknown deployment or
unverified evidence cannot establish eligibility. Blocked/retired agents,
unsupported hosts, inline-only nodes and trusted incompatibilities cannot be
proposed as eligible existing agents. Result status is `eligible-proposals`,
`needs-validation` or `no-eligible-match`; an empty result does not prove that no
agent exists outside the permitted observation.

Scores summarize seven structured match dimensions under the evidence checks;
they are not observed success probabilities or tenant benchmarks. Every candidate
retains evidence/date, confidence where supported, matches, gaps and version pins.
`canPropose: true` permits only a local proposal. `bindingAllowed: false` and
`callability: unverified` remain fixed, including for the highest-ranked candidate.

Alternatives explicitly compare existing-agent reuse with deterministic work,
human work, a workflow-local inline node and a new-agent proposal. Benefits and
trade-offs do not automatically select, create, clone, register, reconfigure or
invoke an agent. External owner metadata conveys neither process accountability
nor deployment or exact-action authority.

Participation supports many-to-many process/agent relationships with versioned,
immutable records and reverse impact. A human selection records business role,
responsibility, purpose, effective dates, local human owner, separately permitted
external-owner provenance, source/capability pins and workflow references.
It remains `reviewState: proposed`, `nativeBinding: unverified` and
`observedParticipation: false`. A scheduled or active effective interval is not
approval or observed case participation. Current source access and exact candidate
versions are rechecked before a proposal; history never grants cached authority.

Before any native binding, separately validate current access and capability and
verify the existing-agent node in Copilot Studio through authorized save/readback.
The documented [inline and existing-agent node surface][agent-node] is not evidence
that this adapter has bound or invoked either. AD-0003 authority, AD-0005 target
capability checks, and AD-0006 consequential-action gates remain separate from
inventory discovery and recommendations. Cost or outcome attribution requires
correlated case evidence, not package membership.

## Pinned Limits and Remaining Gates

The local contract rejects, rather than truncates, excessive or invalid fixture
input. Limits are 1,048,576 UTF-8 bytes, 64 packages, 256 elements total, 64
elements per package and 16 profiles per element. Each profile permits at most
32 tools and 32 knowledge resources. Text is bounded sanitized ASCII; IDs, tags,
evidence dates and duplicate identities also have strict schema checks. These are
application limits, not documented Microsoft Graph quotas.

Service shortlists default to 20 and allow 1-50 candidates, reporting `truncated`
explicitly. Fixture validity is capped at 30 days at import; future observations
are rejected. New snapshots require increasing sequence and observation time.
Mapping proposals use expected versions, reject replay/conflicts and retain prior
records; none of these controls verifies a live source's entitlement or claims.

Remaining gates are a separately authorized tenant/route/permission-mode test,
verified licensing and consent, pagination and returned-entity validation,
production identity and source-ACL integration, evidence-backed capability
verification, review acceptance, retention policy, and verified native binding.
No Graph consent, app registration, identity provisioning, permission grant,
inventory mutation, paid evaluation, publication or execution is authorized by
recording this compatibility matrix.

## Evidence

The fixture and recommendation behavior is covered by
[agent-inventory.test.ts](../../app/src/domain/agent-inventory.test.ts); isolated
service mapping, permission and history checks are in
[agent-inventory.test.ts](../../app/server/agent-inventory.test.ts).
These are local synthetic checks, not tenant/runtime validation.

Official public references already reviewed on 2026-09-11:

- [Agent 365 registry and details Graph API guidance][agent365-graph]
- [Copilot package detail fields, request versions and permissions][package-detail]
- [Entra Agent Registry convergence with Microsoft Agent 365][registry-convergence]
- [Copilot Studio inline and existing-agent nodes][agent-node]

[agent365-graph]: https://learn.microsoft.com/microsoft-agent-365/admin/graph-api
[package-detail]: https://learn.microsoft.com/microsoft-365-copilot/extensibility/api/admin-settings/package/copilotpackagedetail-get
[registry-convergence]: https://learn.microsoft.com/entra/agent-id/agent-registry-convergence
[agent-node]: https://learn.microsoft.com/microsoft-copilot-studio/workflows-experience/agent-node-workflow

## Design Studio reconciliation prototype (#23)

The [read-only comparison](../../app/src/domain/runtime-review.ts) and its
[invoice fixtures](../../app/src/domain/runtime-review.test.ts) are a domain
prototype. They run without credentials, a model or an external endpoint.
From app, run `npx vitest run src/domain/runtime-review.test.ts`.

The AP lead owns an objective to bring review time down to ten minutes.
An agent can explain mismatches from read-only evidence and escalate to the
controller. Its observed activity count is zero for the sample period.
That observation alone tells us nothing about review time. Use the process
measurement and conformance path in #22 to investigate actual case outcomes.

| Design | Observation needed | When evidence is insufficient |
| --- | --- | --- |
| Company, process and step | Exact workspace, tenant, environment, company and approved process and blueprint revisions | Reject a scope mismatch. A company is a local adoption scope and need not have a legal entity. |
| Agent mandate | Package and element pin, runtime instance, accountable owner, authority and role | Flag a changed pin, missing mandate or inconsistent owner. A template can have multiple instances. |
| Workflow | Environment and flow ID plus service revision and state from a fresh read | Keep a saved link distinct from observed activation. |
| App | Reviewed runtime app ID and revision for the selected environment | Keep a preview design unbound until a supported read is verified. |
| Skill | Versioned installation or binding evidence from the relevant host | An exported file or catalog reference alone leaves use unknown. |

The caller supplies the approved scope, a strategy revision, explicit bindings,
a filtered inventory view and a synthetic Studio snapshot for that scope.
A real adapter would have to authorize those projections server-side, check
the current strategy and establish an independent mapping for each runtime
ID. Never accept client-declared access as proof. A missing or stale read
does not prove deletion. An unlinked asset may belong to another process.
Review unlinked items within the visible scope. Neither duplicate names
nor matching descriptions are identity evidence.

### Supported surfaces and gaps

- [Microsoft Graph package inventory](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/admin-settings/package/copilotpackages-list)
  documents CopilotPackages.Read.All for package reads. Keep that grant
  separate from execution rights and from observing runtime usage.
- [Agent details](https://learn.microsoft.com/en-us/microsoft-365/admin/manage/agent-details?view=o365-worldwide)
  distinguishes templates and instances. A package, an identity and an
  environment binding need separate evidence.
- [Frontier use case classification](https://learn.microsoft.com/en-us/microsoft-agent-365/admin/business-use-cases-for-agents-taxonomy)
  describes classification of work by session. Compare an expected category
  with an observed category for a bounded window. In practice, split mixed
  populations by category before comparison. Never add overlapping counts
  for a shared agent. No category write-back, custom OKR registration,
  attribution API or live reporting feed has been verified.
- [Studio MCP](https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/copilot-studio-mcp)
  describes discoverable capabilities for agents and workflows. Verify
  the actual bridge contract, schema, environment and caller before use.
  The prototype assumes no equivalent lifecycle interface for apps or
  skills. #10 and #102 own separate Studio and dependency verification.

### Approval boundary

Every comparison returns no attributed monetary value and no authority to
execute. Before **create**, show the target, design revision, owner,
connections and permissions. Require specific one-use approval. Before
**update**, read back the exact asset and expected version, disclose the diff
and reapprove if anything changed. Before **disable**, review active cases,
dependencies and recovery with the owner. Require separate approval for the
named instance, then verify its state independently. No implicit publish,
activation, sharing, deletion or business operation follows any of these
decisions. The comparison implements none of these mutations.
