---
title: Versioned Outcome Plans and Evidence Preview
description: Immutable local measurement-plan drafts, exact-revision review handoffs and bounded unverified evidence analysis.
ms.date: 2026-09-13
---

## Scope

The scorecard is an analysis-only first slice of the outcome evidence in
[AD-0007](../architecture/decisions/AD-0007-evaluation-and-outcomes.md).
It does not approve a baseline, verify an imported declaration, write to the
protected evidence ledger, or run a Copilot Studio workflow. Organizational
identity, authorized case collection and a reviewed pilot remain separate
requirements. The architecture decisions are accepted, which approves none of these.

Explicit plan saves append immutable drafts to the local SQLite database.
Unsaved edits, imported evidence files and previews live only in React session
state. Recent-work history never stores the plan, rates, source content or
evidence. No plan or preview is written to browser storage.

## Sample and Charts

Home's **Sample scorecard** opens a read-only purchase-preparation example.
The same sample is available inside a process scorecard. Switching between the
sample and the process preserves existing draft fields, evidence previews and
pending saves. No sample values are adopted as process baselines or outcomes.

The example contains ten invented cases: eight succeeded, one failed and one
was denied. Means include all ten cases, including time and cost from failures
and denials. These are illustrative numbers, not pilot measurements:

| Metric | Sample Baseline | Target | Sample Mean |
| --- | --- | --- | --- |
| Cycle time | 24 minutes | 10 minutes | 10.3 minutes |
| Active human effort | 18 minutes | 6 minutes | 4.8 minutes |
| Total case cost | 12 USD | 4 USD | 3.53 USD |
| First-pass completion | 70% | 90% | 80% |

First-pass completion uses 100 percent for a completed case and zero for a failed
or denied case. A denial is not itself a control failure. The illustrative cost
across all ten cases is 35.30 USD; it is not an ERP order amount, a platform price
quote or measured automation cost. Realized ROI remains unmeasured.

**Download sample JSON** exports `kind: synthetic-outcome-scorecard`, with the
invented cases, assumptions and comparisons. It has no process context and is not
a measurement-plan or evidence-import file. It cannot grant baseline review,
business approval or execution authority.

Valid process plans and accepted unverified previews have graphical comparisons:

* Select a metric to compare baseline, target and per-case mean on a zero-based
  axis in that metric's units. Different units are never combined on one scale.
* Missing values remain unknown and have no bar; zero remains a real value.
  Means of count observations may be fractional. Target status requires complete
  metric coverage and remains a sample comparison, not an achievement claim.
* Case-outcome distributions retain failures, denials and unknown cases. A plan
  without imported observations shows no case distribution or invented results.
* Numeric legends and an expandable table provide the values without relying on
  colors or pointer tooltips. Charts resize for desktop and mobile and respect
  the existing light/dark theme.

The case-time line chart exists only in the synthetic sample. Aggregate imports
do not provide a time series, so no trend is fabricated for them. Charts are
loaded on demand; they do not call a model, run a workflow, write evidence or
modify a saved plan. Context and preview invalidation follow the existing rules.

## Measurement Plan

Open a scorecard from Home or process details. The editor retrieves the saved
context and checks both process and blueprint revisions and content hashes.
Unsaved snapshots, stale revisions and unavailable context cannot be substituted
with another revision. On context failure, previous preview numbers are hidden.

The plan contains these declarations:

| Field | Meaning |
| --- | --- |
| `context` | Exact workspace, process revision/hash and blueprint revision/hash |
| `ownerId` | Proposed accountable owner identifier, not an authenticated identity |
| `populationId` | Declared population shared by the plan and imported cases |
| `baselineWindow` | Historical baseline period, recorded for review |
| `window` | Observation period; UTC start inclusive, end exclusive |
| `metrics` | One to eight unique IDs with labels, purpose, unit and direction |
| `baseline` | Proposed per-case value or `null` for unknown |
| `baselineSourceId` | Required declaration when a baseline value is present |
| `baselineSampleSize` | Declared source sample count or `null` |
| `target` | Proposed per-case target or `null` for unknown |

Baseline and observation periods must not overlap. Count values are integers;
fractions and percentages stay within their respective bounds. Money metrics
use one explicit currency. At most one metric can represent total case cost.
Choose the correct unit explicitly; a process name does not determine it.

Every export remains `status: draft` and `baselineReview: required`. The preview
uses the entered baseline number but does not validate the declared baseline
source, period, sample or representativeness. Deltas are not causal improvement
or realized savings claims.

## Saved Plan Revisions

**Save plan revision** requires a valid plan and change reason. Each exact
process/blueprint context has an independent plan version sequence. A record
contains the parent version, timestamp, change reason, plan hash and record hash.
Its author is `null`, its authority is `local-draft`, and its baseline still needs
review. Hash validation detects inconsistent content; it does not authenticate
the proposed owner or defend against an administrator rewriting the database.

SQLite transactions and immutable-table triggers prevent partial saves and
updates/deletes through the application. Saving a plan does not increment or
modify the process or blueprint. Both source snapshots and their hashes must
match retained revisions; only current source contexts can receive a new plan.
Retained historical contexts remain readable, with editing and new preview or
handoff operations disabled when the source is superseded.

The editor loads ten revisions per history request and explicitly loads older
pages. The server permits at most fifty records per request and 100,000 revisions
per context. Reads verify hashes, version continuity and page coverage; a missing
or unreadable history is not an empty history. **Use revision as draft** stages
an explicit replacement and a later save appends a new revision; no old record is
changed. Refreshing history returns the inspector to the current edit draft.

Each save carries `expectedVersion` and a unique `requestId`. A conflicting head
retains local edits until the user inspects history and explicitly chooses an
edit base. A byte-equivalent replay returns the original record without another
append, even if the source has since advanced. New writes to stale sources still
fail. Server errors, timeouts and unreadable responses retain the same request
identity; they do not trigger blind replacement saves.

For integrity or replay conflicts, retain the original request and investigate
the server record or trusted backup. **Export pending save request** includes the
plan, expected version, change reason and original request ID, but no uploaded
case file or preview. **Export plan** remains available for a valid retained plan.
Neither export abandons a pending request, repairs corrupt records or proves a
save succeeded. A full page reload loses the in-memory retry identity; reconcile
the exported request against retained history before submitting any new save.

Home loads saved plans for the first twenty processes, validates exact source
hashes and distinguishes absent, unavailable, unchecked and loading states.
Unsaved plan edits remain visible within their session. A file or preview alone
does not manufacture a plan conflict; refreshing an otherwise unchanged plan can
adopt the new saved revision, clear any now-incompatible preview and retain the
temporary file for explicit reinspection. Proposed values never become actuals.

### Local API

* `GET /api/processes/:id/outcome-plans` requires `processVersion` and
  `blueprintVersion`; `limit` and `offset` bound exact-source history reads.
* `POST /api/processes/:id/outcome-plans` accepts only the plan, expected version,
  request ID and change reason. Existing local Host/Origin/JSON guards apply.
* `POST /api/processes/:id/outcome-plans/review-handoff` accepts exact context,
  saved plan version and proposed reviewer ID. It returns an export, not a
  persisted review decision or a request sent to the reviewer.

These routes intentionally share the loopback-only, unauthenticated draft-editing
boundary with the process catalog. They are not a multi-user deployment or an
organizational authorization system. Governed evidence and approval routes keep
their existing denied-by-default identity checks.

## Evidence Import

Use **Download blank import template** to obtain the exact context and population
envelope. Its empty case/event arrays are placeholders, not evidence. Populate
them with permitted sanitized data following the existing
[case and event schemas](../../app/server/evidence.ts); the envelope and plan
schemas are in [outcomes.ts](../../app/src/domain/outcomes.ts).

| Envelope Field | Required Value |
| --- | --- |
| `schemaVersion` | `1` |
| `kind` | `scorecard-evidence-import` |
| `context` | The exported plan's complete context, unchanged |
| `populationId` | The plan's population identifier |
| `fixture.schemaVersion` | `1` |
| `fixture.kind` | `evidence-fixture` |
| `fixture.cases` | Up to 20 case records with unique case and correlation IDs |
| `fixture.events` | Up to 200 events using the six evidence kinds |

The UTF-8 file limit is 200,000 bytes, including whitespace. JSON parsing also
enforces structural depth, value-count and string bounds. Acknowledging permitted
use enables local preview, not authenticated permission or source approval.

Cases must match the plan's exact context, proposed owner, observation window,
metric IDs, units and directions. Baselines in case records retain their own
provenance; they do not override the proposed plan baseline. Supplied native
references must match a registered workflow at the selected blueprint version.
Registration validates association, not existence or execution of a claimed
native run or artifact revision.

Succeeded observations need a correlated attempt, receipt and non-null
measurement. Out-of-order input is accepted when causal timestamps and references
are valid. Identical IDs with identical content deduplicate; conflicting IDs
reject the batch. Free-form event diagnostics are redacted; only bounded numeric
diagnostics remain in the temporary ledger. No fixture content is written to the
working evidence tables.

## Comparison Rules

* Only `observed` events with declared `captured` or `observed` provenance, in cases
  of those same classes, contribute to imported means. The declarations remain
  unverified.
* Each case contributes its latest eligible observation. Ties at that instant are
  ambiguous and contribute no values.
* Cases sharing a receipt or the same environment/workflow/run identity are
  ambiguous and excluded from success and cost aggregates. Collision counters
  count groups; the ambiguous-case counter counts affected cases.
* Goals, projections, attempts, node tests and other ineligible events are
  excluded from imported measurements. A `verified` event rejects preview because
  this path has no trusted independent verifier. Use the governed evidence
  workflow for verification; do not downgrade evidence to bypass that requirement.
* Imported means use known per-case values and display their coverage. A proposed
  target is compared only when every imported case has a value; the field
  `targetMetInImportedSample` is not a verified target-achievement verdict or a
  statistical significance test.
* Total imported case cost requires complete cost coverage. Cost per successful
  imported case divides all case costs, including failed/denied cases, by the
  successful count. Unknown outcomes, missing costs or no successes leave it
  unknown.
* Money uses the existing fixed-scale accounting helpers. No currency conversion,
  portfolio aggregation, cash-realization model or realized ROI is inferred.

Changing the plan or replacing/removing the file invalidates the preview. The
client checks response context, plan and input hashes, metric identity, units,
currency and coverage arithmetic before rendering. Result exports are explicitly
unverified and omit raw evidence content.

## Human Review Gate

**Export review handoff** produces an `outcome-review-handoff` for a selected
saved plan, including its exact content and record hashes. The proposed reviewer
ID is a declaration, not a verified identity or notification. The handoff status
is `awaiting-human-review`, `actorAuthenticated` is false, `businessApproval` is
`NOT_GRANTED`, and all six checks are pending. Current unsaved changes must be
saved first; an explicitly inspected historical plan can be exported only while
its source context is current.

A process owner still needs to review the exact plan revision, baseline sources,
sample size, population, units, exclusions and required success criteria. An
authorized pilot must collect repeated cases, including exceptions, failures,
denials and missing-data cases, with independent outcome verification.

Only after attribution, quality and accounting review can measured improvement
be considered for publication. Capacity released, economic value and cash savings
remain separate. Software delivery does not supply this review or accept an
architecture decision.

### Dynamics 365 Documentation-to-Automation Pilot

The pilot scope is a repeatable path from the Dynamics 365 Business Process
Catalog and related Microsoft Learn documentation, through the workbench, to
working Copilot Studio workflows with agents in Dynamics 365 Finance and Supply
Chain Management. This records the intended scope, not an application sign-in
or permission to execute ERP transactions.
[AD-0007](../architecture/decisions/AD-0007-evaluation-and-outcomes.md) defines
the baseline, review and outcome-evidence requirements.

The product goal is to handle any documented process in those applications.
A finite pilot can establish repeatability across selected process families and
an honest capability boundary, not universal automation from documentation alone.
Required human decisions, physical work, configuration, unsupported operations and
missing source details must remain explicit. A blueprint, saved draft or agent
response is not evidence that the documented business process ran.

The pilot must demonstrate these stages for each selected process:

1. Select a catalog process and its official Microsoft Learn procedures. Retain
  the exact catalog identifier, source URLs, retrieved versions or content hashes,
  prerequisites, role requirements and exceptions. Do not invent missing IDs or
  treat catalog hierarchy metadata as a complete procedure.
2. Ingest the sources and produce a canonical blueprint with evidence-linked
  steps, rules, human decisions, tool requirements and explicit unknowns.
3. Map every required automated step to a tenant-verified operation, validate
  contracts and controls, and author the workflow in the new GitHub Copilot
  harness in Copilot Studio. Unsupported steps block an executable claim; they
  are not silently replaced by review text or a different execution runtime.
4. Run approved normal, exception, denied and retry cases in an explicitly
  designated nonproduction environment. Retain correlated Copilot Studio run
  evidence and independently read back the expected Finance or Supply Chain
  Management state changes. A successful HTTP call or generated answer alone
  does not prove the business postcondition.
5. Compare the same case boundaries against measured manual runs for quality,
  elapsed time, human effort and attributable cost. Report sample size, failures,
  missing values and remaining configuration work. No baseline is guessed.
6. Repeat with a documented process not used to build the first workflow, and
  report which bindings were reused, newly configured or unsupported. This
  tests generalization without claiming the entire catalog has been proven.

#### Representative Processes

The initial recommended portfolio covers distinct documented operations rather
than three variants of the same example. These are candidates, not records
already imported or workflows already executed:

* Purchase order preparation in Source to pay / Procure goods and services:
  [Create a purchase order](https://learn.microsoft.com/dynamics365/supply-chain/procurement/tasks/create-purchase-order).
  Verify the created header and lines, vendor, item dimensions, quantities and
  system-calculated totals. Purchase approval, confirmation and vendor dispatch
  are separate boundaries and must not be claimed from order creation alone.
* Free-text invoicing in Order to cash / Manage accounts receivable:
  [Create a free text invoice](https://learn.microsoft.com/dynamics365/finance/accounts-receivable/create-free-text-invoice-new).
  Verify customer, accounts/dimensions, tax and totals. The procedure includes
  posting; a saved draft proves only preparation. Posting and the resulting
  accounting entries require an explicitly approved test gate and readback.
* Quality-order processing in Inventory to deliver / Manage inventory quality:
  [Inspect the quality of goods](https://learn.microsoft.com/dynamics365/supply-chain/inventory/tasks/inspect-quality-goods).
  Record supplied inspection results and verify native validation outcomes.
  The documented demo prerequisite confirms a purchase order and posts a product
  receipt, so setup itself requires authorization. Agents must not invent physical
  inspection results, impersonate the inspector or claim that record entry
  automates the physical inspection. Quality Hold to Customer Promise Recovery
  can later extend this example across process boundaries.
* A fourth documented Finance or Supply Chain Management process selected after
  the shared pipeline and first three mappings are established. Hold it out of
  implementation tuning, then measure reuse, required configuration and gaps.

Resolve each candidate to its exact active entry in a retained
[Business Process Catalog release](https://learn.microsoft.com/dynamics365/guidance/business-processes/about)
before intake. The catalog contains different levels, from end-to-end processes
to system processes and test cases; a task procedure does not prove the entire
parent end-to-end process. Microsoft Learn does not publish the child catalog IDs
on the procedure pages, so those IDs remain unresolved until the catalog is read.
Keep source snapshots and hashes at ingestion, not invented retrieval versions.

Measure authoring value separately from business value: elapsed time and human
effort from source intake to runnable workflow, required bespoke code, reusable
bindings and holdout success. Then measure per-case execution quality, time,
effort and attributable cost against the same manual boundaries. A faster authoring
cycle does not establish lower transaction cost or realized business savings.

#### Documented Integration and Tenant Checks

The [Dynamics 365 ERP MCP documentation](https://learn.microsoft.com/dynamics365/fin-ops-core/dev-itpro/copilot/copilot-mcp)
describes dynamic data, form and action tools for Finance and Supply Chain
Management. It currently requires version 10.0.47, 10.0.46 PQU-2 or 10.0.45 PQU-7
or later supported servicing, an enabled MCP feature, an allowed agent client,
and a Tier 2-or-higher or Unified Developer Environment. Cloud Hosted Environments
are not supported. The older static ERP MCP server is documented for retirement
on October 1, 2026; use the dynamic server as the proposed integration baseline.
These are documented prerequisites, not confirmation of the pilot environment.

[Copilot Studio workflow agent nodes](https://learn.microsoft.com/microsoft-copilot-studio/workflows-experience/agent-node-workflow)
support inline-agent instructions, MCP/connector tools, knowledge and structured
outputs on the GitHub Copilot harness. Verify actual discovery, connection,
authentication and action behavior in the chosen target. Prefer entity operations
for ordinary data access and native business operations for validation or posting;
do not substitute raw data writes for business logic. Unsupported form controls
and tenant configuration remain possible blockers.

Enforce least privilege and company/record/action scope outside agent prompts.
Attaching a broad MCP server or asking an agent to seek help when unsure is not
an authorization control. Verify required approvals, deterministic rules, retry
reconciliation and independent result reads before enabling a write. Building,
testing and evaluating may consume Copilot Credits; confirm a bounded test budget
and do not assume a subscription makes workflow execution free.

The generic native compiler produces one to four sequential, tool-free review
agents and explicitly leaves reads, rules, decisions, approvals and actions
unconfigured. The separately implemented purchase-preparation pilot below does
not change that path into a universal executable compiler. Preserve review mode
while adding separately capability-checked executable authoring.

Public-source research, source preparation, local blueprint work and isolated
tests can proceed. Before tenant execution, confirm the nonproduction Dynamics
365 environment and legal entity, the Copilot Studio target environment, approved
test records, allowed read/write operations and the required human control and
outcome reviewers. Sign in through approved tools; do not place credentials in
plans or chat. Baseline collection can be performed on approved manual test runs
when historical measurements do not exist.

#### Purchase-Order Preparation Example

The first example is purchase-order preparation in the USMF demonstration company,
with external communication prohibited. Running it needs the nonproduction
environment, approvals and test budget described above. It does not accept the
other ADs or complete the broader pilot.

The July 2026 catalog release used for this example is identified by SHA-256
`f0c885799618ad3491419c04956bc2e4ade72b818935d091efc5e0100073d1ab`.
Scenario `75.40.030.600` and system processes `75.40.030.600.100` and
`75.40.030.600.400` match purchase-order header and line preparation. The
association to the Learn procedure is semantic: the catalog does not supply its
URL, and its scenario description discusses project-specific orders. The
generated blueprint preserves that discrepancy as an assumption rather than
silently claiming an authoritative direct linkage.

The app parses official `MS BPC` headers and numbered title columns, preserving
the catalog identity instead of using blank Azure DevOps work-item IDs. Missing,
ambiguous, duplicate and inactive rows produce warnings; inferred parent membership
is not execution order. Numeric catalog IDs followed by parentheses do not match
the executable-narrative guard; actual method-call patterns remain blocked.

The preview-only `POST /api/processes/:id/purchase-pilot/preview` endpoint checks
exact source context, a strict USMF case and explicit blueprint-node bindings. It
returns native instructions, schema and tool allowlists with plan/case hashes,
`configuration-unverified`, no execution claim and no persistence or authority
grant. Its implementation is in [purchase-pilot.ts](../../app/src/domain/purchase-pilot.ts).
An operator must verify actual native bindings before running it.

The target native workflow contains a manual trigger, native Parse JSON validation,
a read-only discovery agent, an AND scope branch, a creation agent and a separate
read-only verifier on the allowed branch. The native Parse JSON action rejected
`pattern` constraints during publication. The compiler therefore emits an exact
enum for every value of the already validated case, not a schema with the guards
removed. This pins one case; a different case requires an explicitly recompiled
and verified schema. The else path has no write node.

Creation has only entity discovery, metadata, SQL reads and entity creation tools;
verification has only the three read tools. No form, generic business-action,
delete/update or communication tools are attached. Web search and human-assistance
mail are disabled. Instructions stop on failed or incomplete duplicate lookups,
limit creation to one header/line, preserve native prices and reconcile uncertainty
instead of retrying a write blindly. Before a native run, the exact saved
instructions, source tokens, schemas, tool allowlists and the allowed branch
connection must be read back.

An invalid company fails at Parse JSON validation, so every ERP agent is skipped.
The result schema fixes `correctnessReview` at `pending`, and the separate verifier
compares the case reference and business fields and reads the native currency,
price and line amount. Repeating a case reference is designed to return
`already-exists` and create no new record; this checks sequential duplicate
prevention, not concurrent or server-enforced idempotency. A native document
approval status is a system value, not a new reviewer approval. The purchase line
amount is not automation usage cost or savings.

The current scope is supervised and deliberately small. A connection can hold
broader ERP privileges than the tool allowlist; allowlists do not enforce
entity-level scope or transaction counts, and prompt-based call ceilings are not
hard runtime budgets. No multi-user least-privilege deployment or unrelated
integration side-effect audit is claimed. Order-level totals, tax/charges
verification, manual baseline, actual platform usage cost and statistically
supported value reporting remain unmeasured or unverified. The remaining Finance,
quality and holdout examples are still open.

A native workflow link records its exact blueprint version through the existing
user-link metadata path; a saved-native readback receipt is not presented as a job
from the tool-free draft worker. A captured ERP workspace observation can be shown
for review without inserting an authenticated result into the protected evidence
ledger or filling in Home's measured metrics.

### Quality Recovery Evaluation Protocol

Quality Hold to Customer Promise Recovery remains a candidate end-to-end example
within the broader pilot, rather than the only process used to claim coverage.
This protocol is ready for process-owner review, not approved for collection or execution.
Choose and retain the exact process, blueprint and saved plan revision before
gathering case data. Existing synthetic examples and historical ERP read captures
cannot supply a manual baseline or a completed recovery case.

The process owner must confirm the baseline population, exclusion rules, period and
sample size. Proposed baseline and target values remain unknown until supported
records are reviewed. Candidate metrics, subject to the eight-metric limit, are:

* Elapsed minutes from the permitted incident intake to a reviewed recovery plan
* Active human effort in minutes, separate from waiting time
* Waiting time in minutes, with the pause/start/stop rules declared
* Rework events per case under an agreed definition
* Policy violation events per case
* Duplicate business-effect events per case, checked against unique receipts
* Correct recovery outcomes as a fraction of independently reviewed cases
* Total attributable case cost in one reviewer-confirmed currency

Confirm the primary metric, each timestamp source, cost allocation, direction and
target before freezing the plan. Keep missing values unknown, including missing
human effort, usage charges or failed-case costs. The blank evidence envelope
does not acquire these measurements automatically.

1. Name the accountable process owner, business-control reviewer, data-access
  approver and independent outcome reviewer. Confirm their authority outside
  this unauthenticated local draft editor. Record the reviewed plan hash and
  each person's disposition; a reviewer ID typed into the editor is insufficient.
2. Review measured manual cases with comparable population and periods. Retain
  source references and exclusions; do not select only successful or fast cases.
  Agree sample size and uncertainty treatment before any comparison.
3. Review a small, sanitized pre-pilot batch containing normal, exception,
  rejected and missing-data cases. A proposed twenty-case mix is eight normal
  and four in each other class. This is a coverage proposal, not a powered
  statistical sample or permission to execute. Each import remains bounded to
  twenty cases and two hundred events.
4. Run any authorized live pilot only after the separate identity, access,
  business-action policy and target-configuration gates pass. The new GitHub
  Copilot harness in Copilot Studio remains the only execution target. The
  saved tool-free review draft is not a configured ERP recovery implementation.
5. Correlate attempts, observed effects and independent verification by case,
  action and receipt. Check denial, ambiguity, retry and duplicate-effect cases.
  Proposed stop conditions are any unauthorized action, policy violation,
  duplicate business effect or unverifiable successful-outcome claim; reviewers
  must accept the final protocol. Stop and reconcile unknown action state before
  retrying. No prototype command is authorized by this checklist.
6. Review quality, coverage and cost attribution before reporting. Include failed
  and denied costs in total cost per success, and retain unknown denominators.
  Compare repeated authorized cases to the measured manual baseline; do not
  present the bounded unverified preview as a trend, causal improvement or ROI.

The handoff, blank envelope and protocol remove preparation work; they do not
remove executable-authoring implementation, process-owner review, trusted identity,
independently verified evidence or live-action authorization gates. A completed
business-outcome lifecycle is not claimed.
