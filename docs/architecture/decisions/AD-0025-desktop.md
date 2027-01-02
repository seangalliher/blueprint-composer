---
title: AD-0025 Desktop Alpha and catalog entry
status: Accepted
---

# Desktop Alpha and catalog entry

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 43d36527b7906276b0ce11ca1c838b45183dc20e
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: In progress
- Dependencies: AD-0024

## First Implementation Slice

Use the installed local API and workspace in Tauri. Keep the launcher mutex
and a browser fallback. Keep Microsoft authentication in the bridge and
system browser. Persist uncertain operations before cloud changes and never
replay on startup. Give Finance and Supply Chain Management users a catalog
entry point. Preserve the independent document path and all Studio gates.

## Identifying a Windows candidate (#21)

Several builds can share an Alpha version. Keep the existing version marker
for installer compatibility. Include a separate build record in the payload
with the checked-out commit, repository, run number and attempt for Actions
builds. Local builds carry no CI identity. Use versioned verification tags
under `checks/windows/` to exercise CI against an immutable commit without
creating a GitHub release. Compare the installed record with runner inputs
and the artifact. These records aid reproduction and do not authenticate an
unsigned binary. Promotion remains a separate maintainer decision.

## Validation

Exercise the installed window, local workspace retention, sample isolation,
catalog mapping, recovery and a separately approved sandbox duplicate check.
