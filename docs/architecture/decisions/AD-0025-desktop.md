---
title: AD-0025 Desktop Alpha and catalog entry
status: Proposed
---

# Desktop Alpha and catalog entry

- Human decision owner: Project maintainer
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
