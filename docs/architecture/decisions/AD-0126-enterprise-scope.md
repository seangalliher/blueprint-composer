---
title: Enterprise and company scope in the explorer
status: Accepted
---

# AD-0126 · Enterprise and company scope

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob c7fcf1c4bb626803a63ba3f44e0da32d8d26ef6a
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Inherited standards, kept distinct from company overrides, are part of the direction in AD-0124 and are tracked in #231.
- Delivery status: Local Alpha experiment
- Dependencies: AD-0124, AD-0122 and #168

## Decision

Give the workspace one enterprise root. Selecting an entity previews it. Opening it scopes the tree, canvas and inspector to that company. Up restores the enterprise hierarchy and the entity that was open. Home remains the place to resume work and filter companies. A Home filter affects the directory, never permissions.

Store enterprise direction and objectives once per local workspace with a revision check. A holding company is a legal entity with its own plans, even if it owns every other company. Its targets cannot stand in for enterprise targets. Keep the existing company model and its historical snapshots unchanged. Show local contributions with their sources. Do not infer inheritance, aggregate dissimilar measures or write local overrides from enterprise goals.

## Consequences

This projection reuses the saved ownership graph and company process and object indexes. A joint venture appears once with all its owners visible. Management reporting and geography remain separate. Enterprise inventory shows assignments by company. Only a company can be a deployment target. No new connection, deployment behavior, website rollout or change to the Alpha gate follows.

## First Implementation Slice

Use the Home sidebar to open the enterprise hierarchy. Reuse the company tree interactions for selection and opening. Keep the enterprise plan local and show which company supplied each inventory entry.

## Validation

Verify company switching, selection versus opening, parent navigation, keyboard use, workspace isolation, stale writes and separate targets. Formal target inheritance, enterprise goal history in the timeline and group-specific plans remain future work.
