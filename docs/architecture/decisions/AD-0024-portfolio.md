---
title: AD-0024 Portfolio and desktop prototype
description: Give the same process views to real and sample organizations.
status: Accepted
---

# AD-0024 Portfolio and desktop prototype

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 1f77f4503fc15b7469e7d9c4b9657d3faf94d377
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: AD-0025 replaces the separate window process and data folder described here.
- Delivery status: Prototype
- Dependencies: AD-0022 and AD-0023

## First Implementation Slice

Use shared React portfolio, process, blueprint, agent, workflow and outcomes views.
A tour supplies navigation and hints over these controls. Keep all sample mutations
in memory. Never mount a connected panel or load live data inside the sample.
Preserve revision-aware deep links to the workbench. Report published metadata
separately from observed execution. Keep the optional Tauri window independent
of the installed browser launcher with a private child and a separate data folder.
Grant no native commands to web content and no new Studio permissions.

## Validation

Test switching, drill-down, workflow creation and sample isolation. Run the
desktop smoke test with a Windows WebView2 runner and close its child on exit.
