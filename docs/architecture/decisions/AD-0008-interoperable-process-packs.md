---
title: "AD-0008: Interoperable Process Packs"
description: Support a standalone process library and optional BPM ingestion or coexistence through versioned packs and bounded adapters.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Product architect and source-content owner
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob fdf57cf04bdf
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P1 after the lifecycle foundations
- Dependencies: AD-0002 lineage; AD-0005 capability reports; AD-0007 evaluation

## Product Direction

The workbench must work standalone and also support ingestion from, or coexistence
with, existing BPM solutions. No external BPM product, subscription, or connection
is required for the standalone process-library lifecycle. The detailed architecture
in this AD is accepted as direction; that does not accept every later design choice
or authorize a vendor integration.

## Context

Reusable templates, hierarchy, variants and common vocabulary are established
process-management capabilities. Microsoft also supplies a catalog and diagram
sources. Before the first implementation slice, the workbook parser protected
ingestion but did not manage retained catalog releases or transferable process
packs.

An optional adapter for a third-party process repository needs its supported
export or API, source ownership, licensing and native Copilot Studio generation
behavior evaluated first. That evaluation informs the adapter; it does not gate
development or use of the standalone library.

## Proposed Decision

Own a complete process-library lifecycle in the workbench, with optional BPM
adapters at its boundaries. All modes use the same canonical model, validation,
human review, workflow generation and evidence services; a vendor adapter must not
require a separate product core or weaken its controls.

Use a versioned pack containing canonical process knowledge, source references
and rights, dependency versions, policies, agent-role contracts, capability
requirements, fixtures and validation results. Separate a reusable reference
pack from private customer overlays and environment-specific bindings.

Start with a locally owned process and a JSON pack round trip, without an
external BPM connection. Use a pinned Dynamics 365 catalog release as an
additional source fixture, not a prerequisite for every workspace. Then add
permission-aware document adapters and a clearly defined BPMN/DMN or
Visio exchange subset as requirements justify them. Preserve unsupported
semantics and report loss explicitly; importing a diagram never implies that
it is executable or approved.

Existing Microsoft automation is another optional source family.
[AD-0009](AD-0009-microsoft-automation-modernization.md) covers Power Automate
and Azure Logic Apps reconstruction, reusable template extraction and agentic
redesign. It uses this decision's pack, lineage and ownership boundaries; a
supplied export can be processed without a live source-system connection.

Treat third-party process repositories as potential sources for ingestion or
coexistence. Catalog references can be many to many for cross-functional
processes. Defer a general editor and marketplace. The only workflow execution
target remains Copilot Studio's new GitHub Copilot harness.

### Operating Modes

| Mode       | Process ownership                                                                                                                                                                                     | External BPM dependency                                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Standalone | The workbench owns the catalog, source revisions, templates, local variants, review records and workflow lineage.                                                                                     | None. Start from documents, requirements or native process records.                                                                |
| Ingest     | An authorized, versioned import becomes locally managed content with original repository IDs, revisions, provenance and rights retained.                                                              | A supported export or read API is needed at import time; a continuing connection is not required to manage a permitted local copy. |
| Coexist    | The external BPM remains authoritative for explicitly mapped source content; the workbench owns its automation overlays, generation manifests, workflow links and associated review/evidence records. | An optional adapter refreshes source observations. Define field ownership and version mapping before enabling it.                  |

These modes can coexist within one workspace, with ownership declared per
process and artifact. An import is not synchronization. Coexistence begins with
read-only ingestion; bidirectional updates require their own reviewed contract
and authorization. Upstream edits create proposed changes and impact reports,
not silent overwrites of approved variants. Upstream approval never implicitly
grants deployment or business-action authority.

An unavailable adapter marks its linked content stale or unknown and blocks
operations whose policy requires a fresh source. It must not stop unrelated
standalone work. Preserve permitted local snapshots and their lineage without
bypassing source-access revocation, retention or deletion obligations. A switch
from externally managed to locally owned content must be an explicit, reviewed
ownership change, not an automatic outage fallback.

Standalone means independent of other BPM products, not independent of Copilot
Studio. Native workflow generation and execution still require the configured,
authorized Copilot Studio target and the capabilities covered by AD-0005 and
AD-0006. This decision does not add a replacement workflow runtime.

## Alternatives

- Require an external BPM repository: excludes standalone adoption and creates
  an unnecessary vendor, licensing and availability dependency.
- Support standalone only: strands existing process knowledge and forces
  customers to replace tools they may want to retain.
- Recreate existing catalogs with a model: loses authoritative IDs and semantics.
- Copy customer variants: makes upstream changes unsafe and hard to reconcile.
- Promise universal interchange: hides unsupported control flow and source rights.

## Consequences

Rights to read a source do not imply rights to redistribute it. Retain hash,
release, locator, access classification and reuse terms; fail safely when unknown.
Variant updates produce reviewable proposals, not automatic overrides of customer
policy. Reuse existing bounded structured parsers rather than execute embedded code.

## First Implementation Slice

- [x] With no external BPM configured, validate document intake, a locally owned
      process, revision and human-review references, and generation/linking through
      an isolated Copilot Studio adapter fixture. Assert zero external BPM calls.
- [x] Record local versus imported/coexisting ownership, upstream identity and
      revision, provenance and rights separately from automation overlays.
- [x] Export and reimport one bounded locally owned JSON process pack with
      deterministic hashes and no vendor-specific runtime requirement.
- [x] Store one approved catalog release with stable IDs, hierarchy, deprecations,
      source hash and permitted usage metadata.
- [x] Preserve original references and private-overlay separation across import.
- [x] Test duplicate IDs, replacement IDs, missing dependencies, unauthorized sources,
      oversize archives and unsupported process semantics.
- [x] Test optional-adapter outage, stale source, upstream changes/deletion and
      conflicting edits; preserve independent standalone work and never silently
      overwrite approved content or transfer source ownership.
- [x] Demonstrate reuse with one Dynamics 365 and one non-Dynamics process.

### Optional Adapter Prerequisites

- [ ] Before enabling a third-party repository adapter, verify license and
      authentication prerequisites, source permission and freshness semantics, and
      a structured export format. Never substitute generated answers for
      authoritative process data.

Full-catalog compatibility and BPMN/DMN round-trip fidelity require their own
fixtures and explicit supported-subset claims before delivery.

## Implementation Notes

[Pack tests](../../../app/src/domain/process-packs.test.ts) verify deterministic
round trips, ownership, rights declarations, references and outage isolation.
[Catalog-release tests](../../../app/server/catalog-release.test.ts) cover a
strict append-only service and the end-to-end standalone fixture: real local
import, immutable revisions, actual governance-service review by an independent
test principal, release acceptance, isolated author completion and workflow link.
The approval and Dynamics 365/non-Dynamics reuse evidence are fixture-only.
Catalog-release API routes are not implemented.

Local pack/import routes are unauthenticated, editor-like intake restricted to
public/internal drafts and declared rights; they do not authenticate source
permissions, import approvals or store private bindings. Typed limit errors
propagate through store and route wrappers. See
[compatibility and remaining gates](../../implementation/automation-compatibility.md#validation-and-remaining-criteria).

Live third-party repository adapters are deferred (`DEFER LIVE ADAPTERS`). The
unchecked adapter criterion requires verified licensing, authentication, source
rights, freshness and a structured export before enabling any vendor integration.
Standalone remains first-class; no future live phase or human AD acceptance is
included in this Verified slice.

## Validation and Reconsideration

An imported pack must resolve the same supported process content and source
lineage, or clearly report what it cannot represent. Select new formats based
on a real workflow, not a format-count target. Run the standalone acceptance path
with all BPM adapters absent, then run import/coexistence tests against isolated
fixtures. Vendor access must not be required by the default test suite or
standalone startup.

If a third-party repository is retained as authoritative, define field ownership,
conflict resolution, upstream change review and deletion handling before any
synchronization. Adapter work does not authorize product trials, vendor contact,
private API use, or live workflow operations.

## Evidence

See [the workbook parser](../../../app/server/catalog.ts) and
[the Dynamics 365 catalog](https://learn.microsoft.com/dynamics365/guidance/business-processes/about).
