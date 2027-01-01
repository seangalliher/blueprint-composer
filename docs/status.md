---
title: Status and limitations
description: What Company Composer does today, what it does not do yet, and how each claim is checked in the 0.1 developer preview.
ms.date: 2027-01-01
---

Company Composer is a developer preview for one person working on one
machine. It turns structured process text into reviewed, evidence-linked blueprints,
and it can hand those blueprints to Copilot Studio as review drafts. Several larger
pieces are planned and not built. The sections below keep the two apart, so you can
see where the line falls before you invest time. The [README](../README.md) lists the
capabilities, and the [architecture decisions](architecture/decisions/README.md)
explain the reasoning.

The [company capture and drift proposal](implementation/company-capture.md) describes
a local four-field Finance snapshot and the remaining work on reusable Finance and Supply Chain blueprints.

See the [Windows Alpha walkthrough](alpha-preview.md) for the current desktop entry points.
The older guided demo below remains a separate example.

## What works today

### Company design and deployment

* [Design and reopen a company locally](alpha-preview.md#review-a-finance-foundation-locally).
  Choose Core Finance, tailor the ledger references and add a supplier invoice
  design under Source to pay. The wireframe shows available areas. Solid
  floors represent the saved or proposed scope, regardless of deployment.
* [Experimental Finance setup](implementation/core-finance-alpha.md) requires
  a separately registered sandbox, exact permissions and confirmation.
  Legal entity and initial ledger setup have separate receipts. A fresh
  inspection can reconcile an acknowledged save. A record match alone
  cannot establish that Composer created it.
* [The company invoice test](invoice-sandbox-example.md) checks a test note
  and optionally recommends who should investigate a receipt. This diagnostic
  does not run the full resolution process, request an approval or post an invoice.
  A missing row can reflect access limits.
* [The connected release test](https://github.com/seangalliher/blueprint-composer/issues/168)
  remains open. The earlier Studio examples below cannot establish that a
  newly configured company is ready to run the workflow.

### Offline, with no account

Everything in this list runs on your machine against a local SQLite database. None of
it needs a tenant, a sign-in or a network connection.

* The guided demo, a six-step purchase-order tour that uses synthetic data,
  models Copilot Credit / Dynamics 365 ERP MCP Server spend into Outcomes ROI,
  and exports a printable one-page HTML report.
* 16 curated sample templates aligned to all 16 Level 1 end-to-end process
  areas of the October 2026 Dynamics 365 Business Process Catalog (including
  Rent to return, `93.00.000.000`) and Cowork Cookbook taxonomy slugs.
* Blueprint editing, explicit review and an append-only revision history.
* Local defensive text extraction from `.pdf` and `.docx` documents in the
  Sources drawer (keeping `[Page N]` and `[Paragraph N]` anchors, with 5 MiB,
  100-page, 50,000-character, macro/JS, and ZIP decompression-ratio guards).
* A one-page HTML report of a blueprint that prints to PDF and an accessible Word
  (`.docx`) report with optional Decision Lab economics and Copilot Studio draft
  state, next to the Mermaid and JSON downloads.
* A draft process kit for one saved blueprint revision, as one ZIP: a draft business
  skill in the Agent Skills format, two prompts, the modeled Copilot Credit cost and
  business value with their assumptions, the cited evidence and a manifest of
  hashes, for performing the process with Copilot Cowork. Everything in it is draft
  and modeled, and the kit writes a file and nothing else. It is built for a blueprint
  of at most 512 KiB of JSON. The draft skill can also be downloaded on its own as a
  `.skill` file. Built-in templates include a matching synthetic case. Use the Agents tab
  to author a skill, review it locally and package a standalone Cookbook draft or a
  skills-only Cowork plugin. The local review is self-reported. Upload and validation
  in the destination are separate steps.
* The process catalog, including XLSX catalog upload and registered workflow links.
* Decision Lab projections for operating models, role/rate economics, Copilot
  Credit / token / Dynamics 365 ERP MCP Server consumption and ROI, and model
  choice.
* Outcome scorecards with imported-unverified evidence previews.
* Draft-only import of Power Automate solution-workflow JSON, Logic Apps
  definitions, and existing Copilot Studio workflows via read-only MCP
  `get_definition` (`POST /api/studio/mcp/import`) into `imported-unverified`
  inspection blueprints with redacted secrets and explicit lists of
  unrepresented constructs. This is not a lossless conversion and writes nothing
  to Copilot Studio.

### Blueprints from structured text

The built-in extractor reads the numbered and bulleted lines of a requirements
document, outside code blocks, in order. It creates a draft blueprint in which each
step links to the line it came from. It accepts up to 200,000 characters and 200
steps, and it refuses to truncate silently.

### Copilot Studio

* With the browser transport, a signed-in Edge or Chromium browser and a dedicated,
  tool-free workflow, the Composer interprets up to five text or Markdown documents
  (50,000 characters in total) and compiles a blueprint into a Copilot Studio review
  draft. Document interpretation and draft creation, save, reopen and verification
  were last checked against the live editor on 2026-11-06.
* A failed draft creation that kept no workflow link blocks further creation for that
  process until you check Copilot Studio and record that no draft was found. The record
  is permanent and carries your note and a time. It cannot say who made it, because the
  API has no sign-in.
* With the default MCP transport (`COPILOT_STUDIO_TRANSPORT=mcp`), the Composer
  signs in through Microsoft's optional bridge (`npm run studio:install --prefix app`),
  selects a Sandbox or Developer environment, runs a read-only contract probe,
  compiles and validates review drafts (`manage_workflows` `validate`) containing
  1–4 inline review agents plus up to 4 acyclic binary blueprint `decision`
  nodes compiled as review-only Logic Apps `If` conditions with `Compose` branch
  notes, creates and reads back service-verified review drafts (`manage_workflows`
  `create` / `get_definition`), and provides read-only inventory, drift, credit
  capacity/consumption, environment model discovery, and run observation
  (`get_consumption`, `get_copilot_studio_skills`, `list_runs`). Read connectors,
  deterministic rules, multi-way or cyclic branches, human approvals, and actions
  remain omitted and unconfigured; nothing is published or executed automatically.
  The [development guide](development.md#mcp-transport) explains how to install
  the bridge.
* On 2026-12-16 and 2026-12-17 the MCP path was exercised by hand against a live
  Sandbox environment with bridge 1.0.2. The in-app **Verify service contract**
  check recorded a baseline that still matched the next day, all 16 BPC templates
  validated with no findings, and three review drafts (one to four agents, one or
  two compiled decisions) were created, read back as service-verified, and reported
  no drift. Credit capacity, the environment's model list, workflow inventory and
  run observation were read. Measured consumption for a draft that never ran showed
  as unavailable, not zero.
* One of those drafts was then published, enabled and run twice with synthetic
  input (once through the approved test runner), and disabled again. Run status,
  duration and action counts read back correctly, a skipped decision branch was not
  counted as a failure, and drift stayed aligned. Measured credit consumption for
  those runs is not yet verified because the service reports usage about a day late.
* On 2026-12-19 the pinned bridge moved to 1.0.4 and the path was checked again against
  the same Sandbox: the contract matched the baseline recorded with 1.0.2 that day, all 16
  templates validated, all 16 published workflows read back as aligned, capacity and
  inventory were read, and a draft made from a sample document was created and read back.
  The bridge's remembered sign-in is off unless you opt in through [Composer Studio sign-in](../app/windows/README.md#desktop-alpha) on Windows or set `PBC_STUDIO_PERSIST_SIGN_IN=1` in a source build
  ([AD-0014](architecture/decisions/AD-0014-copilot-studio-mcp-transport.md)).
* On 2026-12-20 the path from a sample document to a draft was run through the app (not a
  script) against the same Sandbox: the offline parser made a 12-step blueprint with no agent
  step, a review agent was added after a step (`#94`), the blueprint and a process were
  saved, and the Copilot Studio panel validated the draft (one inline agent, nine controls
  left unconfigured) and created it. It read back as service-verified and was not published.

### Connected actions in the Windows Alpha

* **Review a workflow.** Verify the sandbox, inspect the draft and confirm
  publication separately. Publishing enables the workflow. It does not run it.
* **Group existing assets.** The [Studio process preview](user-guide.md#process-catalog-and-copilot-studio-drafts)
  can compare saved definitions and request an unpublished process draft with
  verified workflow and optional agent references. [Live grouping verification](https://github.com/seangalliher/blueprint-composer/issues/10)
  confirmed the goal, seven ordered steps and one workflow reference on
  an unpublished draft. Reusable agent deployment is tracked in [#102](https://github.com/seangalliher/blueprint-composer/issues/102).
* **Rehearse one decision in Teams.** [Two installed Alpha 34 examples](https://github.com/seangalliher/blueprint-composer/issues/125)
  used the packaged UI and runtime in isolated workspaces. The Returns SOP
  reached owner review after a late approval. The supplier invoice catalog
  scenario flagged a $1.50 variance on a $100 order and routed the rejected
  brief to revision. Both workflows returned to Draft after one run each.
  They used synthetic inputs, a single review agent and the operator's own
  Teams connection. No ERP access or other recipients were involved.
* **Check for an existing invoice note.** The [guided invoice check](invoice-pilot.md#connected-pilot--read-only-finance-check)
  can create a manual workflow. A separate confirmation authorizes activation,
  one check and a deactivation attempt. It changes Studio and may consume credits.
  New definitions only read Finance. Older supervised workflows can request
  Teams approval and write a note. Inspect existing drafts before use.
  [Alpha 34 evidence](https://github.com/seangalliher/blueprint-composer/issues/20)
  covers one live read-only duplicate check from an isolated Windows package
  and two separate live synthetic price comparisons. All three workflows
  returned to Draft. Clean Windows setup was checked separately in CI. A
  connected run immediately after interactive Setup is still unverified.

### Persistent Copilot host

The Composer finds a standalone Copilot agent host, reads what the host offers and,
only when you agree, lends it one GitHub credential for a moment to list its models.
It then revokes the credential and checks that the host let go. This discovery
probe is separate from document generation. With workspace consent, generation
sends staged text to GitHub Copilot and uses the signed-in account’s entitlement.

## What does not work yet

| Gap | Today | Planned |
| --- | --- | --- |
| Understanding a document written as prose | The built-in local parser reads numbered and bulleted lines, wrapped items and numbered step tables offline. It makes no agent step, and a Copilot Studio draft needs one to four, so the step inspector adds an advisory review agent after a step (`#94`). With explicit per-workspace consent, a helper agent on a persistent Copilot host (`#29`) interprets prose and tabular documents into draft blueprints with verified verbatim source quotes (rejecting unverified steps), alongside the optional Copilot Studio browser route. The [latest synthetic evaluation](https://github.com/seangalliher/blueprint-composer/issues/11) returned 10 valid drafts from 16 files. Six host turns failed before a blueprint was returned. The run recovered 78 of 137 expected steps when failed documents count as zero. No document qualified for the new one-turn correction. | In a separate six-file retry under #109 on 2026-12-23 UTC all six returned without corrections. Of 68 candidates, 47 matched 50 expected steps (94% pooled recall, 69% precision). The initial failure cause remains unknown. See #110 for unmatched positions in future evaluations. Do not assume that a draft passing validation covers the complete procedure. |
| Helper agents | Session/turn client (`#27`), live Windows-verified deny-by-default containment (`#28`), and verbatim-quote prose blueprint generation (`#29`) are implemented on the persistent Copilot host. | Session reattach after restart and SDK `empty`-mode fallback (`AD-0015`). |
| Sign-in and several users | Local loopback single-user mode works without sign-in. Organizational OIDC Bearer JWT authentication (`AD-0016`, `#32`) is available via `PBC_OIDC_*` for governed review & approval routes with `RS256`/`ES256` JWKS verification and deny-by-default unauthenticated behavior. | Remote HTTPS JWKS key-rotation refresh and interactive browser OIDC sign-in flow. |
| Running or publishing workflows | A reviewed draft that the Composer created can be published after the person confirms its exact revision in the app (AD-0014, `#83`). Publishing turns the workflow on and does not run it. Only the guided invoice check offers a run and deactivation in the app. Reviewing a model authorizes no ERP transaction. | General workflow testing and evaluation suites with exact-scope confirmation (AD-0014). |
| Creating an environment | The Copilot Studio panel can create a Sandbox or Developer environment through the Power Platform CLI (`pac`) that you installed and signed in: you review a plan that names the account and tenant, type the environment's name to confirm, and the request is sent once as the account and tenant in the plan (AD-0017, `#6`). It is tested against a fake `pac`, and has not been run against a real tenant, because that needs your own `pac auth create`. Finance and Operations environments are not offered. | A live check with a real `pac` sign-in, then the community Power Platform admin MCP for Finance and Operations environments. |
| Other platforms for the Copilot host | Standalone attachment verified on Windows 11 Pro (Node 24.14.0) and [macOS and Linux](https://github.com/seangalliher/blueprint-composer/actions/runs/51247748352) (Node 24.24.0). All used VS Code 1.151.1 and protocol 1.0.0 on 2026-12-23 UTC. [Default and explicit profiles](https://github.com/seangalliher/blueprint-composer/actions/runs/52037224466) matched on Intel macOS 26.7.3 (Node 24.19.0) and Ubuntu x64 (Node 24.24.0) on 2026-12-27 UTC with the same host and protocol versions. [Apple silicon macOS 26.7.3 and Ubuntu 26.04.1 x64](https://github.com/seangalliher/blueprint-composer/actions/runs/52103612473) also passed paired discovery with Node 24.24.0, VS Code 1.151.1 and protocol 1.0.0. | No registered `copilotd` version verified. Authenticated non-Windows generation remains untested. |

## How it is checked

* More than 1,500 automated tests, plus lint, typecheck and build, run on every
  change on Windows and Ubuntu.
* The production dependency audit runs against the public npm registry whenever a
  dependency file changes and every week, and a test fails if a lockfile entry lacks
  a sha512 integrity hash.
* Browser tests run in Microsoft Edge on Ubuntu when interface code changes and every
  week. They cover the catalog, Decision Lab, review queue and model picker at desktop
  and mobile widths. The [development guide](development.md) explains how to run them
  on your machine.
* Color contrast is tested automatically, and the browser tests run an axe-core scan of
  Home, Templates, the process list, overview, workflows and workflow details, the
  Design graph, Decision Lab and the guided demo at desktop and mobile widths.

* Accessibility with assistive technology. An axe-core 4.14.1 audit in Microsoft Edge
  on Windows, with keyboard, 320 px reflow and forced-colors emulation checks, found
  seven kinds of defect on 2026-12-18 and they are fixed (#70 to #76). On 2026-12-22, Edge 159.0.4402.72 and axe-core 4.14.1 identified
  label, heading and overlay contrast regressions (#106, #107, #108). After
  fixes the automated checks passed at 320 and 1,280 CSS pixels for Community,
  the portfolio map, Flow, step assignments, the assistant preview and
  procedure review. To repeat, set PBC_A11Y=1 and run the portfolio-map,
  choices and procedure smoke scripts under app/windows after building.
  On 2026-12-23 UTC an isolated Chromium 158.0.8127.18 profile on Windows
  used native 200% tab zoom at 640 and 320 CSS pixels. Tab and Enter
  traversed all eight sample tour stages, a catalog starter, the invoice
  outcome scorecard and Decision Lab. Arrow keys switched lab tabs.
  No page-level horizontal overflow was observed at these checkpoints.
  At 320 CSS pixels the pinned role column hid the focused escalation
  step (#111). After the fix, the focus outline and card center were
  present in normal and emulated forced colors at 200% zoom. The Edge
  portfolio walkthrough checks Tab and Shift+Tab across the last two
  steps and verifies selection stays unchanged. Field entry was automated.
  A further Windows check with Chromium 158.0.8127.18 at native 200% zoom
  (320 CSS pixels) and emulated forced colors reproduced an extra unnamed
  donut stop, unnamed chart controls (#112) and a lost date-field outline
  on the calendar button (#113). After the fixes, the accessibility tree
  named all three charts and the calendar button retained the field outline.
  Browser tests check forward and reverse focus, the metric name after a
  selection change and access to the table of values.
  On 2026-12-23 UTC, the [Windows screen reader audit](https://github.com/seangalliher/blueprint-composer/actions/runs/51306602731)
  used NVDA 2026.3.2, Guidepup 0.41.1 and Edge 159.0.4402.55 on Windows Server
  2025. NVDA announced the expected text at 24 checkpoints across the Northwind
  tour, invoice catalog starter, scorecard (including three charts) and Decision
  Lab. The test positions focus before each control and captures NVDA's Tab
  announcement. It uses a synthetic workspace and automated field entry.
  A [separate Returns run](https://github.com/seangalliher/blueprint-composer/actions/runs/51598257649)
  on 2026-12-24 UTC with NVDA 2026.3.2 and Edge 159.0.4402.55 reached the
  procedure importer, manager classification, workflow actions, advisory
  agent controls and saved revision using keyboard navigation. It reopened
  the agent-assisted design after checking both approval branches. NVDA
  needed 65 forward Tabs and used Shift+Tab from Portfolio to reach the
  first shortcut on both reloads. The keyboard rehearsal used 56 forward
  Tabs, down from 168 before the navigation changes with the same two
  processes. These automated counts exclude repeated speech probes and
  file selection. They do not predict completion time for first-time users.
  To repeat, run **Windows screen reader** in Actions. No speech log is uploaded.

  Separate keyboard-only passes on Windows used Chromium 158.0.8127.18 at
  200% native zoom, 320 CSS pixels and both ordinary and emulated forced colors.
  Each pass covered 271 navigation checks, including typing, focus movement,
  the scorecard's return focus and lab tabs. The checks looked for a visible
  outline, an exposed control center and page overflow. From app after building
  with Playwright Chromium installed, run `node windows/keyboard-zoom.mjs` and repeat
  with `--forced`. These results cover the specified paths. They do not measure
  human comprehension, speech quality or every control in the app.

These are not checked:

* The live Copilot Studio service on a schedule. The MCP transport is tested against a
  test double and against the real bridge's local tools, and at run time the app refuses
  an operation that depends on a tool whose schema differs from the recorded snapshot.
  No scheduled job exercises the real service, though. The recorded runs against a real
  environment are manual: the read-only probe of 2026-11-07 and the Sandbox sessions of
  2026-12-16 and 2026-12-17 described above. A behavior change that leaves the tool
  schemas alone would go unnoticed until someone runs
  `npm run studio:validate-templates` again.
* GitHub's registered `copilotd` host and authenticated Copilot generation on macOS and Linux.

## What to expect from 0.1

Interfaces, settings and stored data can change between 0.x releases, and the
[changelog](../CHANGELOG.md) records each change. Treat generated blueprints as drafts
for a person to review, and keep your own copies of anything you cannot recreate.
