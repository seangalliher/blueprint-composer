---
title: Visual blueprint authoring
status: Accepted
---

# AD-0030 · Visual blueprint authoring

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 9db10a2736499c44e8f7a3a7c2483df4c6e68cb3
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: In progress
- Dependencies: AD-0028, AD-0029

## First Implementation Slice

Render BPMN-style lanes from the stored role on each step and route existing edges. The visual view does not introduce another workflow format. Use local immutable drafts, explicit saves and the same revision validation as the existing editor. An assignment changes a role, never an authorization. Inserts require a source choice. Preserve collection bindings and mark edited designs as drafts. Linkage to earlier workflow versions stays visible.

Participation layers explain a proposed execution plan. An app is shown only where the collection maps its review screen. A process-level workflow link is not proof a step ran. No new execution endpoint or Studio permission is introduced.

## Validation

Test lane layout and step editing, undo, validation, revision persistence and round trips with an installed build. Verify the sample stays isolated, library previews stay read-only and prior views are reachable.
