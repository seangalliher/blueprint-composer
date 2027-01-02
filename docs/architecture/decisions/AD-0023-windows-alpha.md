---
title: AD-0023 Windows public Alpha
description: Install a local process workspace without developer tooling.
status: Accepted
---

# AD-0023 Windows public Alpha

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 193f1da11ea90e4c4384dabbb563657026db9c38
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: AD-0025 makes the desktop window the main way in. The browser is the fallback.
- Delivery status: Alpha
- Dependencies: AD-0022

## First Implementation Slice

Distribute a per-user Windows x64 application with its own runtime and a loopback-only
browser UI. Keep the workspace outside the replaceable binaries. Use a fixed manifest,
never a developer workspace snapshot. Fetch the Microsoft Studio bridge separately
from npm using its dedicated integrity lock. Keep the offline example available.
Use the guided sandbox policy and show the destination before any deployment.
Reconcile only an unambiguous run and never retry an uncertain write automatically.

## Review desktop dependencies before Setup (#21)

The native shell builds with Cargo's locked graph. Use a digest-pinned
Windows OSV-Scanner on an isolated copy of the candidate commit's Cargo.lock.
Require one reported crates.io identity per locked registry package. Reject
unsupported sources, missing results, reported advisories and scanner errors.
Keep the existing production npm checks. Repeat at study time and on a
schedule because advisory data changes after packaging. This checks published
advisories for dependency versions. It cannot establish binary provenance,
runtime reachability or redistribution rights.

## Verify the bundled Node distribution (#21)

After verifying Setup's digest and CI identity, read its embedded ZIP as data
before first-use sessions, the release check and candidate upgrade tests.
Compare every runtime file path and content hash with the reviewed upstream
Windows x64 distribution. Cover npm and supporting files as well as node.exe.
Keep the reference separate from the build so a packaging change cannot
silently redefine the expected contents. This does not verify the publisher
of unsigned Setup, scan Node for advisories or check WebView2.

## Validation

Exercise an empty installation, repeat launch, local import, repair and removal.
Check the packaged sample with a single authorized sandbox rehearsal and independent
run and deactivation readback. Keep all live records out of release assets.
