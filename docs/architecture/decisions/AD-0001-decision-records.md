---
title: "AD-0001: Decision Records and Delivery Status"
description: Keep numbered decisions as the source of architectural rationale and record decision status separately from implementation status.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Project owner
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob b93f1d54acfa
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P0
- Dependencies: None

## Context

Architectural intent, implementation status and future plans change at different
rates. Without a durable record they blur together, and commitments end up implied
by code, conversations or commit messages. A decision needs a stable home, an
accountable reviewer and a status that does not depend on whether its first slice
has been built.

## Proposed Decision

Keep numbered ADs in this directory as the source of architectural rationale.
Record decision status separately from implementation status, using the
[register's lifecycle](README.md#decision-lifecycle). Every architectural change
names an accountable human reviewer. Retain superseded decisions and the reason
for the change instead of rewriting them. Priorities and dates are recommendations
until a human accepts them.

## Alternatives

- A single evolving roadmap is easy to start but loses decision rationale.
- Task tracking alone supports delivery but mixes design acceptance with task
  completion.
- A heavyweight governance system adds work before there is a shared pilot.

## Consequences

This adds a small review checkpoint but makes decisions resumable and auditable.
Documentation can be committed independently of local data and unreviewed
implementation changes.

## First Implementation Slice

- [x] Review this convention and the initial AD set; record human decisions.
- [x] Record current capabilities and known gaps separately from planned work.
- [x] Run the documented offline test, typecheck, build and dependency checks;
      retain results for the reviewed revision.
- [x] Add a lightweight check that AD IDs are unique and every AD records its
      decision owner, delivery status, dependencies, first slice and validation.

No business-system access or new paid service is part of this slice.

## Implementation Notes

The [delivery-contract tests](../../../app/server/delivery.test.ts) check fifteen
unique decisions, a valid decision status, the required record fields and sections,
the acceptance record of every accepted decision, and register links. The project
owner recorded a disposition for all fifteen decisions on 2026-11-05, each against
the exact file revision named in its Decision Record. Automated checks cannot supply
those decisions; they only confirm that each record exists and is complete.

## Validation and Reconsideration

An independent reader must be able to identify what was decided, who accepted it,
and what remains unimplemented. Revise the convention if it causes duplicate
tracking or cannot be used by a new contributor.
