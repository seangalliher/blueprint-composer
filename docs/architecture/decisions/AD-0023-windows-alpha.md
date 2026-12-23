---
title: AD-0023 Windows public Alpha
description: Install a local process workspace without developer tooling.
status: Proposed
---

# AD-0023 Windows public Alpha

- Human decision owner: Project maintainer
- Delivery status: Alpha
- Dependencies: AD-0022

## First Implementation Slice

Distribute a per-user Windows x64 application with its own runtime and a loopback-only
browser UI. Keep the workspace outside the replaceable binaries. Use a fixed manifest,
never a developer workspace snapshot. Fetch the Microsoft Studio bridge separately
from npm using its dedicated integrity lock. Keep the offline example available.
Use the guided sandbox policy and show the destination before any deployment.
Reconcile only an unambiguous run and never retry an uncertain write automatically.

## Validation

Exercise an empty installation, repeat launch, local import, repair and removal.
Check the packaged sample with a single authorized sandbox rehearsal and independent
run and deactivation readback. Keep all live records out of release assets.
