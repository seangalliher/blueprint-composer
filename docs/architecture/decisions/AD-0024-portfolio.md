---
title: AD-0024 Portfolio and desktop prototype
description: Give the same process views to real and sample organizations.
status: Proposed
---

# AD-0024 Portfolio and desktop prototype

- Human decision owner: Project maintainer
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
