---
title: Reconstruct a company model from existing systems
status: Accepted
---

# AD-0077 · Current-state blueprints

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 3973e8f17ebcc4f94e00ec955aecfdb78bc0d870
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Discovery reads one chosen workflow at a time. This limit covers the first slice, not the direction in AD-0124.
- Delivery status: Proposed for #135
- Dependencies: AD-0010, AD-0076, Studio observer and automation import validation

A team can begin with existing systems, without uploading an SOP or adopting
a replacement design. Keep the current state separate from a proposed change.
The first slice extends AD-0076 and #135. It uses the existing read grant.

## Decide what each source can establish

- Studio inventory identifies a visible asset within an environment. A selected
  definition describes configured dependencies. Display the technical structure
  as a draft, including conditions, alternative outcomes and repetition. Neither
  inventory nor a definition establishes business scope or execution.
- Company and process assignments, owner responsibilities, the meaning of a
  branch and work between systems require review. Keep references scoped to
  their source and revision. Never merge by name or infer a legal entity from
  an environment. A shared service may support multiple companies.
- Future approved Work IQ retrieval can suggest missing activities. Search
  results are leads. Never turn them into an employee score or case frequency.
  For observed paths use scoped, deduplicated business events and #22.
- A future accepted baseline must preserve source boundaries, gaps and owner
  decisions. Compare it to a separately versioned proposed blueprint. A refresh
  proposes changes and never silently replaces either model.

## First Implementation Slice

Use one explicit definition read per selected inventory item. Check the session
and identity before displaying it. Reuse the importer's structural validation,
but project a dependency map rather than displaying its review checklist. Return
only bounded step identifiers, known operation classes, structural dependencies
and result conditions. Keep values, expressions, case selectors and connection
details on the server. Treat names as untrusted local text. No model invocation,
automatic discovery of adjacent systems, workflow writes or new permissions.
Discard the preview on dismissal. No executable or reusable package is created.

## Reviewed local baselines

For a workflow already linked to a company process, offer a separate explicit
save after preview. Only the server can issue the short-lived preview for
this action. It binds the reviewed projection to the selected session,
company, process, blueprint, environment, workflow and previous baseline.
Confirm those bindings before storing. Persist the bounded projection and
review timestamp, never the session, raw definition or ticket. Use the local
workspace backup boundary. Prevent accidental sharing through portable exports.
Company Model may summarize the latest local map per process and workflow.
Only return the link and revision keys, read timestamp and step count. Keep
step names within the selected workflow. A revision match says nothing
about whether Studio changed since the last read. If the local index fails,
show unknown coverage without preventing model navigation.

A local owner can annotate a specific saved step with a handoff question
or record an owner confirmation. The annotation includes a role, the
business action and the time recorded. It never changes the Studio map
or counts as execution evidence. Attach it to the exact current local
revision only. Reject concurrent edits. Leave earlier annotations with
their original snapshot, exclude them from exports and summary views,
and remove them with that snapshot. Do not carry them forward using
a step number or a label match.

Read history offline. A later comparison is a new projection, never a silent
replacement. Mark older references as historical, and remove saved maps on
unlink. Keep up to ten revisions per link with explicit deletion of the set.
The user can review and save separately for each company. A saved projection
is evidence of configured structure only. It cannot prove execution.

## Compare saved workflow maps

Offer a local comparison from any earlier save to the selected save on
the same company, process, blueprint, environment, workflow and link.
Order by the existing local save sequence, including equal timestamps.
Reject mixed histories and duplicate save identities. Keep Studio preview
comparisons anchored to the newest save. Do not request a definition when
the owner changes either local selection.

Show the previous and next operation and predecessor outcomes behind a
difference. Match using scoped paths, not display numbers. Flag repeated
paths and ambiguous dependencies for review. Keep personal annotations
outside the structure comparison. Never infer operational impact from
structural changes alone.

## Validation

Tests cover parallel and nested actions, failure paths, malformed references,
secret-bearing inputs, denied reads, account changes and keyboard navigation.

## Discovery without event logs

A company can map existing work even when it has never configured a process
mining service. Capture **configured**, **owner-confirmed** and **observed**
as separate dimensions. Missing events mean execution is unknown. They do
not invalidate a configuration map. Never present a design as an observed
path, or search results as a representative sample.

Prioritize Copilot Studio, Dataverse and Finance and Operations for the first
survey. Then reconcile the Agent 365 registry using AD-0010. One Studio
agent may be present in both inventories. Only confirm a match with a
verified identity bridge in the same tenant. Keep both source records.
Surface unmatched partner agents for owner review. A registry entry alone
cannot establish a process association, invocation or effective access.
See [Studio registration](https://learn.microsoft.com/microsoft-agent-365/builder/agent-registry)
and [Agent 365 partner integrations](https://learn.microsoft.com/en-us/microsoft-agent-365/third-party-agents).

Use the [Microsoft MCP directory](https://learn.microsoft.com/en-us/mcp-servers/reference/microsoft)
as a starting point. Check each provider's actual tool contract and access
in the selected environment. A listed server does not grant access.

| Source | Proposed contribution | Boundary |
| --- | --- | --- |
| [Copilot Studio](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/copilot-studio-mcp) | Inventory and saved workflow dependencies. Later resolve independently identified agents. | Only workflow preview in this slice. A definition cannot establish a business outcome. |
| [Finance and operations](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/copilot/copilot-mcp) | Review scoped legal entity and setup references for the core. | Check read operations individually. Keep the separate [ERP Analytics server](https://learn.microsoft.com/en-us/mcp-servers/reference/d/d365erpmcpserver/) distinct. |
| [Dataverse](https://learn.microsoft.com/en-us/power-apps/maker/data-platform/data-platform-mcp-faq) | Look for relevant tables and apps through metadata and inspect their schemas. | No row search by default. A relationship between tables does not establish a handoff. |
| [Work IQ](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/work-iq/mcp/retrieve) | With approval, look for evidence of work missing from the configured flow. | Preview, permission-scoped and optional. No monitoring or private content in reusable templates. |
| [Process Mining](https://learn.microsoft.com/en-us/mcp-servers/reference/p/processmining/) | Where already configured, investigate available case evidence. | Optional. Verify supported calls and [case correlation](https://learn.microsoft.com/power-automate/process-mining-processes-and-data) before drawing conclusions. |

The [discovery provider review](../../implementation/discovery-providers.md)
separates the directory connectors from the product MCP servers and
defines the synthetic acceptance cases before any new tenant access.

## Metadata-only discovery boundary

Before enabling a real provider, exercise a transport-independent review
with synthetic descriptors and normalized pages. A server-maintained
contract must pin the provider, endpoint, version, tool name, input shape
and output shape. The application supplies the review decision separately
from the untrusted descriptor. No contract is approved by default. The
decision and scope must still match after each page. A new account, target
or design requires a fresh request. This check creates no permission.

Use exact scoped logical identifiers. Keep duplicate display names separate,
reject contradictory identifiers and handle denied, partial and malformed
results explicitly. Require an explicit selection before looking up a single
entity. Never substitute a data read. A focused search can only describe
its result set. A metadata reference cannot prove case activity or receipt
of an invoice. Keep this fixture exercise disconnected until the actual
schemas and permissions have been verified for each target.

## Owner-authored process from a transient map

Before there is a company or SOP, let the owner select steps from one
Studio preview. Preserve the dependency map separately. The owner groups
the selected steps and writes the business action and role for each group.
The order is explicitly proposed by the owner. Do not turn a parallel path,
an error route or a loop into an asserted sequence. Do not send the raw map
to the local creation endpoint. Only store owner-approved business wording,
step numbers and broad classifications in the normal local procedure format.
Exclude environment, workflow identifier, labels, tool inputs, data and links.
Use the existing atomic process creation path. The result is a separate
unassigned draft with a design review, no automatic link or remote action.

## Case correlation in the invoice lab

Allow an optional, transient report from minimized, externally correlated
events. Require an exact local company, process, blueprint and deployment
revision. Partition by company and invoice alias, even when several invoices
share a scheduled run. An alias is supplied by the owner outside Composer.
Never correlate by run, name, temporal proximity or search result.

Within one scope, an event key includes its source and invoice. Deduplicate
identical deliveries. Preserve distinct attempts as retries. Reject conflicting
IDs and missing or imprecise time zones. Concurrent observations are
unordered. Show partial paths independently of complete observations and
keep reported activity out of saved maps, outcome totals and reusable packs.
No source connection, persistence or automated inference is added.

## Acceptance example for a future company baseline

In a blank workspace, choose two existing companies that share accounts payable.
Discover one common invoice workflow and two different matching policies.
Show an unverified gap between invoice rejection and resolution. Ask the owner
to confirm a buyer handoff in one company only. Preserve the other company's
gap. Save an approved baseline with provenance, reopen it offline, and compare
a changed policy against a proposed design. Verify that no production system
changed. Repeat with event evidence enabled and disabled. Only the former
can show measured delays. This scenario is a roadmap target.

## Owner-described workflow dependencies

A process owner may record the agent starting a workflow separately
from an agent the workflow calls, an app, a skill and a Cowork task.
Show these references on the current process revision in both Company
model views. Keep each use distinct by company, process, linked workflow
and relationship. A name cannot prove asset identity. Do not join names
to the registry, derive permissions or count a described dependency as a
published or observed asset. Suppress descriptions for an outdated link
or missing step until reviewed. Leave reusable designs unchanged.

## First-party example for #134

Northwind can demonstrate this mapping offline with synthetic identities.
Use an explicit evidence link pinned to a Studio component revision,
environment and tenant plus one Agent 365 snapshot and version pin. Only
join complete, current visible records, with a one-to-one match in that
scope. An ambiguous link stays unresolved. Keep review policy and actual
execution separate. No synthetic identity or permission carries into the
user workspace.

Use [Procurement Agent supplier communications](https://learn.microsoft.com/en-us/dynamics365/supply-chain/procurement/procurement-agent-supplier-com-setup)
as the first Microsoft-provided example. The proposed business view groups
inbound and outbound Studio agents under a single supplier communications
capability in Source to pay. A buyer can see who handles exceptions and
whether follow-up emails require review. The two components have distinct
identities, publication states and potentially different coverage.

- In a synthetic company, provide two Studio records, corresponding registry
  references with verified crosswalks and an unrelated same-name partner agent.
  Expect two components under the Microsoft capability and one unmatched
  partner record. No double counting across sources. A name match alone has
  no effect.
- Remove visibility of the outbound agent in one source. Keep it unknown
  there. Do not infer removal, publication, automatic email or permission
  from inbound visibility. Check product version, deployment, feature setting,
  monitoring scope and human review policy independently.
- Compare supplier response time and time to resolve a changed delivery date
  only with scoped evidence. A registry entry, enabled feature or successful
  run does not establish any savings. Never send a test email during discovery.
