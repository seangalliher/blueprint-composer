---
title: AD-0026 Catalog workflow recommendations
status: Accepted
---

# Catalog workflow recommendations

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 89260a7b6f78cc1c60b1d694f643029cce27b3e7
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Catalog drafts use the authoring path without tools. This limit covers the first slice, not the direction in AD-0124.
- Delivery status: In progress
- Dependencies: AD-0025

## First Implementation Slice

Derive a review plan locally from the pinned process, selected scenario and
reviewed rules. Generate advisory agents and an explicit human gate. Keep
connector suggestions and Cookbook links separate from service grants.
Use only the existing tool-free Studio authoring path. Never pass a recipe
prompt to a tool. Retain the separate reviewed invoice pilot.

## Validation

Check graph validity and Studio compilation across the pinned release,
recipe exclusions, scenario boundaries and the interactive authoring path.
