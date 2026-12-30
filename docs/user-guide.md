---
title: User Guide
description: How to use the guided demo, Home, outcome scorecards, and the process catalog with Copilot Studio drafts.
---

This guide describes what each part of the workbench does and what it does not
do. For installation, see the [development guide](development.md).

## Check the installed version

Open **Settings**. The version beside Appearance, Connections and Diagnostics
identifies the running desktop package. Expand it to copy build details for
support. Two installations can have the same Alpha version. Compare the short
build ID with the Git commit to tell them apart. The sample organization
shows the same version. No Studio connection is required.

## Company portfolios in the desktop Alpha

The desktop app opens **Home**. Create a company without connecting an ERP,
open an existing company, or take a guided tour in Northwind. To begin with
a procedure or the Business Process Catalog, use **Start with a process**.

Open a company and choose **Add from library**, or start at **Explore blueprints**
and pick a destination company. Select a shared process under its business
area, review its steps and choose **Review for** the destination. Check the
owner, reviewer and local differences. **Create company draft** makes an
independent copy without deploying a workflow. If a copy exists, use
**Open company version**. Use **Back to model** from the drawing to return.

If you are just browsing, choose the company name above **Add a blueprint**
or **Back to** your company in **All library designs**. Composer returns to
the process and lifecycle stage or company view you left during this visit.
Switching destinations clears that return path. Composer automatically
checks the local workspace when you return. If another window saved a
new revision, Composer opens Design for review. If the workspace is
unavailable, choose **Refresh** to retry the check.

From **Add from library**, you can also start with a procedure, browse the
catalog or open **All library designs**. Saving a shared process and adding it
to a company are separate decisions. Check the destination before creating a
company draft. Cancelling the second step preserves the shared design.

Expand **Required designs** on a collection to see its roles, approvals,
company inputs, workflow, app, agent and skills. Choose **What if a dependency
is unavailable?** and pick an item to trace affected components. This checks
the blueprint's declared requirements only. Verify access and availability
in the environment separately. Standalone designs show **Roles and review
steps** instead.

### Work inside a company

Use **Company structure** to choose a different organization or **Review core
setup** to inspect its foundation. The workspace keeps the current company
in the heading. The model views use the same records.

- **Processes** groups the company's drafts by business area. Select a process
  to review its owner, measure, requirements and any linked company targets.
- **Strategy and OKRs** connects objectives to measurable key results through
  capabilities. Select a linked process to inspect its design. Recheck stale
  links after a revision.
- **People and tools** shows the roles, agents, workflows, apps and skills
  used in the selected company. Choose an item, then **Review activity and plans**
  for a specific assignment. Check the date and compare recorded work with proposed
  responsibilities. When the same agent supports two steps, each has its own
  evidence. Open the step and use **Back to model** to return to that assignment
  when the design and link are unchanged. **Full model** includes enterprise comparisons and asset management.

The lifecycle controls describe what you want to do with a process. Switching
between them does not change the process status.

| View | What you can do |
| --- | --- |
| Design | Inspect the blueprint and assign responsibilities. |
| Simulate | Use **What if?** to compare estimates under different assumptions. |
| Build | Prepare a workflow and check existing links before deployment. |
| Operate | See which links are marked published for the current blueprint. Verify live state separately and review outcomes. |
| Improve | Review outcomes, then use **Change plans** to compare proposed changes and operating history. |

Before creating a company draft from a collection, check **Review differences**. Expand an existing process to see which definitions match and which depend on a change. A matching name or revision alone cannot establish a match. The comparison covers the collection specifications, not local diagram edits or live connections. A new draft leaves the existing processes untouched.

In **Operate** or **Improve**, choose **Compare with operations** to see dated owner reports alongside proposed changes for the selected company and process. Check the revision before comparing results. **Open current blueprint** returns to the design without applying the proposal. Use **Edit diagram** and **Save revision** to record your changes.

Expand **Compare roles and tools** to inspect a process owner, agent, workflow or other linked component. Select a date to check owner reports and recorded cases. The selected proposal shows planned responsibilities. Use **Show step on blueprint** to go directly to the linked step. A step visit alone cannot identify the person or tool that performed the work. A saved Studio check describes the last check, even when you select an earlier date.

A saved publication label is not proof of execution. Simulation estimates
and measured outcomes have different sources. Returning after an edit
opens Design for review when the process or blueprint revision changed.

For the cross-company map, choose **Portfolio**. Choose the company, then select a process to
preview its design. **Open blueprint** gives the drawing the full window.
**Portfolio** takes you back to the map. The surrounding workspace follows the
system light or dark theme. The drawing keeps its blueprint colors.

**Reuse settings from a working company.** Choose the destination company,
open **Company design → Configuration**, choose **Dynamics 365** and expand
**Start from an existing Dynamics 365 company**. You can work before linking
the target to an environment or proposing a new legal entity.

1. Enter the source Finance host and legal entity. Open both displayed queries
   in an authorized browser. Save each JSON response locally (16 KiB maximum).
2. Choose the two files and select **Review Finance settings**. Both responses
   must identify the same source host and company with exactly one row each.
   If either fails, check the named file. An empty result can mean a filter
   or restricted access. Only explicit access errors are identified as such.
   Expand **Where the four settings come from** to review coverage.
3. Optionally download a private snapshot. Keep this file local. It contains
   the source host, company code, import time and four settings. It is separate
   from a shareable blueprint. To reopen it, select **Private snapshot**.
   Optionally set the earliest acceptable import date in UTC before choosing
   files. This checks both saved imports, including the comparison. Changing
   the date clears the review. Export age and authenticity remain unknown.
4. **Compare another snapshot** checks two files for that same host and code.
   Names alone cannot verify calendar periods or account definitions. The
   import time does not identify when a setting changed.
5. Select only the values you want to reuse. **Copy selected settings to draft**
   leaves other fields alone. Check local requirements, dimensions and
   account structures before saving. Revisit any new-company proposal when
   changing its country. No ERP operation runs during this review.

### Reuse setup decisions in another company

Under the reviewed snapshot, expand **Create a reusable Finance variant**.
Decide what to do with each of the four settings.

- **Keep private value** retains that source value only in a private file.
- **Ask for a local value** prompts each destination for its own answer.
- **Map a shared reference** requests a target calendar or chart name. Check
  the actual definition separately before relying on a matching name.
- **Exclude from changes** leaves the target as it is.
- **Leave for owner** defers a decision and prevents copying the variant.

Under **Save as a new variant**, download the private file to continue
later. Choose **Company ledger** for basic finance setup or **Invoice review**
to include procurement, payables and matching. Explain exclusions. They keep
the destination setting in place. The owner still needs to complete the
required setup before review. Earlier files have no setup checklist.

Choose **Preview portable rules**, check the file and select **Download
portable rules** to share without source values. Kept codes
become local questions and kept names become shared reference requests.
Review before sharing. Neither file includes your local answers, mapped
names, environment, legal entity binding, approval or connection. A private
file can contain confidential names. Keep it separate from shared files.

In the destination design, select **Dynamics 365**, expand **Start from an
existing Dynamics 365 company**, and choose **Finance variant or portable
rules** under **Source**. Open the file. Verify the target, answer questions
and expand **Process impact**. This preview also appears when you select
settings directly from a snapshot. It counts each process once and shows
which owners and steps depend on a changed value. For example, a fiscal
calendar can affect invoice approval through the company ledger and payables
controls. Suggested links still need review. Resolve outdated links in
**Business Core** before copying. Missing setup can be completed in your
draft. Confirm the target in **Core setup** to see which prerequisites
to check first.

When the calendar or chart changes,
choose **Compare with saved companies**. Link the entity and environment
first. Composer compares the current and proposed names with the latest
local designs for other entities in that environment. An incomplete design
can still match one setting. Uncertain targets remain unresolved. A name
match is a reason to check Finance, not proof of a shared record. Compare
again if another company changes. No comparison data travels with the file.

After copying from a file, **Business Core → Last Finance file** shows its
reported revision. If all your answers already match, choose **Link matching
settings** to attach a version two checklist without changing any values.
The note distinguishes matched and copied settings and records why others
were excluded. Later edits are marked even
if you restore a value. Saving preserves that note with the design. A new
file replaces the note and switching to Independent removes it. File history
cannot prove approval or verify who created the file.

To reuse this setup, select **Preview next revision** in the note. Inspect
the portable file, then choose **Download next revision**. It carries the
checklist, anonymous history and decisions. Kept codes become local questions
and kept names become shared references. The recipient supplies all local
values. Downloading leaves the design unchanged. For older notes, reopen
the original file to continue its history.

### Review a newer Finance blueprint

In **Configuration**, open **Start from an existing Dynamics 365 company**.
Select **Review a parent update** under **Source**. Choose a portable file
that continues the linked file’s full revision history. Confirm its origin
separately. Private files, sibling branches and older versions cannot update
this link. Older links without saved parent rules require all four decisions.

Compare each earlier rule with your local choice and the incoming rule.
For example, a parent can request a shared chart while one subsidiary
keeps its local exclusion. Choose separately for each company. An owner
question needs a local decision. The stronger setup checklist stays in force.
Review affected processes and missing setup, then select **Apply reviewed
rules to draft**. This changes the linked decisions only. Your current
values remain in place. Save the draft to retain the update or discard it
to keep the previous link. No ERP changes are made.

**Copy variant to draft** affects only the current unsaved
design. Run **Check dependencies** before saving. Linking the target and
reviewing its prerequisites remain separate.

Each download creates a branch from the opened file. Reopen the latest
file to extend its history, up to 64 revisions. Anonymous revision tokens
show claimed ancestry only. The file history stays separate from the
company's own saved revisions. Closing this review clears unsaved choices.

### Compare two companies’ recorded setup

Open **Company design → Progress → Compare companies → Compare recorded setup**.
Choose two existing Dynamics 365 companies and check their environment IDs
and saved revisions. Expand a setting to see its evidence dates and the
processes and owners linked to it. A matching calendar name alone tells
you nothing about its periods. Review the definitions, then mark the pair
equivalent, different or excluded. Filter to unmapped references to continue.
These interpretations expire when you change the pair, refresh or exit.
To investigate drift, compare each company with its own reviewed design.

### Investigate a possible change in Finance

For an existing Dynamics 365 company, open **Company design → Review →
Compare with a reviewed design**. Choose a local owner review from the
last 30 versions for this company, legal entity and environment. Review
the recorded values and dates against that version and the current design.

Open **Compare saved evidence** to check the latest two consecutive saves
against the same review. Both must be saved for this target at or after
the reviewed version. At least one must contain evidence. A later reading
from the same source can show a new difference or a return to the reviewed
value. Saving the same observation again cannot confirm a repeat check.
If the source changes, a reported value disappears or two different
manual values share a date, inspect both records before deciding what to do.
The comparison never closes a follow-up or changes the baseline.

- **Design change only** means the recorded setting still matches the
  reviewed design.
- **Possible drift** means the recorded value differs while the design
  stayed the same. Verify it in Finance before acting.
- **Matches changed design** means a newer proposal agrees with the
  recorded value. The earlier difference is still visible.
- **Competing changes** means the new design and reported value differ
  from each other and from the review.

Expand a setting for sources and potential downstream owners, including
indirect dependencies. Use **Show all settings** to inspect matches too.
Missing, conflicting or older evidence stays outside the comparable count.
An entry dated on the review day has no time of day. An import date records
when the file was read. Neither proves the sequence of changes in Finance.
Switching tabs clears the baseline choice. Comparing never records an
approval, changes a saved version or writes to Finance.

### Follow up on a configuration difference

Save the current draft, choose a reviewed baseline and expand a difference.
Under **Record follow-up**, choose an action, enter the responsible owner
and describe the next step. Review the decision before saving it. Assigning
a review sends no notification. A proposed amendment or remediation plan
leaves the design and ERP unchanged.

**Temporary exception** is available only for possible drift from an
unchanged target when dependency fingerprints still match. Enter the last
valid UTC day. The exception expires at the start of the next UTC day.
It documents a local decision and never clears a deployment check.
Investigate unknowns or conflicting observations before considering an
exception. The owner name is self-reported.

Reopen the same baseline and expand **Decision history** for a setting to
see its last 30 entries. A new decision supersedes the previous one and
leaves its record intact. A different design revision or dependency set
requires a fresh review. Earlier decisions remain visible while their
baseline is among the 30 recent revisions and still matches the target.
Keep notes free of sensitive details. Records live in the local workspace
and its backups, separate from portable blueprints.

To rename a step in an editable design, double-click it or focus it and press
**F2**. **Enter** accepts the change and **Escape** cancels it. Both return
keyboard focus to the step. Review the change before saving a revision.

To create workflow drafts in an existing environment, open **Connections** and
sign in to Copilot Studio. Use the optional administrator section only if you
need to create a new environment. That action requires a separate Power Platform
CLI sign-in.

1. Choose **Manage companies** and **Add company**. Enter a name and, optionally, a legal entity code. Use distinct names for each company.
2. Open **Shared & unassigned**. Existing records start here. Create a process from a starter, procedure or catalog entry, or open an existing process.
3. On **Overview**, choose **Use in a company**. Alternatively, select a company in the header and choose **Use shared process**. Set the owner, reviewer, current practice, target, local changes and success measure.
4. Select **Create company draft**. Use **Customize for company** to change those choices later. For local steps, open **Blueprint** and select **Open blueprint editor**.
5. Return to **View shared process** and repeat for another company. Expand **Compare companies** to review owners, measures, workflow counts and revisions. The header filters portfolio lists. The library and catalog remain shared.
6. When the shared design changes, review the update notice and any step text differences. Apply changes manually in the local editor. Routing, evidence, agent models, approvals and connections require independent review.

The base and its company drafts are separate records in one local workspace. Counts include each record. Process text and instructions carry into a draft. The original source documents, runtime bindings and workflow links stay behind. Use sanitized shared text, keep unrelated clients in separate workspaces and verify any Studio target independently. Company codes and reviewer roles are planning information only.

## Guided Demo

Select **Start guided demo** on Home, choose **Guided demo** in the sidebar, or
open <http://127.0.0.1:5173/?view=demo> with the app running. No process selection,
tenant credentials or live model connection is required. The tour can complete
while the workspace API is unavailable, provided the frontend assets can load.
If the chart module fails to load, numeric sample values remain available.

Use **Guided** for prompts and key points, or **Presenter** for per-step talking
points. Next and Back follow the sequence; the journey strip selects a stop.
Later stops require the prepared blueprint. Exit returns to the context from
which the tour was started. Restart requires confirmation and resets only tour
state. Exiting or reloading discards tour edits, not saved workspace content.

### Five-Minute Walkthrough

1. Catalog: Show scenario `75.40.030.600`, Create purchase orders in Dynamics
   365 Supply Chain Management, from the July 2026 Business Process Catalog.
   The system-process titles are Create purchase orders (`.100`) and Add lines
   to a purchase order (`.400`). Open the source caveat to distinguish the
   title/hierarchy association from an explicit workbook-to-Learn link.
2. Requirements: Review the public procedure and separately marked synthetic
   control policy. The example uses USMF, vendor US-101, item T0004 in Black,
   site 2 and warehouse 21. Change the quantity from 1 to 3, then select
   **Build demo blueprint**. This reveals prepared content; it makes no AI call.
3. Blueprint: Select an agent and inspect its sources. Choose a model and
   select **Apply edits**, or click **Download HTML report** to preview the
   printable one-page report. The demo revision changes; no workspace record is
   saved. Unapplied edits must be applied or reset before changing stages.
4. Workflow: Inspect the actual compiler's two-agent Copilot Studio review
   plan and its model choices. Reads, rules, approval and writes are explicitly
   unconfigured. In the live workspace, the Copilot Studio MCP panel can
   validate, create, and read back this review draft in a Sandbox or Developer
   environment; the tour stays offline.
5. Simulation: Select **Simulate request** for the normal case, then try
   Repeat request, Missing information and Rejected approval. Adjust monthly
   cases, USD per Copilot Credit, baseline manual minutes per case, or optional
   human hourly rate to observe live per-step Copilot Credit, token, and
   Dynamics 365 ERP MCP Server spend (return to Step 3's inspector to change
   agent model choices and see their cost impact). A repeat creates no
   additional example records. **Clear example records** replays the normal
   case without losing model choices or restarting the tour.
   In the full **Credits & ROI** view, expand **What if the workflow starts
   more or less often?** to model batching, empty checks, duplicate deliveries
   and retries. Enter the average credits and tool calls for one start,
   excluding steps already counted downstream. The temporary comparison
   uses the current case mix and unit price. Clear it to reset those inputs.
6. Outcomes: Review the modeled monthly Copilot Credit spend, ERP MCP cost,
   and projected ROI linked live from Step 5 alongside the independent ten-case
   synthetic scorecard. Download the demo pack, then finish the tour. Baseline
   review, complete order totals and realized ROI remain outside this
   illustrative example.

The downloadable `guided-demo-handoff` contains the source references, guide and
presenter notes, current demo blueprint, tool-free review plan, authoring pack,
latest simulation and illustrative scorecard. It is not a native import, an
approval or an execution receipt. Simulation runs in memory and does not execute
the compiled review plan. No business reads, ERP writes, external communications,
new native workflow, publication or paid model invocation are initiated by tour
controls. Normal workspace loading may still make read-only local API requests.

The public [Business Process Catalog](https://aka.ms/BusinessProcessCatalog)
and [Create a purchase order procedure](https://learn.microsoft.com/dynamics365/supply-chain/procurement/tasks/create-purchase-order)
ground the example. The catalog scenario's project-specific description is kept
as a source caveat; the tour follows the general Learn procedure. Requests,
approval policies and outcomes are explicitly synthetic, not tenant evidence.

## Home and Recent Work

Home is the default workspace. Continue working retains up to twelve recent
contexts and eight pins in this browser, using only identifiers, exact revisions,
timestamps and pin state. Clear recent preserves pins; unpin removes that
exception. This is local browser history, not an authenticated personal work list.
Missing revisions remain explicit and never resolve silently to the latest record.

Unfinished work resumes process drafts, applied blueprint edits and staged
generation inputs within the current session. Unsaved content is not persisted
in browser history. Reloading does not restore unsaved drafts or staging inputs.
Unapplied inspector fields retain the existing within-blueprint lifetime only.

Needs attention shows saved blueprint review state, workflow source-version
differences and recorded generation issues. History reads are bounded to the
first page for at most twenty processes; partial, failed and stale coverage is
explicit. These actions open the relevant context and do not automatically
retry a job, create a workflow, authorize an action or approve a blueprint.

Process outcomes and Business value distinguish goals, scenario forecasts and
measured results. Home loads exact saved measurement plans for at most twenty
processes, with unknown, unavailable, not-checked and empty states distinguished.
Unsaved plan edits take precedence over saved values in the current session.
Scorecard previews can display imported unverified means; measured portfolio
results and realized ROI remain unconnected.

The example-origin filter is in Templates; synthetic calculations never enter
Home's operational totals.

## Templates, BPC Taxonomy, and Cowork Cookbook

Choose **Blueprint library** to reuse a design. Under **Community**, filter by
industry template, collection or standalone process. Under **My library**, choose
**Company templates** to browse shared processes for a company. Search for a
linked design such as **Three-way matching** to find the collection that includes
that skill. **Clear filters** restores the full list in the current view.
Use **Import JSON** to preview a downloaded blueprint, collection or company template.

Open **Process catalog** in the sidebar to browse 16 local workflow starters or
select **Load Microsoft catalog** to download the November 2026 workbook
directly from Microsoft. Composer checks the pinned workbook and keeps it in
your local workspace. Filter by Finance or Supply Chain Management, or switch
to all applications. Search by process, scenario or sequence ID. Select a
process and choose a Microsoft scenario. Composer uses local rules to suggest
evidence, a connector, a review agent, an owner and a human approval point.
It includes up to three related system activities as evidence checks. Change
the owner and edit the steps to fit the actual procedure. Enable the second
agent if evidence intake and analysis should be separate. This option adds
one agent step and can affect cost. Select **Create workflow blueprint**.
Creating a local blueprint preserves the catalog release and sequence ID.
Review the design and choose **Create workflow** for Studio validation.
A catalog row alone cannot specify your data, permissions or business rules.

For the connected invoice example search for **75.50.020.000** and choose
**Start with a procedure** and **Try vendor invoice exceptions**. The reviewed
mapping has a dedicated guided sandbox check. Use the portfolio's procedure
option for documents outside the catalog.

Under **Agents** or during workflow review, open **Plan a Copilot or Cowork task**.
Use **Use recipe** on a suggested match or paste a recipe URL. Review the
instructions and replace placeholders. Suggestions use read-only prompt recipes
marked verified in the Cookbook when indexed. No external prompt is executed.
Save the handoff in this local profile or copy it into Studio. Configure the
actual action in Studio and verify its connections and permissions separately.

### How catalog drafts work

Process names, business areas, product labels and scenario rows inform the
recommendations. Check policies, thresholds, approvers and connector availability
with the business owner. The Studio draft sequences advisory agents. Its
blueprint also records the approval and rejection paths. Configure source reads,
Approvals and any subsequent actions in Studio before relying on them. Existing
blueprints stay unchanged. Start again from the catalog to generate a new one.

Recipe titles and links come from [Cowork Cookbook contributors](https://github.com/seangalliher/Coworkcookbook)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The local index
selects metadata and links to the original recipes. To refresh from the app
directory, run `node --import tsx scripts/index-cookbook.mjs <recipes-directory> <pinned-workbook> <sitemap.xml>`.
The index matches full catalog tags plus reviewed supplier invoice selections.
Availability and plugin requirements can change, so check the original recipe.

Blueprint Composer is a sister tool to
[Cowork Cookbook](https://coworkcookbook.com/), which shares the same BPC
taxonomy slugs:

* Use **Cowork Cookbook** when an operator wants interactive Microsoft 365
  Copilot Cowork prompts and skills for ad-hoc Dynamics 365 tasks.
* Use **Blueprint Composer** when a business process requires a
  versioned blueprint, explicit human approval gates, modeled Copilot Credit and
  ROI economics, and a governed Copilot Studio workflow draft.

Both projects are independent community tools and are not affiliated with or
endorsed by Microsoft.

## Sources Drawer and Document Extraction

In **Blueprint sources**, select a line citation from a local file import.
Choose **Show surrounding lines** to check nearby conditions or column
headings. Line numbers refer to the extracted file, starting at 1 in each
document. A page, Word paragraph or table label appears when the extracted
text has a preceding location marker. Context requires an exact match at
the saved lines in the indexed file. It does not change the citation.

In the **Sources** drawer, you can paste text or upload up to five documents
totaling at most 50,000 characters (including catalog metadata):

* `.txt` and `.md` files are read locally in the browser as UTF-8 text.
* `.pdf` and `.docx` files (up to 5 MiB binary each) are extracted locally on
  the Composer API server with page (`[Page N]`) and paragraph (`[Paragraph N]`)
  anchors so evidence quotes point back to their exact location in the source
  document. For a separate “Example payload” or “Sample payload” caption
  ending in a colon, the extractor recognizes a switch to fixed-width text
  immediately below it. The caption may include “for step 1” or another
  step number. The extractor adds visible code fences around that example
  so numbered data stays out of the process map. For PDFs, this works
  across adjacent pages, including a caption at the bottom of a page.
  Each page keeps its own source text. A matching “Page 2 of 3” header
  or footer can sit between the parts. A blank page, a recognized step
  table or a switch back to regular text ends the example. Check the
  boundary when there are other running headers or the following steps
  use the same fixed-width font. Word paragraph and character styles can inherit
  fonts from a parent of the same kind. Direct formatting takes precedence.
  Check examples with theme fonts or unresolved character styles manually.

  A single-cell Word row keeps paragraph and line breaks. For multiple
  cells the extractor separates columns with ` | ` and writes a literal
  pipe as `\|`. It escapes a fence marker at the start of the first cell.
  Explicit lists in a recognized action column can produce several steps
  citing the same row. Composer reads a procedure table inside an otherwise
  empty, unmerged one-cell layout table using the inner columns. If the
  outer cell also contains instructions, nested text stays in a fenced
  passage for review. In a multi-column table, a single leading role or
  instruction can be kept separately from nested examples. Open the cited
  row in **Sources** and expand **Inspect nested evidence** to check the
  outer value and the table, row and cell of each example. Assign ambiguous
  roles yourself. Reimport old files to collect these details.

  PDF text has no paragraph markers. Composer uses spacing, size, font,
  direction and columns to identify paragraph breaks. In a short list
  with too few lines to estimate spacing, a lowercase continuation may
  belong to a long step if it is indented under the action or the next
  list marker follows at the same spacing. Check **Correct steps and roles**
  for conditions that may have been separated from an action or headings
  that may have been joined to one. The ordinary line spacing is measured among lines of
  the same size and font in the same part of the page, around the line and over
  that part (a run of lines that are never more than six text heights apart), so a
  footer in small print, or set apart from the body, does not change it. The size,
  the baseline and the font of a line are
  those of most of its text, so a large list number does not decide them, and a
  phrase in bold inside a sentence leaves the font of the rest of it in common. These
  blank lines add a character each to the extracted text and so to the 50,000
  character limit.

  On newly imported PDFs, expand **Check the next PDF line** or **Why the
  PDF paragraph ended** in the review or in **Sources**. Composer displays
  the next line and compares its indentation, spacing, font and size to the
  first line. For a long unfinished item, a hanging indent can preserve a
  lowercase continuation even when the document contains wider paragraphs.
  If a heading looks identical to body text, use **Where does the action
  end?** to correct the step and keep its full excerpt. Repeated pairs and
  unsupported layouts may have no measurement.

  In Markdown, quote a literal `<!--` marker and close real comments with
  `-->`. An unfinished comment can hide the rest of that file. Escape pipes
  inside table cells as `\|` so the following columns stay aligned.
* Extraction runs completely offline with no network access, no macros or
  external Word templates, no PDF JavaScript or XFA forms, a 100-page PDF limit,
  and ZIP decompression-ratio checks to block zip bombs. Agents receive only the
  extracted plain text, never the raw binary file.

## Downloads from a Blueprint

The blueprint toolbar has six downloads. Each is built in your browser from the
version on screen, and none of them sends anything to the API or to Copilot Studio.
The buttons are disabled while the blueprint fails validation, and the process kit and
the business skill are also disabled until the blueprint is saved and while it has
unsaved edits, so that the revision they record is the one that exists.

* Mermaid source (`.mmd`) draws the flow in any Mermaid renderer.
* The JSON authoring pack (`-authoring-pack.json`) is the reference that the Copilot
  Studio authoring path starts from. It is not a native import and not a deployed
  workflow.
* The HTML report (`-report.html`) describes the blueprint for someone who does not
  use the Composer.
* The Word report (`-report.docx`) exports the same accessible structure (real
  Word headings, repeating table header rows, table descriptions, and boundary
  notices) and lets you optionally include Decision Lab Copilot Credit/ROI
  projections (with stated assumptions) and registered Copilot Studio draft state
  with verified service revisions. Both optional sections stay omitted unless
  explicitly checked.
* The process kit (`-process-kit.zip`) is a draft meal kit for performing the process
  with Copilot Cowork: prompts, a draft business skill, the sources, and a modeled cost
  and value. See [What is in a process kit](#what-is-in-a-process-kit).
* The business skill (`<skill-name>.skill`) is the draft skill of the process on its own,
  as a file that Copilot Cowork takes when you upload a skill. See
  [The business skill on its own](#the-business-skill-on-its-own).

The report is one page with no script and no external resource, so it opens in any
browser and prints to PDF from the browser's print dialog. It follows the system's
light or dark setting. It lists the roles, and the steps in the order the process
reaches them with each step's role, what happens, linked sources and next step. It
also lists the decisions, approvals and rules, the agent review steps with their
model choices and warnings, the assumptions and open questions, and the evidence,
with each source's title, kind, provenance and a quote of up to 800 characters. The
summary says whether a person reviewed the blueprint and states that a review is not
business approval and that nothing in the blueprint has been executed or published.
The report does not verify the sources, and it does not include economics, Decision
Lab results or Copilot Studio drafts.

### What is in a process kit

The kit is one folder in a ZIP, built in your browser from a saved blueprint revision. It
writes a file and nothing else: it approves, publishes, uploads and runs nothing, and
everything in it is marked draft, whatever the blueprint review says, because nobody has
reviewed the skill or the prompts.

* `README.md`, and `kit.yaml` with the process, the blueprint revision and its content
  hash, what the process reads, what it would change after approval and which
  approvals it needs.
* `prompts/run-the-process.md` and `prompts/review-before-approval.md`. The first one
  stops at every decision and approval, because a named person chooses the outcome, and
  describes every action as proposed, never as done.
* `skills/<name>/SKILL.md`, a draft business skill in the Agent Skills format. It lists
  every step with the step that follows it (and, at a decision or approval, the step
  that each outcome leads to), the instructions of each agent step, and every decision,
  approval and assumption, and it never shortens what the blueprint says. A blueprint
  whose skill would be larger than the 1 MB that Copilot Cowork takes is refused, not
  cut. Wording from the blueprint is shown as data under a caution. Wording that holds
  a link, code or markup is left out of the skill, the prompts and `kit.yaml`, field by
  field, by a filter that is a precaution and not a guarantee, so a person still has to
  read the skill; the full wording is in the blueprint in the Composer.
* `references/cost-estimate.md` and `references/business-value.md`. They model one run
  of the complete Copilot Studio workflow that the blueprint describes, including the
  actions that would follow an approval; they are not the cost of using the kit's
  prompts in Copilot Cowork, and they are not measured usage, a quote or realized
  savings. They list every assumption exactly as the model read it, with nothing
  rounded, from the Decision Lab assumptions for this
  revision or from the Decision Lab defaults, and say which. A rate that is not set
  stays unknown and is never shown as zero. The credit price and the hourly rate must
  have at most six decimals, because the model holds money in millionths of a dollar.
  The cost file also states the day on which a selected model's retirement was judged,
  which is the day the kit was built.
* The figures are the model's own, so they agree with Decision Lab. The monthly figures
  are worked out from the credits and minutes of each path before they are rounded for
  display (`#88`), so they are not the rounded figures multiplied by the cases per
  month, and each file has a Precision section that says so. Money is held in millionths
  of a dollar: a net effect or a cost of no more than a cent a month is shown as not
  resolved, and a return is not stated when either is that small.
* `evidence.json`, the sources of the blueprint as they are (the first 800 characters
  of each, with its length and a hash of the full text, marked when the rest was left
  out). It is a record to check, not a skill, so do not upload it.
* `manifest.json`, with the size and hash of every other file.

A kit is built from a blueprint of at most 512 KiB of JSON, which is what the Composer
accepts in one request when you save. A larger blueprint, for example one that a pack
imported, is refused before anything is built, with a message that says so: split the
process into smaller blueprints. The limit is a budget for the files that are built, not a
statement that a blueprint is or is not saved. The kit is built from a copy that is made
when you press the button, so editing the blueprint afterwards cannot reach a kit that is
being built.

The same blueprint, process, assumptions and build time give the same bytes in every
locale and time zone, from the same version of the Composer. The kit sets no license.
Upload the skill to Copilot Cowork yourself after a person has read it. Each built-in template includes its matching synthetic sample.case.json.
Check the original example against any customizations.

Under **Agents → Business skill → Package for reuse**, choose an export after local review.
Composer checks the saved process, blueprint and skill revisions again before download.

* **Process kit** includes source excerpts and the reviewed skill alongside a generated draft.
  This path uses the default model assumptions. For custom estimates use the blueprint toolbar.
* **Cookbook draft** packages a standalone prompt and skill. Supply the author handle, process tag,
  origin, data impact and license. Confirm the rights to share the entire example. Validate tags
  against the Cookbook taxonomy before submission. Recipe review is still pending.
* **Cowork plugin** includes the reviewed skill and two icons. Supply your publisher URLs and
  a stable app ID. Keep that ID for updates. No connectors are included. Check the
  [Microsoft requirements](https://learn.microsoft.com/en-us/copilot/cowork/cowork-plugin-development)
  before installation.

Only the process kit includes blueprint evidence. Always read the authored instructions and
worked example for sensitive data before sharing. Files stay local until you share them.

### The business skill on its own

**Download business skill (`.skill`)** gives the draft skill of the saved revision without
the rest of the kit. The ZIP contains `SKILL.md` at the archive root. It
is the same `SKILL.md` that the kit holds, written by the same code and checked against
the same limits, so a skill that Copilot Cowork would refuse (more than 1 MB) is refused
here and is not cut. Upload it in Copilot Cowork as a skill, after a person has read it.
Like the kit, it is built in your browser from a copy of the blueprint made when you press
the button, writes a file and nothing else, and gives the same bytes for the same
blueprint on any day. What the file does not carry is said when it is downloaded: the
prompts, the evidence excerpts and the modeled cost and value stay in the process kit;
this shortcut always generates a fresh draft. To export a reviewed version, use the skill editor.

### Review a business skill

Open a process with a saved blueprint and select **Agents**. Choose the source,
highlight the relevant passage and use the draft action. Check the procedure
against that passage. Fill in the business objects, owner and a worked example.
Select an agent if you want a reference to include in its instructions.

Save the draft, try the example yourself and record who reviewed it. This records
a local attestation. Composer cannot authenticate the reviewer or run the example
in the destination. Changes require a new review. Previous versions stay in the
local history for this process.

For an imported invoice collection, open **Agents → Business skill → Use
collection skill**. Review the matching prompt and example. **Use in this
draft** replaces the editable instructions and related fields, keeping your
portable name, owner and selected evidence. Verify the exact passage supports
the proposed procedure. The ERP evidence retrieval procedure remains separate.
Save, test and review the draft before export.

Download SKILL.md, a Cowork .skill archive, ERP Markdown or a Dataverse ZIP.
For an agent with the Microsoft Copilot harness, follow
[Microsoft's upload instructions](https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/skills-add-existing)
to add the reviewed Markdown file in Studio. Check the name and test in
Preview. Usage may consume Copilot Credits. Keep the separate collection
credits with any adaptation you share and document your changes.
For ERP enter the name and description separately. Review permissions and activate
in the target yourself. Source quotes, review records and agent bindings stay local.
The export count records files prepared, not successful uploads or executions.

In **Browse model**, use **Show in each process** to find People, Agents,
Workflows, Apps or Skills across the selected company. Search narrows the
processes while the filter controls which roles and assets appear inside them.
Choose an item to see where it is used. **Back to model** returns to that item.
When you open a map or linked workflows from a role or asset, choose
**Back to company model** to return to the same search and selection.
This shortcut applies to the current session and checks the process and design
versions before restoring your place. A changed design needs a fresh selection.
An agent's accountable owner appears under People. Skills includes business skills.

When reviewing changed controls, check any missing or detached policy sources
alongside the responsible role. A revised policy needs review even if its
title stays the same. A local replacement does not establish that the shared
policy change has been applied.

### Preview a company design

Select a company in the portfolio and open **Company design**. Begin with Acquisition,
Joint venture or Professional services. Compare the suggested business areas with
adopted processes. Expand a process to see its owner, outcome, workflow versions
and available invoice follow-up comparisons. A linked workflow alone does not
verify service availability or performance.

In **Company templates → Review what’s included → Company settings**,
select a setting to see which processes use it. In the manufacturing
example, purchase approval and invoice review both depend on the purchase
order policy. Invoice tolerance affects invoice review alone. Expand the
prerequisites to see why an earlier setting such as the chart of accounts
matters. The same view appears after adoption under **Progress → Delivery
by platform** for Dynamics 365 designs. Counts refer to processes in this
selection. A shared dependency does not establish a common policy value.

When adopting a template, check whether its proposed Finance event or
scheduled reconciliation covers your legal entity. Composer preserves the
original codes. If the scope excludes your company or includes others,
review the trigger in the local blueprint. A matching code still requires
checking the instance and access in Studio.

In **Progress → Process workflows**, compare the company target with
other environments. Expand the blueprint version to check a workflow ID,
saved state and last comparison, especially when names repeat. A missing
link only means the local model has no reference for that environment.
The owner-described start and tasks appear under **Delivery by platform**.

Under **Progress → Delivery by platform**, check the selected company's
Dynamics 365 scope and Studio publication evidence separately. Open a
process to see which step uses each planned app, agent or skill and
which components it requires. **Source and local changes** shows the
shared versions and the changes described for this company. Owner
descriptions identify expected Cowork tasks. They cannot confirm execution.
An agent step also needs a separate identity check in Agent 365. For a
company without Dynamics 365, select Independent to keep the same process
review without requiring an ERP comparison.

Under **Configuration** choose Independent or Dynamics 365, then propose the accounting
setup, data, policies, application and technical controls. The two-letter country
and three-letter currency checks verify the format only. An independent company
can stay unlinked. Review identifies missing dependencies and potential conflicts
before a local owner can record review. The owner name is self-reported.

Save a draft and return through **Review → Previous versions** to copy an earlier
proposal. This does not undo activity in an ERP. The latest 30 proposals are
displayed. Company and dependency changes require fresh review. No wizard step
creates environments, changes access or writes configuration to Dynamics 365.

### Turn a narrative procedure into steps

In **Blueprint library → Start with a procedure**, choose your own file.
For numbered lists and tables you can use the original extraction or select
**Correct steps and roles**. Prose opens in review automatically.

For a numbered step such as “AP Clerk checks the invoice”, expand **Review
suggested roles** and choose **Fill suggested roles**, or apply a single
role beside a step. This leaves existing roles and classifications alone.
Check every assignment. Use **Mark as human approval** or **Mark as rule**
only when it matches the procedure. Review the proposed routes before
confirming. Composer makes these suggestions locally, without contacting Studio.

When Composer joins lines in a short list item, a notice identifies the
affected steps. A heading printed like body text can look like a continuation.
Select **Correct steps and roles** and use **Where does the action end?**
to choose the last line of the action. **Keep all lines** restores the
joined wording. Check that conditions and exceptions are still included.
The reviewed table keeps the full excerpt with normalized spacing. For
longer passages, edit the action manually. Choosing the original extraction
saves the automatically joined wording.

If **Preview suggested steps** appears, compare each suggestion with its
source. Choose **Use suggestions for review** to edit them. A clearly marked
Procedure section can be read separately from a preceding table of roles.
Suggestions use explicit English roles and actions. They can miss exceptions
and deliberately skip sentences containing words such as “not” or “never”.
Add missing passages manually. Write a short action for any long excerpt
and retain its conditions. The automatic extraction scores below exclude
these optional suggestions.

Choose a sentence or highlight text in the original, then select **Add selected passage**.
Check the boundaries, edit the action, name the role and classify the step. Move the steps
into the right order. Verify rules and approvals explicitly. Changes clear confirmation.

The corrected draft uses your table and selected excerpts as its source. Whitespace is
normalized. Keep the original file separately. Labels describe the intended process and
do not create executable rules or send approval requests. To test a human decision,
start with the [Returns example](alpha-preview.md#from-a-procedure). A supported
design with one advisory agent immediately before the final human approval can
use a [separate Teams rehearsal](alpha-preview.md#try-one-teams-rehearsal-in-the-desktop-app).
The rehearsal sends a fixed example to your own account only after confirmation.
Your procedure text does not become an executable approval rule.

### Try split receipts in Studio Code (preview)

In the vendor invoice starter, open **Process details → Overview → Step assignments**.
Choose **Recurring** and expand **Check matching facts and duplicates**. Select
**Compare split receipts with Python**. The example shows how five units on
one receipt and three on another leave two of the ten billed units unresolved.
Change the case to compare a price exactly at the example limit, one cent above
it or a repeated receipt ID.

The displayed answers are expected results from fixed tests. Composer does
not execute Python or add a Code node when it builds a workflow. To evaluate
the example, expand the setup instructions and review the full source before
copying it into a [Studio Code node](https://learn.microsoft.com/en-us/microsoft-copilot-studio/workflows-experience/code-node-workflow)
in a test workflow. Use a text input named `evidence`, copy the matching sample
and compare the Run node result with the expected JSON. Studio testing may
consume credits. Use synthetic data only.

After saving a test node, reopen it and use **Compare saved source**.
Paste only the example code. The local check ignores Windows versus Unix
line endings and reports the first differing line, including changes to
indentation or a missing final newline. Verify the input bindings, policy
and error routes separately. Composer never executes pasted text.

Open **Check a sample response** and paste the Code response JSON for the
selected example. Choose **Check result**. A mismatch identifies the first
field to inspect. For a timeout or missing output, leave the field empty
and send the case to accounts payable for investigation. Choosing another
case or tolerance resets the check. The local comparison cannot establish
that Studio ran the code or that a person approved the invoice.

If the first response matches and you have a second result for the same
inputs, choose **Compare second result** to check it independently against
the same expected values. Identical pasted results cannot establish that
two runs occurred. Changing the first response clears the second check.
Close each check to clear its text.

The sample takes one order line at a time. It requires unique, normalized
receipt-row IDs and whole USD cents. It flags an absolute difference above
2% of the order unit price or $100 on the line. A positive difference means
the invoice costs more. A human still reviews the case within tolerance.
A missing result, timeout or unexpected output requires investigation.
Keep connector reads, ERP duplicate checking and approval outside this step.
A real policy and environment require separate validation.

### Review step assignments

Open **Process details → Overview → Step assignments**. Select **One case** or
**Recurring**, then **Review step assignments**. Expand a step to compare methods,
check evidence, and record the accountable role and approval conditions. Save a
draft if evidence is missing. Use **Needs review** to find unchecked decisions.

Use **Export saved decisions** for a private JSON report including local notes.
Decisions stay with the process, cadence and step ID through renames. A revision
requires rechecking. Removed steps are listed separately. These choices guide
design discussions. They do not change the executable blueprint, set permissions
or configure Studio. Edit the diagram and review the compiled workflow separately.
For narrative procedures, verify the sequence and reimport numbered tasks before
relying on the local parser.

## Outcome Scorecards

Open **Scorecard** on a Home process row or **Outcome scorecard** in process
details. The editor checks the exact saved process and blueprint content hashes
before enabling changes. Fill in the proposed owner, population, baseline and
observation periods, and up to eight metrics with explicit units and targets.
Leave unknown values blank. Baseline source and sample-size fields record
declarations for owner review, not independent verification.

Enter a change reason and use **Save plan revision** to retain a local draft in
SQLite. Plan revisions have their own version sequence and content hashes;
saving does not change the process or blueprint. Reload restores the saved plan.
**Inspect saved revision** is read-only; using an older revision as a draft
requires explicit replacement and a new save. Superseded source contexts remain
inspectable but cannot accept new plans, evidence previews or review handoffs.

Conflicting saves retain your edits. Inspect the latest history before choosing
**Keep draft on latest base**. An interrupted save retains its original request
ID for **Retry plan save**, including after a source revision advances. Integrity
failures do not clear that identity; **Export pending save request** retains a
recoverable request without claiming it succeeded or repairing stored data.

**Export plan** downloads a draft JSON plan; **Import plan** validates its exact
source context before explicit replacement. **Export review handoff** pins a
selected saved plan and proposed reviewer, with all review checks pending.
Save current edits first or explicitly inspect an older saved revision. No
reviewer identity is authenticated and no business approval is granted.

Unsaved edits, evidence files and previews remain in React session state, not
browser storage or the protected evidence ledger. Reloading loses those temporary
values but retains saved plan revisions. A saved draft is not a reviewed baseline.

**Import evidence** accepts a permitted, sanitized JSON envelope of at most
200,000 UTF-8 bytes, 20 cases and 200 events. **Preview evidence** uses a disposable
in-memory ledger to validate correlation and calculate imported per-case means.
The response remains `imported-unverified`, `persisted: false`, and
`executionClaim: NOT_INFERRED`. Protected evidence ingestion still requires
trusted identity; this preview does not enable it.

The preview excludes synthetic/test events, ambiguous observations and cases
sharing receipts or native runs. Missing cost or outcome coverage keeps cost
per successful case unknown. Failed and denied case costs are included in the
numerator; capacity is not cash savings, and realized ROI is not calculated.
See [the import contract and review gates](implementation/outcome-scorecard.md)
before preparing a file. No live native or business-system action is initiated.

## Process Catalog and Copilot Studio Drafts

Open **Processes** for the catalog and read-first process overview. Select
**Edit process details** to change metadata. Reusable blueprints have their own
**Templates** destination. Each process references an existing blueprint, its business
area and owner, an intended outcome, a measurement definition, and registered
Copilot Studio workflows. Outcome metrics are goals, not observed results.
Registration does not discover or synchronize every workflow in Copilot Studio.
Within a process blueprint, **Design**, **Decision Lab** and **Workflows** retain
the selected source revision. Breadcrumbs link Process, Blueprint revision,
Workflows and the exact Workflow detail, including older source versions.

Switch **Processes** between **List** and **Map**. The connected map groups the
same filtered records by business area; select an area to explore its processes,
then open a process to continue into its blueprint and workflows. Pan, zoom, fit,
the area selector and keyboard-accessible nodes support navigation. The display
preference is saved in this browser; the focused area stays within the session.
Connections represent catalog membership, not execution order or inferred
dependencies. Workflow-link counts are recorded associations, not active runs.
Unsaved drafts and missing sources remain explicit in both views.

**Create Copilot Studio draft** uses the configured dedicated browser and environment,
but opens a new workflow rather than changing the document generator. The
server pins the saved process and blueprint versions, sequences one to four
explicit inline-agent review roles, saves the new draft, and reopens it before
adding a browser-verified catalog link.

These are tool-free review drafts, not full deployments of business control
flow. When connected through the Copilot Studio MCP compiler, up to four
acyclic binary **decision** nodes are also compiled deterministically into
Logic Apps `If` conditions with review-only `Compose` branch notes (and verified
on readback), shrinking the omitted-controls list by those compiled decisions.
Read connectors, deterministic rules, multi-way or cyclic branches, designated
human approvals (never substituted by a first-responder request for
information), and consequential actions remain unconfigured and listed under
omitted controls. No workflow is run or published by this authoring path. Creation
and document generation are serialized against the same browser.

With the Copilot Studio MCP transport, **Settings → Connections** signs in with your Microsoft account and lists the environments you
can reach. It suggests where to start: a Developer environment if you have one, otherwise
a Sandbox, then a trial, and never a Production or the organization's default
environment. A sentence under the list says why the environment you have selected is or
is not suggested. The Composer only authors in the environment types that its
administrator allows (Sandbox, Developer and trial unless
`COPILOT_STUDIO_ENVIRONMENT_TYPES` says otherwise), and the suggestion follows what the
API reports, so it never suggests one that would be refused. A **Readiness** list under
it shows, with a word as well as an icon, whether you are signed in, have selected an
environment of an allowed type, have Copilot Studio tools online in it, have verified the
service contract and have Copilot Credit capacity, and says what to do next for the first
one that does not pass. The capacity is read when you select an environment, as the last
step of that action, and again by **Check capacity**; nothing reads it in the background.
Composer checks that the sign-in and environment still match before and after
reading capacity or model availability. If the connection changes during
validation, confirm the account and environment and validate again.
A capacity read that takes more than ten seconds is given up and says so. Capacity that has not been
read does not block, because the service decides, and neither does prepaid capacity that is
used up when pay-as-you-go is on, which is the rule that creating a draft applies. Capacity
that is used up with pay-as-you-go off does block. The last line of the list, **Workflows
can be read**, is a harmless read that shows that the environment answers: **Check environment
workflows (read-only)** lists the workflows that are in it, and the line says how many it
found, with 'at least' when the list was cut short or had entries that could not be read.
That shows that the environment answers, and not that you can create workflows there.
A read belongs to the account and the environment that the page showed when you made it: the
service reads only that environment and refuses when another window has selected another,
and a connection that the page has seen change, or end and begin again, does not get the
earlier read back.
Workflows that have not been read do not block; a list that could not be read does block, and
the line says what to do. Reading the list changes nothing in the
environment.

**Compare with Studio** is available in **Preview a Studio process**. Select the
verified workflows, enter the saved process agent ID from the connected sandbox
and choose **Compare with Studio**. Leave the ID empty to check coverage alone.

Composer reads the current definition and compares the names, goal, schema,
ordered steps and asset references. Positions start at 1. An inserted step can
cause several later positions to differ. A match says nothing about deployment,
availability or run history. Editing the inputs clears the result. This check
doesn't save a link, edit Studio or run a workflow.

When the saved process references standalone agents, expand **Standalone
agent references in Studio**. Each number identifies one reference in
this comparison. A saved step appears beside a preview step only when the
step ID is unique and its label matches. For example, “Studio step 1 ·
Preview step 2” means the matching step moved. If a label changed or the
step has no unique match, check the saved process in Studio. You can also
see references assigned to no step. Ambiguous references suppress the
mapping. Agent names, IDs and instructions are excluded from this summary.

To include a saved agent, choose the workflows first and open **Reference
standalone agents**. Enter the Studio agent ID beside a step covered by
an inline agent in one of those workflows. Use a different ID for each
step. You can choose up to four agents and ten total references. Changing
the workflow selection clears these entries.

Composer asks for the agent outline and checks its ID, sandbox, schema
name and revision. The review shows a short revision fingerprint. The
full fingerprint is checked again before creation and after readback.
If Studio omits the identity or the agent changes, recheck the design.
This capability has only been tested with simulated responses. The
standalone agent is a reference. The workflow keeps its inline agent.
Designs with standalone references cannot use the workflow-only kit.
To check availability, select **Check linked assets in Studio** before
comparing. This asks Studio to read up to 500 linked assets without running
them. Expand **Linked assets** to see statuses in saved order within each
type. Missing means Studio reported a deleted reference. Unknown means
Composer could not confirm the state. The response format still needs
sandbox validation. Check permissions and actual runs in Studio. Availability
stays outside the comparison and the downloaded kit.

Select **Check performance if the process matches** to see how much
run evidence Studio has and how often work met its time target. Composer
checks the saved definition and revision again after reading. If either
changes, compare again. A mismatch skips inspection. Studio reports the
last seven days for up to eight linked assets and 20 runs per workflow.
These numbers can span multiple versions. Review partial coverage before
drawing conclusions. No run details or performance figures enter the kit.

If Composer shows **Check the earlier creation attempt**, look for the
process in Studio. Enter its ID and compare the same company, design,
name and workflows. Review the ID and choose **Recheck and record match**
only if this is the process to keep. Composer reads Studio again before
recording the match locally. A mismatch leaves the original attempt
unresolved. No retry is sent. The check only records a matching process. It cannot establish who created it.

**Create a sandbox draft** is experimental. One sandbox check covered a seven-step
process with one verified workflow and an inline agent. Standalone agent
references have simulated coverage. Leave the saved process ID empty and check workflow
coverage. Verify that no equivalent process already exists in Studio.
Choose **Review draft creation** to recheck the workflow revisions and
the creation contract. Review the sandbox, company, process, goal, steps,
workflow IDs and revisions. These steps and their labels will be sent to
Studio. Remove confidential information before proceeding. Only approve
the named draft if you have permission. Select **Create sandbox draft**
within three minutes. This requests one unpublished process and references
the selected workflows and any verified standalone agents. It does not
run, share or publish them.

Copy the process ID when available. Composer reads the saved definition
back and checks the linked workflow definitions and revisions again.
Recovery repeats these checks before recording a match. Studio can return
an empty Work IQ source list, empty asset lists on manual steps and a
workflow display name matching the verified link. Composer treats these
as equivalent to the original preview. Additional sources, renamed workflows
and unknown fields still require review.
If a workflow changed or Studio cannot read it, the draft stays pending
for review. These checks describe what Composer observed at that time.
Check publication state separately in Studio. Never repeat an uncertain
request. The local reservation prevents duplicate attempts for that workspace, sandbox and
process. Other workspaces may still create duplicates. Standalone agent
creation and linking existing process agents are outside this preview.

After an exact match, select **Download process kit with Studio setup**.
The ZIP includes a historical comparison date and reference count in
`kit.yaml` and a receiving-team checklist in `references/studio-setup.md`.
Its estimates use default assumptions. For custom Decision Lab estimates
use the usual process kit export, which omits the Studio comparison.
The setup note leaves out the account and Studio identifiers. Review the
rest of the kit for confidential process text and evidence before sharing.

In the receiving sandbox, check for an existing process before asking an
authorized owner to create a draft. Verify the local workflows independently
and link them as references only. Repeat the comparison in that sandbox.
The kit cannot grant permission, deploy assets or prove a current match.

**Inspect an existing Studio process** appears in a connected sandbox.
Paste the saved process agent ID from Studio and choose **Check performance**.
Use the process agent ID rather than a linked workflow ID. Composer checks
the selected account and sandbox and asks for seven days of activity, with
up to 20 recent runs per workflow across the first eight linked assets.
It displays evidence coverage and the percentage within the time target
when available. A missing measure appears as Unavailable. Check any partial
coverage warning before drawing conclusions. The figures describe execution.
Compare them with your business outcome separately.

This read does not create or link assets. Changing the ID or sign-in clears
the result. You need a Studio contract that supports read-only inspection.

When none of your environments suits, open **Create a new Sandbox or Developer environment**
under the list. It runs the Power Platform CLI (`pac`) that you installed and signed in
yourself (`pac auth create`), as that account, and nothing is read from it until you open
the section. It then says which account and tenant the CLI acts as and whether that is the
account that you signed in to Copilot Studio with; when the Composer could not read that
account, it says so and does not say that they match. Fill in a name, a type, a region, a
currency and a language, and select **Review the plan**. The plan says what will be made,
which account and tenant make it, which account and tenant you are signed in to Copilot
Studio with, what could stop it, and that its cost is not known: a Sandbox or Developer
environment needs a license that allows it, at least 1 GB of free database capacity in the
tenant and a tenant policy that allows it, and
the service decides, so a refusal is shown as it is. The plan is blocked when the CLI acts as
another account or in another tenant from the one you signed in to Copilot Studio with (an
environment made as one may not be visible to the other), when the list of your environments
could not be read completely, or when an environment has the name already. Without a blocker,
type the name of the environment to confirm it and select **Create the environment**. The
confirmation is good for ten minutes and works once. Just before the request is sent, the
Composer checks again that the CLI still acts as the account and tenant in the plan and
that no environment has the name, and spends the confirmation; the request is sent once. The
CLI cannot be told which profile to use, so do not select or add a profile of it while the
request is being sent. If the CLI ran out of time or stopped, or if it acts as someone else
after the request was sent, the panel says that the outcome is not known and does not send it
again, and the Composer deletes nothing. A Sandbox takes a few minutes. Select **Check now**
to look for it in the list of the account you are signed in with; nothing looks in the
background, and it will not use a list that was read under another account or tenant than the
one that asked. The panel says when you last asked, not when the list was read, because the
service reads it at most every few seconds and answers from what it read when it is asked
sooner. While a request is still being sent, the
button reads **Refresh the state** instead, which also shows a request that was sent from
another page. When the CLI named the environment's identifier, only an environment with it
is called **Available**. Otherwise an environment is called the new one when it is the only
one with that name and type, and then the panel calls it **Found by name** and says that it
cannot prove that it is the one that was made, so check that it is yours. An answer that
could not be matched to a single environment is shown as **Could not identify the
environment**. When it is there, the list is read again so that you can select it and use
it. While a request is waited for, no other can be made, until it is found, until you select
**Check now** after ninety minutes have passed without it being found (nothing ends a request
on its own, so it stays waited for until you ask, and it then says that the environment did not
appear), or until you select **Stop waiting**, which says that the outcome is not known, sends
nothing and lets another be made. If another action of the panel has the connection for more
than a minute, the Composer says that it is busy and does not run what you asked later. An
administrator can turn creation off with `PBC_PROVISIONING_TYPES=none`.

When an action replaces the control that you had selected (the form by the plan, the plan by
the request), the focus moves to the plan, the request or the message, so that a screen
reader says what happened; it stays where it is when you have moved it elsewhere or closed
the section, and then a status that is outside the section says in words that the plan is
ready, what became of the request or what went wrong (the alert that shows it is not on the
page while the section is closed). The start of a slow action is said too, because a
button that is disabled says nothing. A plan that
you reviewed is dropped, with a message, when **Check again** shows that it can no longer be
confirmed: creating was turned off, the CLI is not ready, or the CLI (its account, its tenant
and its profile) or Copilot Studio is signed in as another account than the one that the plan
names. What you typed in the form
stays. A request says which account and tenant Copilot Studio was signed in with when it
was made. When you are signed in as another account or in another tenant now, an
environment that was found is shown as **Found under another sign-in** and is not offered,
because it is probably not in your list: sign in as the account that made the request, or
look in the Power Platform admin center. When the Composer cannot read the account or the
tenant of your sign-in, or the sign-in that the page shows is not the one that the section read
what the CLI offers under (the same account name in another tenant is another sign-in, which
the account shown above does not reveal, so select **Refresh** above if you signed in again
elsewhere), an environment that was found is shown as **Found earlier** and is not offered
either, because it is not known to be in your list; what the section said about the CLI is
not claimed until the page and the section agree again, and no request is taken until then.
The same
account name in another tenant, as a guest account has, is another sign-in. While a request
is waited for, even one that another page sent, a plan that you reviewed stays but cannot be
confirmed; when the service turns a confirmation away because another request is waited for,
that request is read and shown. If the answer to **Create the environment** does not arrive
(the connection dropped, or the answer could not be read, or the service failed), the request
may have been sent: the panel says that it is not known, drops the plan, shows what the
service recorded, and takes no other request until it has read that. Look in the Power
Platform admin center and in the list before you review another plan. A request that another
page made after the one that is shown, and whose outcome is not known, is shown and not
hidden behind it. While the section runs an action the rest of the panel waits, and the
other way round, so the sign-in and the environment cannot be changed while a request is sent.

Before the first read or draft,
select **Verify service contract**: it records what the service offers using the
session you are signed in with, changes nothing, and lets the Composer refuse a later
call that depends on a tool the service has since changed. **Validate draft (read-only)**
compiles the review draft and asks the service to check it; creating the draft
needs the confirmation box in the same panel.

A draft that the Composer created and read back through the service can then be
published from the same panel. Under **Publish a reviewed draft**, tick the
confirmation, which names the workflow, its revision and the environment, and select
**Publish**. The Composer first checks that the draft still matches what it
created and is still at the confirmed revision, then publishes it and reads the
state back. A published workflow is turned on, so it can be run, but publishing
does not run it. Nothing reaches Dynamics 365 until someone runs it, and each run
spends Copilot Credits. The confirmation is good for that revision only and for
five minutes, and it works once. A link you typed in yourself is never published
here. This panel has no run, disable or delete command. The separate
[guided invoice check](invoice-pilot.md) can activate its own workflow,
run one check and attempt to disable it. Copilot Studio
cannot be told to publish one particular revision, so a change made in Copilot
Studio in the same instant could be published. The Composer reads the workflow back
afterwards, and if it no longer matches what the Composer created it says so and
does not record it as verified. **Check whether the workflow is published** is offered
for every draft that the Composer created and verified, whatever blueprint revision it
was made for. It only reads. It records a workflow that was published but that the
Composer could not record, for example because the comparison afterwards could not be
made. If Copilot Studio does not confirm a publish, the panel
offers **Check the workflow's state**, which only reads. The unconfirmed attempt is kept
on the server, so the check is still offered after a reload or an environment change, and
another publish of that workflow waits until it has been checked. The check records the
workflow as published, or frees it for another attempt. The Composer never retries a
publish on its own.

Reviewing a draft in Copilot Studio can move it to a new revision even when nothing in
it changed, and a publish is confirmed for the revision that the Composer has on
record. If a publish says that the draft changed, select **Verify … again** next to
**Publish**. It reads the draft through the service and, only when it still matches
what the Composer created, records the revision it is at now. It publishes nothing and
approves nothing, and it clears the confirmation you had ticked, whatever the answer is,
so you confirm after you have seen the result. A ticked confirmation names the workflow,
its revision, the environment and the revisions of the process and the blueprint, and it
also clears when any of them changes, including when the process is saved or refreshed
from another tab. You then confirm the revision that is on record, and publish. It refuses, and records
nothing, when the draft no longer matches, cannot be read, is no longer a draft that the
Composer created and verified, or when an earlier publish of it is still unconfirmed
(check that first). The process history records a change of revision.

Before creation, preflight shows pinned versions, included roles and model choices,
omitted controls and unknown costs. Explicit confirmation permits an attempt;
authentication and authorization remain unknown until a bounded authoring-time
access check. That check must pass before New workflow, but an enabled control is
not proof of a server-side create grant. No configured flag is presented as
verified access. Retained history survives reload. Ambiguous attempts require
reconciliation; stopping monitoring is not cancellation and never triggers a
blind retry.

A failed attempt that kept no workflow URL blocks another creation for that process,
because the Composer cannot tell whether Copilot Studio kept a partial draft. Look for
one in the original environment. From Retained generation history, open
**Review interrupted creation**. If the name and environment were saved,
**Find matching workflows** checks the selected Studio inventory for that name
without changing anything. It lists matching IDs, including published workflows.
Names may repeat or change, and inventory may be incomplete. Verify the workflow
and its ownership in Studio before deciding what to do.

If a draft remains, choose **Compare with saved attempt**. Check the
environment, workflow and blueprint revision. For a matching draft, enter
the workflow ID or Studio URL and choose **Verify and restore link** within
five minutes of comparison. Composer rechecks Studio and restores the local
link without changing the remote workflow. If anything differs, stop and
review the draft with its owner.

Only when nothing from the
attempt remains, write what you checked in one line and confirm
the statement. The record is permanent and keeps its time and your note. The attempt
stays failed in the history, and creating another draft still needs a fresh preflight
and your confirmation. The Composer cannot check the record, and the API has no
sign-in, so it does not say who made it. Each failed attempt is recorded on its own.
A failed attempt that kept a URL has its own path: inspect or verify that draft.

The API exposes `/api/process-catalog` for versioned process records and
`/api/studio-drafts` for asynchronous authoring jobs. Poll
`/api/studio-drafts/:id` for progress. A failed job that kept no URL accepts one
`POST /api/studio-drafts/:id/reconcile` with `{ "outcome": "no-draft-found", "note": "..." }`.
Failed jobs retain any created workflow
URL. **Verify retained draft** rechecks that same draft against its original
saved plan, without issuing another New workflow operation. A concurrent
process or blueprint change prevents an automatic link to the wrong version.
Legacy plans without a recorded model choice remain readable and unverified;
they cannot be re-verified by assuming today's recommendation. A plan that
recorded a model choice reopens with that choice after the model catalog changes
or the model retires, so retained history stays readable; authoring a new draft
still requires a current model. Existing native
workflows are not rebound when a blueprint model choice changes.

### Review Agents For A Blueprint From A Document

A Copilot Studio draft is built from one to four agent steps of the blueprint, one
inline agent for each. The built-in local parser makes rule, approval and end steps and
no agent step, so a blueprint made from a document cannot become a draft until it has
one. Select a read or rule step that has a single unlabeled continuation, and in the
step inspector choose what the agent prepares (a summary of the evidence, or an
explanation of the exception paths) and select **Add a review agent after this step**.
The new step follows the chosen one and is selected. It is an unsaved edit like any
other: the blueprint becomes a draft again, and **Save** writes the next version.

The agent reads the evidence and prepares a brief for a reviewer. It uses no tools and
takes no action, and no other step or approval changes. You can rename it and choose its
model, and a blueprint can hold four. When a blueprint has none, or more than four, the
Copilot Studio panel says so and does not offer **Validate draft**, and the API answers
`STUDIO_DRAFT_AGENT_STEPS` instead of the general draft error.

### Agent Model Choices

Blueprint agent steps have editable model and complexity choices, with explained
automatic recommendations. Choices survive save, history and export; new review
drafts pin the proposed model and require exact saved-label readback. These are
heuristic starting choices, not measured best-model or cost claims.

The model list comes from the Microsoft Learn page
[Model availability and controls](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/authoring-agent-model-availability),
checked on 2026-11-04. Entries first seen in the Copilot Studio picker on
2026-09-13 keep the family and description observed there. Learn publishes no
use category for the newer models, so they are labeled unclassified and carry a
warning to evaluate them on representative cases. The list is not tenant
discovery: availability, region and policy must still be checked in the target
environment.

The selector shows each model's lifecycle. A model that retires soon carries its
retirement date, and choosing it warns with that date, the replacement Learn
names and any exception Learn documents. A model counts as retired from its
retirement date onward. A retired model cannot be newly chosen, and a step that
still has one saved is blocked at preflight and draft creation with a warning
that names the replacement. The product never substitutes another model,
including the platform default that Copilot Studio can fall back to when a
selected model is unavailable. Choose the replacement explicitly and save a new
blueprint version.

Recommendations never pick an experimental, retiring, retired or unlisted model.
Drafts created under an earlier catalog stay verifiable: **Verify retained
draft** accepts their recorded model even after it retires, because it checks
what was already created.

When connected through the Copilot Studio MCP Server, the Composer reads the
connected environment's live model list (`GET /api/studio/mcp/models`) and maps
catalog IDs to environment series (`app/src/domain/environment-models.ts`).
Preflight blocks models the target environment does not offer (or when Anthropic
models are disabled) and warns on `retiring-soon` models before any draft
creation is attempted. When offline or when the service does not return a
structured list, the static catalog acts as the fallback; the browser workflow
editor picker remains a narrower subset when using the browser transport. No
unavailable model is ever substituted with `Auto`.

### Copilot Credit Capacity, Measured Usage, and Service Drift

When connected through the Copilot Studio MCP Server (`COPILOT_STUDIO_TRANSPORT=mcp`),
the Composer distinguishes **environment capacity** from **measured usage** and
keeps both strictly separate from **modeled economics**:

- **Capacity (`environment_capacity`)** is a point-in-time view of one
  environment's Copilot Credit entitlement (available, entitled, used, and
  pay-as-you-go status). It is not usage history and not a tenant-wide
  allocation. During draft preflight, **known** capacity proceeds, **unknown**
  capacity shows a warning without blocking local/offline work, and confirmed
  **exhausted** prepaid capacity (without pay-as-you-go enabled) blocks draft
  creation.
- **Measured usage (`get_consumption`)** covers a UTC date range of up to 366
  days for a registered workflow and appears beside the modeled projection with
  its **reporting cutoff** date. Service usage reports arrive with a reporting
  delay, aggregate inline agent nodes together (no per-node, per-run, or daily
  breakdown), and include credits spent by **authoring, testing, and
  evaluating** as well as running. A missing figure is displayed as
  **Unavailable** and is never converted to zero.

### Review workflow coverage

- **Start from the inventory.** In **Workflows**, choose **Link an existing
  workflow**, then **Find workflows in Studio**. Pick a workflow and select
  the receiving company and process. Review the owner, revision and intended
  outcome before choosing **Save local link**. This opens the linked process.
- **Review workflow coverage.** Filter the returned entries by **Unlinked**
  to find workflows without a local process link. **Linked** includes links
  outside the current company view. **Shared** shows workflows used by
  multiple processes in view. **Review** flags identity, name, status and
  revision issues. These filters can overlap. Search by process, company,
  outcome or an owner-described Cowork task. Only current blueprint links
  contribute outcomes and task names to search. Find earlier links by
  workflow or company under **Review**. Select a result and choose
  **Open contribution** for the company and process you want to inspect.
  This leaves both systems unchanged. If a link falls outside the results,
  check permissions and refresh before drawing conclusions.
- **Describe a linked workflow.** Open a user-linked workflow on the current
  blueprint and choose **Describe workflow**. Choose a step or the entire
  process. A Finance business event might start the workflow, which then
  invokes a Cowork task. Record both separately, along with the agent and
  skill names if applicable. These notes belong to this process revision.
  Review targets after saving. These are owner statements, never service
  evidence or instructions for Studio.
- **Trace business contribution.** The linked workflow view shows current
  capabilities, key results, accountable owners and objectives for the
  selected company. Use **View company model** to review outdated links.
  Only operator reports for this process and Studio identity appear here.
  Compare their scope with the target before drawing conclusions. Use
  **Review process outcomes** for the broader scorecard. Search the company
  model by a Cowork task, agent or skill name in a current workflow description.
  Choose **Show workflow step on map** to inspect the associated step.
- **Keep an existing workflow after a design change.** Open its earlier
  owner link under **Workflows** and choose **Review link for v…**.
  Confirm the company, intended outcome and workflow ID. Choose a step
  again or explicitly choose **Whole process**. Review the trigger and
  task names before **Confirm local mapping**. The original mapping stays
  in process history. The new local link starts with unknown Studio status.
  Check it in Studio before relying on it. No workflow is run or deployed.
- **Unlink a workflow.** Open a user-linked workflow and choose **Unlink
  from process**. Check the company, process and Studio IDs before selecting
  **Remove local link**. The new process revision omits that link and its
  description. Other company links and the Studio workflow remain unchanged.
  An inventory check that cannot find a workflow never removes it.
- **Check a reported invoice case.** In **Trace individual cases**, select a
  case and expand **Compare with a Studio run**. Paste its run ID and choose
  **Check Studio run**. This option requires a current, published,
  service-verified link and an operator report for the exact company and
  revision. Composer checks up to 50 recent runs. An older run may be missing.
  Compare reported event times with the Studio interval. A person may work
  before or after the run. Overlap alone cannot establish which case was
  handled, the deployed version, business impact or time saved. Closing the
  comparison clears the ID and result.
- **Compare workflow starts.** On a linked workflow, open **Compare workflow
  starts** and choose **Inspect Studio definition**. This reads the definition
  once and compares its trigger with the owner description and process design.
  For a Finance event on the current revision, check **Instance**, **Category**,
  **Event** and **Legal entity**. Same and Different compare literal settings.
  A different legal entity takes priority in the process summary. Extra
  trigger conditions, batch splitting and runtime settings are flagged by
  category only. A match on all four fields cannot confirm delivery. If the
  blueprint changes before or during a check, refresh and inspect again.
  Missing means the inspected field was absent or empty. Review means the
  design or saved value needs interpretation, including expressions and
  multiple companies. Confirm the subscription, filters, payload version and
  permissions separately in Studio. The comparison omits raw Studio values.
  A workflow for a single step can legitimately start differently. When
  a schedule has additional timing rules or conditions, review them in
  Studio even if the interval matches. Only the categories of settings
  appear here. Unsupported intervals require manual comparison. Counts
  include recognized operations in alternative branches, even if they never
  ran. The comparison does not confirm activation, eligibility rules or
  Cowork task identity. No definition is imported or saved.
- **Check an existing link.** Open a linked workflow and choose **Check link
  in Studio**. The read-only check compares its name, lifecycle and any
  comparable revision in the selected environment. A workflow can be hidden
  by access or incomplete results. Composer leaves the local link unchanged.
- **Link a workflow built in Studio.** Open the company's process, select
  **Workflows** and follow **Link an existing workflow or inspect run history**.
  Choose **Register workflow link** and **Find workflows in Studio** to read
  the selected environment. Search by name or ID. Check the company, outcome,
  environment and workflow ID, especially when names repeat. A workflow linked
  elsewhere can support this process too. If the list is incomplete, paste
  the canonical Studio URL. Review the fields, choose **Add link to changes**
  and **Save process**. This records a local, user-linked reference at the
  current blueprint revision. Removing the link also affects only Composer.
  For example, link the Studio workflow that invokes a Cowork task. This does
  not verify the task, the workflow definition or its impact on the outcome.
- **Service verification, drift, unregistered inventory, and read-only workflow
  import** use read-only `manage_workflows` `list`, `search`, and
  `get_definition` grants. Service-verified drafts record their environment,
  workflow ID, service revision, and owned-field fingerprint; **Check service
  drift** compares the live definition against the retained plan; **Check
  environment workflows (read-only)** lists unregistered workflows without ever
  registering them automatically; and **Inspect as blueprint (read-only)**
  (`POST /api/studio/mcp/import`) imports an existing workflow's definition as
  an untrusted `imported-unverified` inspection blueprint with redacted
  secrets, source links, and an explicit list of unrepresented constructs while
  writing nothing to Copilot Studio. Inspection requires the same sign-in,
  environment and workflow ID. If the list supplied a revision, it must
  still match. Refresh the workflow list to clear the previous preview.
  When Studio omits the workflow or environment ID, leave the definition
  unconfirmed and inspect it directly in Studio.
- **Service approvals, evaluation case proposals, and run diagnostics
  (`#41`, `#83`):** Publishing, enabling, running a workflow test (`<= 75s` bounded
  wait on an already-published, enabled workflow), and running an evaluation
  suite each require a separate, single-use, exact-scope approval (AD-0014).
  Before publication, Composer reads the saved step coverage locally
  (POST /api/studio/mcp/draft-coverage). Check what each agent will do and
  which controls are missing. If you need a working approval, data lookup
  or transaction that is missing, stop and resolve it before relying on the
  workflow. The publish API requires confirmScope set to review-only.
  Publication (POST /api/studio/mcp/publish, #83) uses the live service, which
  publishes and turns a workflow on in one call, so it needs no separate enable.
  The app has no general test runner or evaluation suite. The guided invoice
  check is limited to its own manual workflow.
  Rule-based evaluation cases (`POST /api/studio/mcp/eval-cases`) are proposed
  locally for human review (capped at 25 cases and 6 turns per case) without
  saving or running. Read-only run diagnostics
  (`GET /api/studio/mcp/workflows/:workflowId/runs/:runId/diagnostics`) import
  measured status, action counts, and duration as `native-node-test` evidence
  kept separate from modeled projections, and an unknown-run test outcome
  blocks repeat starts until reconciled.

## Generator Selector and Copilot Host Prose Extraction

**Generate blueprint** in the Sources drawer offers a **Generator selector**:

- **Local parser (offline)** extracts explicit numbered and bulleted lines
  deterministically without calling any AI model or sending data off your
  machine. When a line starts a `<pre>`, `<script>`, `<style>` or `<textarea>`
  block, the parser retains the example in the source and skips its contents
  when building steps. Close the block with its matching tag before resuming
  the procedure on a new line. An unclosed block extends to the end of that
  document. Each additional document starts fresh.

  An item that wraps onto the next line stays one step when its line
  fills the width at which the document wraps (taken from its plain text lines, so
  a heading, a table, code, raw HTML, a long address or the length of a file name
  does not change it; a line that
  stops well short of it ends its item) and the next line continues the sentence:
  it fills a line, ends the sentence or starts in lowercase. A short line that
  starts with a capital letter and has no full stop, and a line of capitals, are
  taken for a heading, and a line that opens with a label and a colon such as
  "Note:" or "Invoice:", or with a section number such as "2.3", starts a new
  block, so none of them is joined. A continuation line that starts with `>` or
  holds a pipe is not joined either. A version wildcard such as `API v1.*`
  can continue onto the next line. In a PDF the
  parser knows a paragraph break only where the layout shows one, so a heading or
  a note in the same size, font and spacing as the item above, under a line that
  fills the width, can still be joined to it; check long step labels. A
  numbered step table in a Markdown or Word file is read row by row, and its step
  number may be written 1, 1. or 1). Its action (Action, Task, Description and
  similar), and a Role (Role, Owner) and a System column when it has them, are
  found by headers that name the column outright, so a header such as "Task ID"
  is not taken for the action. A table whose headers it does not recognize is not
  read, and a numbered or bulleted line of it that starts with a pipe is kept as
  a "Review source requirement" step. A table in an HTML comment (which runs from
  wherever it opens to its closing marker, over blank lines too), in a block of
  HTML (up to the next blank line) or in indented code is raw text.
  For a Markdown table indented four or more spaces under a list item,
  put the header directly after the item or leave one blank line. Align
  the header, separator and numbered rows with spaces. Four extra spaces
  beyond the parent item's content column indicate code. In Markdown a
  pipe inside a cell is written
  `\|`, as on GitHub. A row with more cells than the header has columns, an empty
  one included, becomes a "Review source requirement" step instead of being read
  into the wrong columns. In Word, a horizontally merged action, role or system
  must cover the same grid columns as its heading. Explicit lists in a matching
  action cell can produce multiple steps with the same evidence. Nested or
  mismatched actions need review. Ambiguous roles stay unassigned and ambiguous
  systems are omitted. Explicit vertical continuations can carry a number or
  role into the following row. Check the source before relying on assignments.
  Prose suggestions require a separate review. Further limits are tracked in `#9`.
- **Copilot agent host (prose)** (`#29`) uses a running local `code agent host`
  with deny-by-default tool permissions to interpret prose and tabular documents
  into draft blueprints. It displays a plain disclosure that staged document
  content is sent to GitHub Copilot endpoints under your signed-in account and
  uses its entitlement, requires explicit per-workspace consent, supports
  in-flight cancellation, and rejects any proposed step that lacks a verified
  verbatim quote from your staged documents. For separate excerpts Composer
  looks for an exact match first. If only the spacing differs, it saves the
  original passage with its line breaks and tabs. The first matching document
  within each group supplies the source information. A backslash before a
  table separator or fence marker counts as part of the staged text. If the
  complete evidence makes the blueprint too large to save, split the procedure
  or use shorter passages. Declining consent sends nothing
  and leaves the local parser working. A model does not always draw a blueprint
  that passes: in a run of the 16 sample files, 2 first attempts of 16 were
  rejected, for a step with no way forward and for a decision without distinct
  labeled branches, and other runs found a step with no word-for-word quote and a
  turn that ran out of time. Nothing is saved when that happens, the drawer says
  so, and retrying sends the documents to GitHub Copilot again and uses your
  entitlement. Check the [evaluation results](status.md) before relying on the draft. The terminal where the Composer runs says which check failed.
- **Copilot Studio browser** uses the optional browser generator workflow when
  `COPILOT_GENERATOR_URL` is configured.

## Sample Scenario

Quality Hold to Customer Promise Recovery connects a quality incident to
inventory, production, and customer commitments. The planned workflow compares
eligible recovery choices, explains cost and cash trade-offs, and prepares an
explicitly authorized draft ERP action.

This builds on existing Dynamics quality and tracing capabilities. It does not
claim novel inventory tracing, autonomous quality clearance, or realized savings
from a draft transaction.

## Sample Documents for Extraction Evaluation

Six invented, synthetic process documents are bundled in
`app/src/domain/extraction-eval-fixtures.ts` as a repeatable sample set and
quality harness for comparing local list extraction against AI-assisted
generators (`app/src/domain/extraction-eval.test.ts`):

| Sample ID | Title | Business Area | Shape |
| --- | --- | --- | --- |
| `sample-vendor-bank-change` | Vendor Bank Account Change Verification | Source to pay | Numbered SOP (`1.`–`6.`) |
| `sample-cycle-count-variance` | Warehouse Cycle Count Variance Review | Inventory to deliver | Bulleted checklist (`- [ ]`) |
| `sample-emergency-expedite` | Emergency Purchase Requisition Expedite | Source to pay | Mixed `Step N:` with dual approvals |
| `sample-credit-hold-release` | Customer Credit Hold Release Runbook | Order to cash | Numbered runbook with fenced JSON block |
| `sample-fixed-asset-retirement` | Fixed Asset Retirement Specification Table | Acquire to dispose | Markdown specification table |
| `sample-sales-return-disposition` | Sales Return Quality Disposition Narrative | Order to cash | Unstructured narrative prose |

Run `npx --prefix app vitest run --silent=false src/domain/extraction-eval.test.ts`
(or `npm run eval:extraction --prefix app`) to score step recall, role accuracy,
decision/approval detection, system attribution, and exact source-line linking
and print the summary table. All sample documents contain purely invented
content with no customer data or real names.

### Sample Process Documents for Every Area

The `samples/process-documents/` folder holds sixteen more invented documents,
one for each Business Process Catalog area, so everyone can test import and
blueprint generation on the same data. Each describes the same process as the
curated template of the same name and is written the way a team would write it:
a numbered SOP, a checklist, `Step N:` paragraphs, a runbook with a JSON payload,
a step table or plain prose. Every document is also a Markdown source; ten come
as Word files and ten as PDF files, so import is tested on all three formats.

Next to each document are `<name>.expected.json`, which lists the steps, roles,
systems and exact source passages a reader should find, and `<name>.case.json`,
a ready-made `caseDetails` input for testing the deployed workflow. Upload any
document in the **Sources** drawer. The index and the file list are in
[samples/process-documents/README.md](../samples/process-documents/README.md).

The files are generated from `app/server/sample-pack/specs/`, so do not edit
them by hand. After changing a specification, run
`npm run samples:build --prefix app`. Add `-- --check` to confirm that nothing on
disk has drifted; the tests run the same check.

### Try It From A Sample Document To A Copilot Studio Draft

This path needs no AI and no data of yours, and it ends in an unpublished draft in a
Sandbox or Developer environment. It was run through the app against a live Sandbox on
2026-12-20.

1. In **Templates**, select **New blueprint**, name it, and upload
   `samples/process-documents/source-to-pay/invoice-exception-triage.md` in the
   **Sources** drawer. Select **Extract steps**. The offline parser reads the numbered
   procedure and makes a blueprint of rule steps, a human review and two ends. It makes no
   agent step, and a Copilot Studio draft needs one to four.
2. Select a rule step in the process map or in the accessible step list, choose
   **Add a review agent after this step** in the step inspector (see
   [Review Agents For A Blueprint From A Document](#review-agents-for-a-blueprint-from-a-document)),
   and select **Save**.
3. Select **Use template**, fill in the owner role and the outcome, and select
   **Save process**.
4. Select **Open workflows**. Sign in with your Microsoft work account in the browser
   window that opens, choose a Sandbox or Developer environment, and select
   **Use environment**. The **Readiness** list says what is missing, if anything.
5. Select **Validate draft (read-only)**, tick the confirmation, and select
   **Create draft in Copilot Studio**. The draft is unpublished and has no tools. Review it
   in Copilot Studio, and publish it from the Composer only after you confirm the
   revision it is at.

Each sample has a `<name>.case.json` with a ready-made input to test the workflow with once
it is published.

### Measured Quality on the Sample Documents

`npm run samples:eval --prefix app` reads every Markdown, Word and PDF file the way
the **Sources** drawer does and scores the blueprint a generator builds against the
expected steps. **Recall** is the share of expected steps found, **precision** is the
share of extracted steps that match one, and the other columns are scored per step. A
cell is the average over the files. The offline figures were updated on 2026-12-23 UTC. The hosted
figures below are the historical 2026-12-18 run. A quote
counts as the document's own text when it matches the document with its whitespace
collapsed, the rule that the Copilot host's own check applies, so the score does not
prove that a quote is the document's text byte for byte. The offline benchmark uses the same per-file parser as the Sources drawer.
The filename heading in the combined display copy does not count toward line
numbers. Tests save all 36 samples with LF and CRLF line endings, reopen the
workspace and compare the replayed steps and citations with the originals.

**Local parser (offline), 36 files.** The three formats score the same for every list
shape. All five sample step tables passed in Markdown, Word and PDF. For PDF, the
extractor looks for four aligned columns headed # (or Step or No.), Role, Action
and System. The first row must start at 1. A new page can continue the same
grid when numbering and positions agree. Composer repeats the headings in
the extracted page text for review. Check the original for merged cells,
unusual layouts and changes of column meaning. The deterministic parser
does not infer actions from prose or approval logic from a sentence.

| Shape | Files | Recall | Precision | Roles | Decisions and approvals | Systems | Source links |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Numbered SOP | 10 | 100% | 100% | 0% | 0% | 100% | 100% |
| Checklist | 7 | 100% | 100% | 0% | 0% | 100% | 100% |
| Step paragraphs | 4 | 100% | 100% | 0% | 0% | 100% | 100% |
| Runbook with a payload | 4 | 100% | 100% | 0% | 0% | 100% | 100% |
| Step table | 5 | 100% | 100% | 100% | 0% | 100% | 100% |
| Narrative prose | 6 | 0% | 0% | 0% | 0% | 0% | 0% |

Look under **Human process review** for record lists. The local parser keeps
the original text there when it recognizes at least two short document names
such as “the signed order” and “a receipt” under Records, Records to retain,
Required records or Supporting records. It checks for an English article
and a limited set of document names and modifiers. Mixed lists, checkboxes
and numbered entries stay in the draft as candidate steps. Check both the
draft and the attached lists for misclassified actions.


The Markdown, Word and PDF runbook samples include explicit fence markers.
The parser skips the fenced content. Monospace type alone does not mark
a payload as an example.

**Copilot-hosted generator, 16 Markdown files, one run each.** It reads every shape.
Its precision is lower because it adds the trigger, the end and the branch nodes that a
blueprint needs, which an expected-step list does not contain.

| Shape | Files | Recall | Precision | Roles | Decisions and approvals | Systems | Source links |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Numbered SOP | 4 | 94% | 73% | 89% | 100% | 100% | 94% |
| Checklist | 3 | 93% | 74% | 93% | 100% | 100% | 93% |
| Step paragraphs | 2 | 100% | 71% | 88% | 100% | 100% | 94% |
| Runbook with a payload | 2 | 100% | 70% | 94% | 100% | 100% | 100% |
| Step table | 2 | 100% | 67% | 94% | 100% | 100% | 100% |
| Narrative prose | 3 | 96% | 74% | 93% | 100% | 100% | 96% |
| All | 16 | 96% | 72% | 91% | 100% | 100% | 96% |

Nine Word and PDF files, chosen to cover every shape, scored 98% (three Word files) and
91% (six PDF files). The three step-table files, one Word and two PDF, were read with 96%
recall, so the hosted generator reads a table that the offline parser cannot.

What the run found, and what became of it:

* A PDF line that wraps cut a list step short, so the system named later in the sentence
  and the evidence quote were lost (systems 0% to 50%, source links 10% to 33% on PDF).
  The local parser now keeps a wrapped item as one step, and PDF scores like the other
  formats.
* A numbered step table gave the local parser nothing. It now reads the rows of a
  Markdown or Word table, with the Role and System columns when the header has them (#84).
* The first hosted run scored 55% on systems and 81% on roles. The prompt now asks for
  the document's own role and system names. On the same nine files the systems went from
  31% to 100%, the roles from 78% to 93% and the score from 79% to 97%. The 16-file
  table above is a complete run with the new prompt.
* The hosted generator is not fully reliable yet. Six of 41 first attempts failed: one
  timeout and five invalid outputs, all of which succeeded when run again. The Word and PDF
  figures above count those retries. A later run of the 16 Markdown files with the cause
  written down for each failure (`#86`) had 14 successes and 2 failures, both a graph rule
  that the model broke: a step with no way forward, and a decision without distinct labeled
  branches. Stating the graph rules again in the prompt did not help: the same files then
  had 4 failures (two quotes that were not word for word, one step with no way forward and
  one turn that ran out of the 120 seconds at 122). So a failed attempt is shown as
  rejected, nothing is saved, and trying again is the person's choice, because it sends the
  documents to GitHub Copilot again.

The hosted runs sent the invented documents to GitHub Copilot under the signed-in
account, through a separate API with its own data directory so that the consent was
recorded there and not in the real workspace. The agent host chooses the model and does
not report it, so it is not recorded here. A single run per file varies from run to run:
the same file found 8 of 8 steps in a first test and 7 of 8 in the full run.


## Choose how to handle a vendor invoice exception

Open **Blueprint library → Community**, search for **Invoice exception triage**
and preview the ten steps. Assign your own reviewer role and import a copy.
Alternatively, download blueprint.json from the
[community library](https://github.com/seangalliher/process-blueprints)
and choose **Import JSON**. Treat every file as untrusted.
The import creates a process and editable draft with independent history.

On **Blueprint**, compare **One case** and **Recurring**. Expand the evidence
step for a Cowork prompt or a draft process skill. Review the explanation,
routing and approval separately. These session-only suggestions do not
change what Studio runs. The workflow wizard summarizes the current choice.
Use the blueprint editor to customize the saved design.

To contribute, open **My library → Share** and inspect the complete file.
Source evidence is removed. Free text can still contain private details.
Only export designs you may redistribute. Submit the file manually for
review on GitHub. No personal workspace is synchronized.

### Attribution and history

Expand **Attribution & history** on an imported blueprint or file preview.
Composer reads public credit from the original import, even after editing
or restarting. The parent fingerprint identifies the exact canonical pack.
Credits are declarations from the file and do not verify identity.

When sharing, enter a public name or alias (blank means anonymous) and a
change note. Your local owner role stays private. Review the complete JSON,
including all inherited credits, before agreeing to distribute your changes
under CC BY 4.0. Prior terms and notice requirements still apply. Internal
or multi-design imports cannot be shared from the library.

The [community library](https://github.com/seangalliher/process-blueprints#licensing)
uses CC BY 4.0 for content and MIT for implementation files. Composer itself
and its other bundled starters remain Apache 2.0.

## Compare an invoice design and learn from cases

Open the vendor invoice triage blueprint and choose **Compare**. The lab
recognizes the invoice template by its structure. It does not infer the
meaning of arbitrary imported procedures. Walk through a case with the
slider, or play it. A hold is a possible correct outcome.

Choose **Assisted** or **Prevention** and open **Redesign steps and
control review**. Use **Trace a step** to follow the clerk's evidence
gathering into parallel checks. **Trace back** on the investigation
shows where the manual review packet went. Compare the roles, evidence
and catalog revision when available. These links describe the invoice
examples. The manual example is illustrative.

For a price comparison, choose **Matched** and expand the tolerance
example. A $101.50 invoice against a $100 order exceeds 1% but remains
within 2%. Switch to **Short receipt** to see why either price policy
still requires a hold. This illustration cannot change the replay or
ERP policy. Confirm actual authority and separation of duties separately.

Choose **Monthly economics** to compare the same volume across three
designs. Enter mutually exclusive monthly counts, first-pass accuracy, rates,
license allocation and the fraction of released hours that can actually
reduce cash outlay. All starting values are examples. The replay's one-case
settings are separate. Pin a dated estimate before changing your assumptions.
Pins stay in local web storage for that company and revision on this device.
Clearing browser storage removes them. They are outside the workspace backup.

### Optimize and Reuse

1. Use the shared invoice process in a company. Open its blueprint and go to
   **Compare → Monthly economics → Compare with case evidence**.
2. Try synthetic cases to see the JSON format. An observed sample must match
   a linked published workflow, service revision, company, process and design.
   Use de-identified case IDs, UTC timestamps, one event per step visit and
   null for unavailable readings. Include retry credits in the visit total.
   The lab does not query Dynamics or verify the source independently.
3. If shortages or missing receipts justify earlier checks, attach the
   evidence. Only attach information cleared for local retention. Sharing
   the receipt-check pattern with other companies is optional. Review
   Prevention and confirm the owner role. Saving creates a local draft
   and stores the attached sample and rates in the workspace. No deployment
   occurs. The owner confirmation is a local attestation.
4. Reopen **Compare → Optimize & Reuse** to inspect case paths. After a
   separately reviewed deployment, use a later sample of the same evidence
   class with distinct case IDs. The synthetic example works offline.
   Compare coverage, case mix, repeated work and correctness before drawing
   conclusions. Expand **Compare by scenario** when the mix changes. If
   both samples cover the same scenarios, **After with original mix**
   weights each later scenario average by its share of the earlier sample.
   For example, if matched cases take one minute and shortages ten, moving
   from one matched case in three to two in three cuts the average from
   seven minutes to four. With the original mix it stays at seven. Neither
   scenario got faster. Check credits and the share marked incorrect too.
   The estimate requires the same Studio environment for observed records.
   Missing measurements remain unknown. Each event is a visit,
   even with zero or missing minutes and credits. Consecutive visits count
   as repeats without changing the route. Expand the case details to see
   the first expected and recorded steps that differ. An early end can
   mean incomplete evidence. Earlier saved comparisons show the original
   path without the new explanation.
5. In another company's invoice blueprint, open the same history and choose
   **Review for reuse**. This builds the check from the receiving design.
   Only the reference and evidence class travel with the pattern. Confirm
   the receiving owner's review before saving. Company filters organize a
   local workspace. They do not provide access control between users.

### Check an observed invoice decision

Open **Compare → Optimize & Reuse**. Under a saved observed sample, expand
**Check case outcomes against independent review**. Synthetic samples have no
verification control. Use **Download review scope** only if you can share the
company and deployment identifiers, case references, ordered steps and UTC
timestamps with your independent controls team. The file omits operator
verdicts, minutes and credits. Nothing is sent to a reviewer automatically.

The reviewer must check the scope against independent records and return a
signed report using the [reviewer format](invoice-outcome-review.md).
Select the report under the matching before or after sample. Composer checks
the signature using the current machine policy. Each case shows agreement,
disagreement, a missing reviewer decision or a missing operator result.
Agreement that a decision was incorrect is still a quality failure.

The comparison is temporary. Checking a file leaves saved observations and
reusable patterns unchanged. A mismatch does not change the reported score.
Investigate it with your controls team. This feature cannot establish that
the reviewer was independent if the operator controls the computer policy,
the signing key or the review system.

## Start from the business process catalog

Open **Process catalog**. Choose **Vendor invoice exceptions** or
**Quality hold recovery** to inspect a mapped process. Both use the November
2026 Microsoft workbook, downloaded on request and checked against a pinned
digest. The workbook is excluded from the installer. Only redistribute
materials you have permission to share.

- **Use starter** copies a Composer design into a new local draft. Review
  the input records, proposed skills, apps and approval owners. A production
  quality incident can affect orders and require a recovery decision. The
  starter models that response rather than implementing every reporting task.
- **Design from this scenario** uses a scenario you select. Adjust the
  proposed steps and owner before generating the design. The process retains
  the release, hierarchy, sequence ID and source reference.
- **Coverage** matches shared designs by sequence and release. Reviewed
  refers to design review only. A linked workflow count does not certify a
  deployment, successful test, connector or permission.
- **Bring your own process** works without Microsoft catalog access. Start
  with your own steps or paste procedure text. Composer keeps a local draft
  with human review. This route requires no Dynamics environment and does
  not imply support for connecting to another ERP.

## Hand an invoice investigation to Cowork

Open the invoice blueprint, choose **Process details → Agents** and expand
**Investigate an invoice with Cowork**. This is a local mapping and export.
No tenant connection is required to design or rehearse it.

1. Select the evidence step, then map the three input fields and the
   destination for the response. Use token names, never actual invoice data.
2. Check the tenant separately. The [ERP apps plugin](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/fin-ops/copilot/use-copilot-cowork-erp)
   requires a Finance and Operations connection and appropriate user access.
   For cross-app work, check whether the administrator has enabled
   [Business apps in Work IQ](https://learn.microsoft.com/en-us/copilot/cowork/cowork-work-iq).
   That preview is an alternative. ERP apps does not provide Sales access.
3. Review the prompt and test missing evidence. The example is synthetic.
   Replace the credit assumptions with customer rates. Attempts affect
   only the illustration. No task is retried automatically.
4. Confirm review. Save a local version or download a text handoff. Local
   versions use this device's web storage and stay separate from the
   workspace backup. Restoring a version requires another review.
5. In the [Studio Copilot node](https://learn.microsoft.com/en-us/microsoft-copilot-studio/workflows-experience/microsoft-365-copilot-node-workflow)
   configure a new Cowork task. Paste only the task instructions, replace
   placeholders with dynamic tokens and route Response to the human reviewer.
   Check the identity and scope before running. A saved mapping cannot prove
   a plugin is installed or a task has run.

The starting prompt adapts Sean Galliher's
[Vendor Invoice Three-Way Match Status Report, version 1.0.0](https://github.com/seangalliher/Coworkcookbook/tree/0ded78cfcc8f0f40010591ca5448ee7ef6437dd9/recipes/source-to-pay/vendor-invoice-three-way-match-status)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It narrows
the investigation to a single invoice and omits workbook creation, OneDrive
storage and email drafting.

## Compare a saved SOP with actual practice

Open a blueprint created from a procedure and select a step. Choose **Compare SOP**. To check a policy update, choose **Revised procedure**. To work from the original alone, choose **Review saved SOP against cases**.

Review **Design steps without a matching SOP instruction**. This includes tasks inserted in the editor and steps that could not be paired reliably. Check the preceding and following steps before deciding whether to keep a local exception or update the SOP. The private review file includes the task name, role, adjacent steps and your decision. Agent instructions are omitted from this list.

On an adopted company copy, choose **Company procedure** first. The parent document stays private. Use the same baseline file when reopening your case log. The log includes a fingerprint of this procedure. Check suggested links by wording, especially after a role change.

1. Expand **Compare with actual practice**. Try the two synthetic cases first. The second case repeats the first instruction, omits the second if present and has one unmapped event.
2. For a company-specific process, download the example JSON. Keep its company, process and blueprint identifiers and versions intact. Set source to "reported". Replace origin with a short non-sensitive label and population with the total eligible case count. Replace all example cases. A shared template accepts synthetic cases only.
3. Map events using **Step IDs for this log**. Use a unique anonymous key for each case. Use null for an unknown activity. Include 1–200 cases with 1–400 visits per case, in strictly increasing UTC time order with milliseconds. The file must fit in 2 MB. Leave out names and business references.
4. Choose **Case log (JSON)**. The counts show cases with at least one visit, no visit, multiple visits or a first visit after a later instruction. A case may appear in multiple counts. Sequence is measured against document order. Branches, incomplete logging and sample selection can explain differences. Review the full text and confirm the control with its owner.
5. Choose a recommendation and record the reason. This locks case selection for that review. **Download review** saves excerpts, reasons and aggregate case evidence locally. Treat the file as private. Close and reopen to start again. Changes to the process require a separate design edit.

These counts describe a supplied file. They cannot verify a deployment, prove a control failed or authorize an exception.

## Keyboard shortcuts through the process map

On the portfolio map with the business areas visible, press Tab at the start of the page for **Skip to processes**. If NVDA starts on the Home button after a reload, press Shift+Tab to reach the shortcut. Press Enter to move to the list. Tab to a process and press Enter to select it. The next Tab reveals **Skip to workflow actions**. Press Enter and Tab through the linked workflow and agent counts to **Create workflow**. Continue tabbing past either shortcut to keep browsing normally.

Opening **Blueprint library** from the keyboard places focus on the heading. The next Tab reaches **Start with a procedure**.

## Compare a responsibility or workflow across an acquisition

Open **Company model → Group coverage**, choose a date and expand **Filter by capability or component**. Pick a company and component. If both companies use the same Studio workflow, select the company whose evidence you need.

- **As-is** shows the process owner confirmed for a particular team or reported cases linked to the current workflow revision. For a role, agent, app or skill, a visit to its step only shows activity at that step. The performer remains unknown.
- **To-be** shows changes to the owner, step responsibility or agent task in each saved plan. A changed baseline needs review before comparing its assignments.
- **Compare** places those views together. The phase totals and related evidence describe whole processes. A process can be operating even when there is no evidence about the selected component.

The selected date limits activity and ownership. All saved plans remain available for comparison, including future acquisitions. No change is applied to Studio or Dynamics 365.

## Compare executable invoice price rules

Open the shared AP-SOP-014 process created in the guide. In the blueprint,
choose **Compare price rules**. Try a $101.50 unit price against a $100 order.
With matching quantities and no prior posting, the 2% design continues with
AP. The 1% design sends the price difference to the buyer for investigation.
Set units received to zero to see why both designs check receipts first.
Both use a separate $100 line limit. AP retains responsibility for review.

Open **Estimate buyer workload across invoices** and choose **Try seven
invoices**. Two lines need a buyer under the standard rule and four under the
stricter rule. At 15 minutes per review and $60 per hour, that adds 30 minutes
and $30 of buyer labor. Inspect each route to see which invoices changed.
You can also build a sample by editing the line above and choosing **Add
current line** for each independent invoice, up to 50. Blank assumptions
leave time or cost unknown. Estimates cover only the buyer step. They
cannot establish savings, risk reduction or actual performance.

Choose **Save and open** to create the other local blueprint once. Choose
**Open** to revisit it. The two processes retain separate workflow links.
Example values stay in the preview. Use **Create workflow** to review the
selected rule before any Studio deployment. This comparison only supports
the two reviewed supplied-data designs. It leaves Finance settings, company
copies and the separate sandbox check unchanged.

### Apply a reviewed invoice policy to a company

Choose the shared 1% or 2% process and **Use in a company**. Set a local
owner, reviewer and outcome. Each company gets its own steps and workflow
links. To compare two thresholds in one company, adopt both shared processes.

In **Workflows → Plan deployment**, select the company draft and validate it
in Studio. Check **Price rule** on step 4. Confirm the percentage and the
$100 line limit before creating anything. The draft uses supplied case
details. It leaves ERP settings and invoices alone. Independent approval
still requires a person.

The price mapping follows the adopted source revision. Editing the steps
breaks that mapping. Restore the reviewed design before trying again.
A previous advisory workflow stays unchanged. Check its own history before
assuming it uses a price rule.
