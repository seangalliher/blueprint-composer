---
title: Ship the local Windows designer with its runtime dependencies
status: Accepted
---

# AD-0057 · Local setup without npm access

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 13722c27592207eecbe6a56672df90fec24757ab
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Windows candidate
- Dependencies: [AD-0023](AD-0023-windows-alpha.md), application lockfile and third-party notices

## First Implementation Slice

Build a clean production dependency tree inside the installer staging area
using the pinned Node distribution and npm ci with lifecycle scripts disabled.
Verify the exact package inventory, integrity pins, licenses and ordinary files.
Keep developer modules, caches and Studio connector code out of the payload.
Builds need network access. Installing the local designer from a downloaded
installer on a supported machine with WebView2 must need no registry access.

Offer the separate Studio connector explicitly at setup. Keep the current
connector choice when upgrading an existing installation. The unattended
switches retain their existing meanings. First-time local users can start
the sample and import a procedure without signing in. The Microsoft catalog,
sign-in, connector installation and live deployments still need connectivity.

## Validation

Exercise the setup decision with a fake downloader. Verify the staged inventory
against the lockfile. Check a clean local install, the sample and procedure path,
then reinstall with the optional connector and verify workspace preservation.
Keep older release rehearsals compatible with the original installer contract.
