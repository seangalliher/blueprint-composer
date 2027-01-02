---
title: Preserve the proposed start of a workflow
status: Accepted
---

# AD-0075 · Preserve the proposed start of a workflow

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob ec3c054011d5a1b6e0ef493e8fa1fc5eff8e230b
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Automatic starts stay blocked until each target contract is verified, as this record says. Verifying and then supporting them is the direction. See #132.
- Delivery status: Proposed for #132
- Dependencies: AD-0074 and the manual Studio review compiler

## First Implementation Slice

Store a proposed start on the trigger node in each saved diagram revision.
The existing lane identifies the responsible role. No proposal means the
existing manual rehearsal. Connector events, Finance business events,
schedules and agent calls capture business intent independently of the
methods used for later steps. Use business labels only. Never store credentials
or active connection identifiers here. Sharing a design shares these labels.

Copy this intent through the process pack. Show it in the editor and the
authoring proposal. Block Studio review compilation for nonmanual starts
until their target contracts can be verified. Returning to manual requires
an explicit design edit. No new Studio grants or subscriptions.

## Company adoption

Compare the proposed Finance event or scheduled reconciliation codes with
the receiving company's legal entity. Preserve the proposal during adoption
and flag unknown or excluded company codes in Dynamics implementation
review. A named multi-company proposal must disclose wider scope. A code
match conveys neither authorization nor a verified Finance instance.
Independent company designs remain usable without an ERP target.

## Source guidance

Use local rules to identify candidate starts from intake evidence. A
recommendation has no authority to modify a diagram, grant permissions
or choose environment values. Show the source location and reason. On
agreement, only the trigger kind can be filled. Keep a person in control
of each label. Treat catalog suggestions as hypotheses.

Studio discovery identified SubscribeOnABusinessEvent as a webhook on
shared_dynamicsax. Instance, category and business event are required
dynamic values. The connector also offers a legal entity list. Require
explicit company scope even though the connector schema makes it optional.
Resolve identifiers from the target before delivery. The same connector
exposes GetItems and InvokeMCP, so classify downstream access by operation.

## Operating decisions

Optional typed settings on each proposed trigger carry owner choices, not
connector bindings. Existing revisions with no settings remain valid and
show undecided items. Do not assume an execution identity, daylight saving
rule, retry behavior, or approval. Separate the catch-up policy from the
checkpoint used to resume a scan. An agent call records who runs the
operation, how long the caller waits and who checks authorization.

Keep the settings flat for deterministic revision comparisons. Summarize
only recorded choices in authoring output. Offer details inline on demand
so drafting the first process step stays simple. All proposed starts remain
ineligible for live deployment.

## Trigger volume and costs

A case is not a start. An extra delivery may stop before a case begins.
A scheduled scan may admit several cases. A separate what-if calculation
uses monthly cases from Decision Lab and explicit counts of productive
starts, empty checks, discarded duplicates and extra attempts. Categories
are disjoint. Exclude rework that already enters the case mix.

Replace the baseline's single deterministic trigger per case only when
every weighted path has one such trigger. Use the owner's all-in credits
per attempt, including any trigger checks. Leave volume, price, latency and
tool usage unknown until provided. Never infer an MCP call from an event.
The working comparison is local to the open panel and does not change
the saved blueprint, baseline ROI or reports.

## Read-only payables event catalog

Offer a separate, explicit sandbox lookup. Use the existing guided session,
one owned Finance connection and the instance matching the selected
environment. Fix the connector, operation, category and descriptor shapes
in code. Resolve available events from that instance. Resolve legal
entities only for an event selected from a fresh list. Never use an SOP,
blueprint label or model prediction as a connector parameter.

Check identity and contract before and after the operation. Reject partial
responses, unknown schema and ambiguous selections. Keep the catalog
transient and out of exports. No event name proves eligibility, permission
to subscribe or payload compatibility. Require separate verification before
delivery. Offer a scheduled check or supervised lookup when no event fits.

## Compare a Finance start with the sandbox list

Compare the editable proposal locally to the transient catalog. The instance
label can be a friendly name. Only a matching host establishes a literal
match. Match the category and event ID exactly. Report a matching display
name separately because two events can have the same label. Never select a
candidate or send a draft field to the connector. The user chooses an ID
from the returned list and separately requests company codes. Compare all
explicitly named companies against that one event. Clear the company
comparison on selection changes. Do not expand scope to every code returned.

An identity conflict blocks a sandbox check. A catalog match cannot confirm
the payload version, filtering behavior, delivery timing or permissions.
Keep these checks open even when all proposed codes appear. No new API,
grant, subscription, automatic draft edit or portable field.

## Scheduled reconciliation

An owner may replace an event proposal with a scheduled check in one
undoable edit. Carry the business case key, instance label, explicit company
scope, company codes and eligibility filter. No event name, connector
binding, permission, subscription or event delivery policy transfers.
A new saved revision preserves the earlier saved event design. A supervised
manual rehearsal remains a separate explicit choice.

Keep the Finance fields flat and require the entire group on a scheduled
Finance check. A general schedule with no Finance fields stays valid.
Use a suggested UTC interval and an editable per-company checkpoint.
Only calculate nominal checks for recognized fixed intervals in UTC.
Use the selected calendar month and separate productive starts, empty
checks and extra attempts. Never infer demand, credit rate or actual
execution from a cadence. Do not prefill costs or overwrite owner counts.

## Studio recurrence definition check

Offer an explicit sandbox check for the fixed UTC intervals used in the
calendar comparison. Accept only an interval from the built-in list.
Construct a constant synthetic Compose action with no connections. The only
Studio workflow operation is validate. The request contains no company
records, draft text, actual steps, checkpoint, or tool parameters from
a document. Check session and contract on both sides of the call and
require the exact synthetic definition back with no findings or persistence.
Allow only the optional Studio telemetry stamp at the definition root
with two short source names. Reject changes to any executable field.
The result describes one validation at one point in time. Clear it when
the editor changes start details. Do not treat it as proof of runtime,
delivery, permissions, timing, concurrency, or behavior of the business
process. Keep deployment of automatic starts blocked.

## Local Finance delivery rehearsal

Test proposed Finance starts with a repeatable synthetic timeline before a
subscription exists. Check explicit entity scope, source, event identity,
payload version, permission and eligibility evidence before admitting work.
Partition by legal entity and case. Treat active work, duplicates, stale
versions and self-updates separately. Unknown or conflicting evidence
requires review. Use an ordered synthetic record revision for this example.
Do not infer ordering from event arrival or assume Finance supplies one.

Remember the highest consistent observed revision per company and case,
including self-updates, ineligible records and changes seen during a run.
An older completion releases only its reservation. An older delivery or
contradictory eligibility or origin at the same revision requires review.
Unverified sources and mismatched reads cannot advance the remembered revision.

The rehearsal illustrates a recommended control policy. Never interpret
an owner's free text as executable rules. Show missing settings and keep
simulation separate from service checks, history, cost evidence, activation
and ERP permissions. A local reservation illustrates concurrent delivery.
A deployed workflow still needs an atomic reservation and current ERP data.

## Rehearse a busy schedule

Let an owner test a fixed UTC cadence against a short burst of cases.
Compare a single queue with skipping checks while busy. Assume a durable
backlog, one worker, one batch per check and an immediate empty check.
Count cases once at pickup, report waiting cases after the last scheduled
check and let queued checks finish. A skipped check does not drop its
cases. Partitioning requires separate capacity and case-key assumptions
and cannot be inferred from a single queue. Never write these trial
numbers into the workflow, the cost model or service evidence.

## Inspect a linked Finance event

Use the existing signed-in, read-only inspection. Look up the proposal from
the linked process in the local store. Compare only the current revision with
one trigger. Check the process link and blueprint again after the read.
Return field verdicts for literal connector parameters only. Never send
Studio values to the browser or retain verdicts in the reusable blueprint.
A missing company parameter requires review even for a single-company
design. A single code cannot prove coverage of a list. Expressions, filters,
payload schema, subscriptions and permissions require separate checks.

## Bind inspection to the displayed revision

For every trigger kind require the displayed blueprint version on the
local request. Check it before contacting Studio and after the response,
including when the process has no Finance proposal. Discard a result if
the design changed. A historical link can still be inspected against a
refreshed portfolio, but cannot establish a current trigger match.

For Finance, surface differences ahead of a type match. Report only
categories of extra trigger settings, never their values. Conditions,
batch splitting and runtime settings may change which cases start or how
often they run. Matching four literals does not verify behavior or grant
permission to activate anything.

For Markdown requirements, accept explicit start fields only in two-column
field/value tables with a separator. Treat ambiguous start rows as a reason
to ask the owner. Show short local excerpts with their references while
editing. Suggestions never replace an existing proposal automatically.

## Validation

Check input shapes, revision editing, package round trips, unsupported
trigger rejection, manual compatibility and visibility in Studio readiness.
No local evidence proves an active subscription or a callable workflow.
