---
title: Company Composer
description: Turn enterprise process documentation into evidence-linked blueprints and reviewed agentic workflows.
---

# Company Composer

[Company Composer](https://companycomposer.com/) · [Composer Blueprints](https://composerblueprints.com/#explorer)

**Windows Alpha · Apache 2.0**

[Roadmap](https://github.com/seangalliher/blueprint-composer/issues/1) · [Architecture decisions](docs/architecture/decisions/README.md) · [Invoice walkthrough](docs/invoice-pilot.md) · [The Infinite Company Factory](docs/company-factory.md)

**Start with a company.** [Design a Core Finance company locally](docs/alpha-preview.md#review-a-finance-foundation-locally).
Choose the business areas you need, inspect the ledger and add a supplier
invoice workflow to that company. Saving the model leaves Dynamics 365 and
Copilot Studio unchanged. The [connected Alpha test](https://github.com/seangalliher/blueprint-composer/issues/168)
still needs to prove the full deployment in a new company.

**Your supplier billed for ten units. The warehouse received eight. What
should an agent check, and who decides whether to accept the explanation?**

[Try the invoice example](docs/first-blueprint.md) to make that decision
visible on a process map. Change the reviewer, walk through the discrepancy
and save a local blueprint. The example runs offline after setup.

Company Composer turns an SOP document or a Microsoft Business Process
Catalog process into an editable blueprint. Start with Dynamics 365 Finance
and Supply Chain Management or bring your own procedure. You can deploy
supported review workflows to Copilot Studio after checking the design.

The Windows preview supports visual process design and Studio review workflows.
Check the generated steps before deployment. A proposed connector, approval or
business action may still need configuration. See the
[Alpha capabilities and walkthrough](docs/alpha-preview.md) and
[verification of both paths](https://github.com/seangalliher/blueprint-composer/issues/125).

[Windows setup and first steps](app/windows/README.md) · [Sample procedures](samples/process-documents) · [Build from source](#quick-start)

The Windows installer is a release candidate. Until the first release is
published, use Quick Start below. To build Setup on Windows x64 with PowerShell 7
with Rust stable, MSVC, Windows SDK and the .NET Framework compiler, run `npm ci --prefix app` and then
`./app/windows/build.ps1`. The executable and SHA-256 checksum are in
`app/build`. The build needs network access. With the current installer
and WebView2 already on Windows, leave Studio unchecked for offline setup.
Use the local tour without a Microsoft account. A connected rehearsal requires
a separate Microsoft connector download, sandbox and permissions.

### Try your first blueprint

- **From a shared design** — [Follow the illustrated walkthrough](docs/first-blueprint.md)
  using the included invoice collection or a download from
  [Blueprint Explorer](https://composerblueprints.com/#explorer).
- **From an SOP** — Open **Blueprint library → Start with a procedure →
  Try a short returns procedure**. The example is bundled for offline use.
  To practice importing a file, use [Returns.txt](samples/walkthroughs/Returns.txt)
  with **Use my own procedure**. Follow the
  [procedure walkthrough](docs/alpha-preview.md#from-a-procedure) to add
  an advisory agent while keeping the manager’s decision.
- **From Dynamics 365** — Load the [Microsoft catalog](docs/alpha-preview.md#from-the-catalog)
  and search for `75.50.020.000` to customize supplier invoice processing.
  The first load downloads the workbook from Microsoft.

All three paths let you reopen the design and inspect the workflow before
connecting to Studio. Deployment requires a separate sign-in and review.

**Already have a Studio workflow?** Open [Map existing work](docs/alpha-preview.md#generate-a-blueprint-from-existing-work)
to inspect its configured paths. Link it to an existing company process or
group operations into a [new local process draft](docs/alpha-preview.md#start-with-an-existing-workflow-and-no-sop).
Reading a Studio definition requires sign-in. The draft stays separate from
the original workflow.

## Overview

Company Composer is a local React workbench and Node.js API that helps
teams turn existing workflows into agentic workflows. It converts business
requirements, process documentation, catalogs, and automation definitions into
evidence-linked process models, Mermaid diagrams, printable HTML reports, and JSON
authoring packs for native Microsoft Copilot Studio workflows with inline agents.

Source passages, business rules, workflow steps, assumptions, and captured
evidence remain distinguishable in the versioned model. A generated blueprint
or authoring pack is not a deployed workflow or proof of ERP execution.

Company Composer is designed as a sister tool to
[Cowork Cookbook](https://coworkcookbook.com/), which catalogs interactive
prompts and skills for Microsoft 365 Copilot Cowork aligned to the **Dynamics
365 Business Process Catalog (BPC)**. Use Cowork Cookbook for interactive,
one-off Dynamics 365 tasks; use Company Composer when a business
process needs a governed, repeatable Copilot Studio workflow with explicit
approvals, modeled Copilot Credit and Dynamics 365 ERP MCP Server spend, and
read-only execution observation. Both are independent community projects and are
not affiliated with or endorsed by Microsoft.

> [!WARNING]
> Use a sandbox and synthetic data. Review the target, permissions, costs and proposed actions before authorizing any connected operation. The guided invoice check creates a Studio workflow and can activate it for one Finance read-only test. Older supervised drafts can request approval and write a note. [Check which path you have](docs/invoice-pilot.md).

## Capabilities

- **Map workflows you already have.** In **Workflows**, choose **Link an
  existing workflow** and **Find workflows in Studio**. Search the selected
  sandbox for a workflow, link it to a company process and review the
  intended outcome. For example, record where a supplier invoice workflow
  calls a Cowork task and who owns the review. Filter by **Shared** to
  compare its role across processes. The link stays local. Studio retains
  the workflow. Task descriptions come from the owner, and a successful
  run alone cannot establish savings. [Review workflow coverage](docs/user-guide.md#review-workflow-coverage).
- **Evidence-linked blueprints.** Deterministic extraction creates draft models
  from requirements without a native connection. Nodes are editable, reviews are
  explicit, and every revision is retained in append-only SQLite history. A
  blueprint downloads as a one-page HTML report that prints to PDF, for people who
  do not use the Composer.
- **October 2026 Dynamics 365 BPC template library.** Ships 16 curated,
  evidence-linked sample templates covering every Level 1 end-to-end process
  area in the October 2026 Dynamics 365 Business Process Catalog (including the
  new **Rent to return** area), aligned to Dynamics 365 Finance and Supply Chain
  Management and Cowork Cookbook taxonomy slugs (`bpcAreaId`, `bpcSequenceId`,
  `bpcRelease`). Run `npm run studio:validate-templates --prefix app` to
  validate all 16 compiled definitions against a live Copilot Studio Sandbox
  environment via MCP.
- **Process catalog.** Manage business areas, owners, blueprint versions,
  registered Copilot Studio workflows, and intended outcome metrics, in list or
  connected-map views. XLSX catalog upload supports searchable hierarchy
  metadata, explicit header mapping, inactive-entry warnings, and bounded parsing,
  including the Dynamics 365 Business Process Catalog workbook format. Catalog
  metadata alone is not treated as an executable procedure.
- **Automation modernization.** Draft-only import turns supplied Power Automate
  solution-workflow JSON and Logic Apps definitions into sanitized inspection
  blueprints and parameterized templates. This is not lossless executable
  conversion or a live vendor integration.
- **Decision Lab.** Compare operating-model alternatives before generation:
  process design from explicit configuration, case evaluation from explicit
  bindings, role and rate economics with ROI scenarios, bounded process redesign,
  and model and complexity recommendations for each inline agent. Results are
  projections, not measured business results.
- **Copilot Studio MCP authoring and observation.** The default MCP transport
  connects through Microsoft's optional Copilot Studio MCP bridge
  (`npm run studio:install --prefix app`) for in-app sign-in, Sandbox/Developer
  environment selection, live workflow validation, review draft authoring with
  strict readback verification, and read-only workflow inventory, drift, credit
  consumption, and run observation. The legacy browser transport remains
  available via `COPILOT_STUDIO_TRANSPORT=browser`.
- **Copilot Credit, token, and Dynamics 365 ERP MCP Server simulation.** Models
  per-step Copilot Studio agent credits, Dynamics 365 ERP MCP Server tool calls,
  token overhead, monthly run volume, and projected Outcomes ROI across normal,
  missing-information, rejected-approval, and repeat paths in Decision Lab and
  the Guided Demo.
- **Local PDF and Word (`.docx`) intake.** Defensively extracts text with
  `[Page N]` and `[Paragraph N]` evidence anchors locally (5 MiB binary, 100
  pages, 50,000 characters, decompression-ratio, macro/DTD, and PDF active-content
  guards) so agents read plain text and never raw binary files.
- **Optional Copilot document interpretation.** The local parser works offline.
  If you choose the Copilot agent host and consent for the workspace, Composer
  sends staged document text to GitHub Copilot using your entitlement. Review
  the proposed steps against the original procedure. The separate discovery
  probe (`npm run host:probe --prefix app`) does not generate a blueprint.
- **Governance services.** Revision-bound review, source-change proposals,
  isolated exact-action execution, correlated evidence, Agent 365 inventory and
  reuse mapping, and catalog releases have tested offline contracts. Governed
  production routes require separately configured organizational authentication.
  See [Status and limitations](docs/status.md).
- **Outcome scorecards.** Baseline and target plans keep revision history, with
  imported-unverified evidence previews and review hand-off exports. No
  baseline approval, verified result, or realized ROI is inferred.
- **Guided demo.** A resettable six-stop purchase-order preparation tour that
  needs no tenant credentials or live model connection.

## Invoice exception blueprint

The sample shows a proposed review process using synthetic data. Select a step to inspect its role and follow a decision branch.

![Invoice exception swimlanes with a required human approval](docs/images/invoice-blueprint.png)

## Quick Start

Use Node.js 24 or newer with npm. On Windows, macOS, or Linux from the
repository root:

```sh
npm ci --prefix app
npm run setup --prefix app
npm run dev --prefix app
```

`npm run setup --prefix app` creates a local `.env` from `.env.example` only if
one does not already exist (existing settings are never overwritten), runs the
read-only prerequisite check (`npm run setup:check --prefix app`), and prints
the next step. Open the local URL printed by Vite, usually
<http://127.0.0.1:5173>. You can use the 16 bundled October 2026 templates
offline. If setup reports that API port 4174 is busy, check whether Composer
is already running or [choose another port](docs/development.md#ports-and-origins).

### Connect to Copilot Studio via MCP (optional)

Copilot Studio MCP is the default transport. To validate, create, and monitor
review drafts in a Sandbox or Developer environment, install the bridge
below. Choose a **Sandbox** for [collection support and linked workflow
checks](docs/alpha-preview.md#review-several-blueprints-together).

```sh
npm run studio:install --prefix app
```

Then open **Settings → Connections** in your own workspace to
sign in, choose a Sandbox or Developer environment, validate or create a review
draft, and inspect read-only workflow runs and credit consumption. To try it end
to end without any data of your own, follow
[Try It From A Sample Document To A Copilot Studio Draft](docs/user-guide.md#try-it-from-a-sample-document-to-a-copilot-studio-draft).
For a separate CLI diagnostic, run
`npm run studio:probe --prefix app -- --sign-in`. The probe has its own bridge
process. To record the service contract with the current workbench session,
select **Verify service contract** in the same panel. To validate all 16 BPC templates against a live Sandbox
environment via CLI (each is compiled the way the app does, with its decision
conditions and the environment's model list):

```sh
npm run studio:validate-templates --prefix app -- --sign-in
```

See the [development guide](docs/development.md) for ports and origins, the
legacy browser transport (`COPILOT_STUDIO_TRANSPORT=browser`), and build
verification.

### Guided invoice walkthrough

In the installed Windows app, open **Blueprint library → Start with a procedure**.
From source, run `npm run guided` from `app` and open the local URL. Upload a numbered procedure to save
a local blueprint or choose **Try vendor invoice exceptions** to walk through
the reviewed AP-SOP-014 example. Compare the extracted steps with the source
and see where the review agent and accounts payable share the work.

For a connected rehearsal, use a Studio sandbox with the same name as the
Finance hostname prefix and an existing Finance connection you own. Use a pending USD demo invoice with a processing error,
its PO and a prior internal note named `PBC TEST <invoice number>`.
Validation precedes draft creation. The final button authorizes activation,
one manual check that can consume credits, and deactivation. Keep Composer
running until the result confirms Draft. If interrupted, open the named
workflow in Studio to verify its state and run history before taking action.

The check looks for an earlier resolution note. It does not determine whether
a vendor billed twice. New guided definitions contain only Finance reads
and local control actions. Earlier guided drafts may still contain a supervised
note path. Inspect existing drafts before running them.
The desktop launcher and `npm run guided` enable this option with the Studio
connector. Ordinary development startup leaves guided testing disabled.

## Documentation

- [User guide](docs/user-guide.md): the guided demo, Home, outcome scorecards,
  and the process catalog with Copilot Studio drafts.
- [Status and limitations](docs/status.md): what works today, what does not yet,
  and how each claim is checked.
- [Changelog](CHANGELOG.md): notable changes by release.
- [Development guide](docs/development.md): setup, configuration, build checks,
  and repository boundaries.
- [Architecture decisions](docs/architecture/decisions/README.md): the decision
  register and rationale.
- Implementation notes:
  [governed lifecycle](docs/implementation/governed-lifecycle.md),
  [outcome scorecard](docs/implementation/outcome-scorecard.md),
  [automation compatibility](docs/implementation/automation-compatibility.md), and
  [Agent 365 inventory compatibility](docs/implementation/agent-inventory-compatibility.md).

## Contributing and Security

Contributions are welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks, and commit conventions, and
the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately as
described in [SECURITY.md](SECURITY.md).

## License

Company Composer is licensed under the [Apache License 2.0](LICENSE).
See [NOTICE](NOTICE) for attribution.

The license covers the source code in this repository. Product documentation,
catalog data, and other third-party materials retain their own licenses; the
Apache License does not relicense them.

## Trademarks and Affiliation

Sean Galliher is a Microsoft employee. Company Composer is his independent personal project. Microsoft and GitHub do not sponsor or endorse it. Microsoft, Copilot, Copilot
Studio, Dynamics 365, and Agent 365 are trademarks of the Microsoft group of
companies, and GitHub and GitHub Copilot are trademarks of GitHub, Inc. They
appear here only to describe compatibility. Other product and company names
mentioned in the documentation belong to their respective owners. Section 6 of
the Apache License does not grant permission to use the project name or any
third-party mark.

## References

- [Copilot Studio workflow agent nodes](https://learn.microsoft.com/microsoft-copilot-studio/workflows-experience/agent-node-workflow)
- [Connect to Microsoft Copilot Studio with MCP](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/copilot-studio-mcp)
- [Dynamics 365 business process catalog](https://learn.microsoft.com/dynamics365/guidance/business-processes/about)
- [Dynamics 365 ERP MCP](https://learn.microsoft.com/dynamics365/fin-ops-core/dev-itpro/copilot/copilot-mcp)
