---
title: "AD-0002: Versioned Process Knowledge"
description: Retain immutable process revisions and typed relationships while separating reference knowledge, proposals, and runtime artifacts.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Project owner with a business-process reviewer
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob 9877e270a9c8
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P0
- Dependencies: AD-0001 convention

## Context

Before the first implementation slice, optimistic concurrency prevented stale saves,
but current JSON rows replaced prior versions. A workflow's recorded blueprint
version could be unrecoverable.
The managed catalog is flat and each process references one blueprint. Mature
process libraries reuse roles, controls, terms and variants; agents additionally
need machine-readable lineage to determine what a change can affect.

## Proposed Decision

Use stable process identities, append-only process and blueprint revisions, and
explicit release references. Keep the existing relational store for the local
slice; a graph database is not required for a typed relationship model.

Separate reference process, customer variant, proposed automation, approved
release, environment-specific artifact, and observed case. Store hierarchy,
source, role, control, capability and variant relationships explicitly. A
hierarchy parent is not a next-step execution edge.

Revision metadata includes content hash, parent revision, author identity,
origin, timestamp and change reason. Source snapshots retain locators, access
scope and rights metadata under applicable retention rules. Do not confuse an
immutable audit reference with permission to retain source content indefinitely.

### Process-Scoped Workspace

Use the process as the main business navigation context, with explicit blueprint
revision and optional variant selection. Distinguish workspace-wide process
inventory, reusable blueprint templates and samples from a selected process's
design, scenarios, economics, workflows and evidence. When a blueprint has no
managed process, show that state rather than implicitly choosing a process.

Keep context visible and consistent across views. Selecting an unrelated library
entry must not leave another process's details, lab or evidence appearing to
belong to it. Restore only permitted process/revision/view selections on refresh
and browser navigation using shareable, non-sensitive identifiers; unavailable
revisions produce an explicit state rather than silently selecting the first
record. Do not place source text, rates, case data or credentials in URLs.

Prefer one primary navigation system and progressive detail. On narrow screens,
use compact context and a usable list or focused-step alternative to a wide
graph; preserve the selected node when changing representation. Source inspection
retains its immutable provenance and is separate from staging inputs for a new
generation request. Use Blueprint name for the process artifact so it is not
confused with the AI model choice. Source format support remains explicit;
manual preparation is not a claim of native PDF or Word ingestion.

The initial revision-storage implementation remains bounded. These navigation
requirements guide its downstream UX slice; no new routing framework, shared
hosting or universal evaluator is authorized by this decision.

## Alternatives

- Continue replacing JSON and rely on version counters: insufficient for replay.
- Store every artifact in Git: useful for development, but not a complete
  permission-aware business record store.
- Adopt a graph database immediately: unnecessary before query and scale needs
  justify a separate technology and operational burden.

## Consequences

Existing API callers can keep a current-record view while history is additive.
Migration preserves the currently available snapshot and marks earlier history
unavailable; it must not fabricate revisions. Reverting creates a new revision
with lineage rather than deleting intervening changes.

## First Implementation Slice

- [x] Migrate current process and blueprint records into revision tables without
      losing IDs, version numbers, links or current content.
- [x] Save new revisions transactionally and expose read-by-ID-and-version.
- [x] Resolve a workflow link to its exact retained blueprint revision.
- [x] Test stale writes, same-content review changes, restart, rollback-as-new-
      revision, and historical reads after subsequent edits.
- [x] Document gaps for pre-migration revisions and preserve them as unknown.
- [x] Validate exact revision/view restoration and explicit missing/unbound states
      with isolated navigation fixtures. Keep scenario, source and workflow context
      consistent when moving between process inventory and blueprint templates.

Hierarchy editing, full variant merge, and shared hosting follow separately.

## Implementation Notes

Immutable blueprint/process history, backed-up migration, exact revision reads,
transactional savepoints, bounded pagination and revert-as-new-revision are
implemented. Local attribution retains `ownerIdentity: null`; legacy history
before the retained migration snapshot remains unavailable, not reconstructed.
[Persistence tests](../../../app/server/store.test.ts) cover migration rollback,
restart, atomic writes and retained links;
[route tests](../../../app/server/workspace-routes.test.ts) and
[navigation tests](../../../app/src/ui/navigation.test.ts) cover revision/context
selection and explicit missing or unbound states.

This first slice does not establish organizational identity, shared hosting or full
variant management. Acceptance of the AD itself is recorded in its Decision Record.

## Validation and Reconsideration

The cheap gate is two edits followed by an exact read of all retained versions
after restart. A source change must eventually identify dependent variants and
workflows without marking unrelated ones stale. Revisit storage selection only
with measured query, concurrency or retention requirements.

## Evidence

See [persistence](../../../app/server/store.ts) and
[the current catalog schema](../../../app/src/domain/process-catalog.ts).
