---
title: One process model across design, build and operation
status: Accepted
---

# AD-0031 · Blueprint Composer design studio

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 0eb09d5c80bde3b0ba0226d64df8d7262c89ba99
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: AD-0124 settles two points left open here: deploying and operating are part of the product, and the optional 3D view is included. Economics and operations are no longer only design studies.
- Delivery status: In progress. Alpha 12 implements the unified editing workspace (#13).
  Alpha 13 connects the portfolio, map and implementation links (#99).
  Selection and layer state belong to the current visit and process. Credit
  estimates use the normal path with default assumptions. Link counts show
  recorded coverage for the current revision, without inferring runtime activity.
- Dependencies: AD-0007, AD-0028, AD-0029, AD-0030

The wider comparison, economics and operations proposals remain design studies.
Track work in [roadmap #1](https://github.com/seangalliher/blueprint-composer/issues/1).

## Context

A process owner needs to explain how a change improves a business outcome.
The present editor remounts a diagram in a dialog. Flow and Swimlanes use
different conventions, making it hard to follow a decision across views.
Agent activity alone cannot show whether the company achieved its goals.

## Proposed decision

Keep one versioned model per company process, derived from a reusable
design where appropriate. Company scope is independent of an optional ERP
binding. Continue AD-0028 through AD-0030. Connect strategic objectives to
measurable outcomes, processes, steps, participants and implementation
bindings. Follow the links in both directions. Preserve a human owner,
authority boundary, escalation route and quality target for each agent.

- **Design** on one canvas. Preserve selected object, draft, undo and view
  context. Keep the inspector optional. Use business language first. Retain
  editable lanes, a flow perspective and accessible alternatives. Test an
  optional layered dependency view against the same task in 2D.
- **Compare** immutable baseline and candidate revisions. Challenge the need
  for a task before assigning it. Show removed work, new controls, upstream
  prevention, remaining exceptions and changes to human accountability.
- **Build** from an explicitly reviewed revision. Preserve lineage through
  local customization and sharing. Link runtime assets to the exact company,
  environment, version and approved scope. A recommendation grants no authority.
- **Operate** by reconciling observed cases with those bindings. Keep simulation,
  observed data and verified outcomes separate under AD-0007. Mark missing data.
  Require explicit adoption of improvements into another company or shared design.

## First Implementation Slice

Use a ten-unit invoice with eight received. Compare manual investigation,
agent-assisted evidence collection and a receipt check before invoicing.
Ask whether the upstream check still pays when fewer shortages are prevented.
Inspect which people and systems contribute to the supplier commitment.
An AP manager retains approval. Include rejection, duplicates and incomplete
evidence before treating a replay as execution coverage.

## Validation

Use total relevant cost divided by all invoices received alongside cost per
correctly handled case, cycle time, quality and exceptions. Count shared costs
once. Specify measurement period, denominator, source, confidence and ownership.
Report labor capacity separately from realized savings. Test sensitivity to
usage prices and prevention rates. Include implementation and operating spend
before claiming ROI. Track targets on the process and contributions on agents.

## Alternatives and consequences

Separate editing applications risk losing selection and revision context.
An agent-first dashboard can double count savings. A mandatory 3D model
raises accessibility and rendering costs. A shared model requires stable IDs,
revision-aware bindings, explicit evidence provenance and synchronized views.
Defer runtime integrations and spatial rendering until each demonstrates value.

## Local strategy records (#14)

Store an objective and numeric key result per process in the local workspace.
Use the process adoption to resolve company identity even without an ERP
connection. The process outcome supplies the KPI and direction. Link participant
commitments by stable step ID, retain the reviewed process and design revisions
and reject stale saves. Show sibling targets for review without propagating them.
Changes to these planning records grant no permissions, change no runtime
configuration and stay out of shared packs. Northwind uses memory only.

## Invoice redesign and rehearsal (#15, #17)

Pin the process, blueprint and revision for every comparison. Resolve the invoice
roles through collection bindings or the seed IDs. Keep a hypothetical manual
comparison distinct from the saved design. Derive alternatives from a fixed
baseline, revalidate control paths and require recorded owner review before
saving a new design draft. A review records an attestation, not authenticated
approval or runtime consent. Use the existing revision store for recovery.
Parallel and upstream alternatives are modeling proposals only. Offline
rehearsal uses explicit assumptions and cannot make a service call.

## Delivery

Start with issues #13–#17 for authoring, strategy, redesign, unit economics
and simulation. Connect #18–#19 for extraction and library reuse. Keep
#12 and #20–#21 as release gates. Follow #22–#26 for operations,
asset lifecycle, company design, spatial evaluation and assisted editing.
Record evidence on each issue. Promote this proposal only after review.


### Invoice economics and evidence (#16, #22)

Use the same case paths and stable step identities for replay and costing. Price
each visit once and allocate shared fixed costs once per process. Track modeled
capacity separately from realizable cash. Keep dated assumptions and results
together, scoped to company, process and source revision. A scenario may use a
future rate without changing a pinned estimate. Treat evidence as read-only,
retain its provenance and never promote simulated results to observed usage.

### Local improvement journal (#22)

Tie review evidence to immutable revision IDs in the same SQLite transaction
as a prevention draft. Keep de-identified event history only on explicit
consent. A separate opt-in permits another company in this workspace to
adopt the reviewed pattern. Only an opaque reference, source evidence class
and fixed pattern identifier cross that boundary. Rebuild from the recipient
blueprint and require its owner to review the change. Append follow-up samples
against the new revision without modifying original observations. A local
attestation cannot independently verify a result.

### Catalog entry points (#100)

Load the published workbook only on demand and verify the pinned digest.
No workbook or scenario library ships with Composer. Store the selected
hierarchy, source URL, release and sequence on the new local design. Derive
coverage from exact sequence and release matches. Keep curated mappings,
user-reviewed revisions and runtime verification separate. Copy a starter
from the original Composer seed, never from a modified company blueprint.
Create the process and its design atomically. An independent local entry
path requires neither a workbook nor a connector.

### Reviewed Cookbook handoff (#101)

Pin the recipe, license, source commit and local adaptation alongside the
process, blueprint revision and target step. Keep editable alternatives
separate from immutable upstream attribution. Preserve earlier local versions
across changes, with explicit re-review. The Studio Copilot node is a manual
designer handoff. No automatic invocation, connector discovery or permission
grant occurs. A synthetic rehearsal evaluates the mapping locally and is
always distinct from a Cowork response or a tenant test.

### Contextual design assistance (#26)

Preview reversible edits inside the selected step of the existing process,
revision and cadence. Start with a deterministic offline advisor. Treat
source text as quoted evidence only. Never turn it into a tool instruction,
a link, or a permission. Show the proposed method and reference as one
change so an old reference cannot follow a different method. Allow separate
acceptance of rationale. Preserve manual edits on undo by restoring the
pre-application form until the next manual edit or save. Save only through
the existing checked planning route, with review reset. Estimate model
cost from explicit assumptions and label exclusions. Future hosted
suggestions require separate consent and the same review boundary.

### Operate · reconcile evidence without control of the tenant (#23)

Use the existing permission-filtered inventory projection and separate scoped
fixture observations for Studio assets. Match exact tenant, environment,
kind and runtime identifier to versioned company process steps. Keep the
package pin and business mandate as distinct evidence. Do not join by name.
Only expose observed assets from the selected scope. Unknown visibility,
partial reads, conflicting owners, drift and absent evidence must remain
explicit. A session classification may help identify relevant work, but it
does not assign value to an agent. No proposal grants lifecycle rights.

### Spatial evaluation (#25)

Keep a counterbalanced study outside the installed product. Both conditions
use identical synthetic dependency data and controls. Measure accuracy,
completion time and access barriers for tracing an agent or application
change. Keep the flat view as the shipping default. Do not adopt a spatial
option without evidence of better understanding. Automated runs validate
the instrument only.

## Review relationships between saved designs

For a specific local process and its blueprint, retain many-to-many links
between two immutable saved revisions. Suggest identical step IDs as a
starting point. Require a user save before storing a mapping. Keep revisions
of the mapping itself, including the reason for a change. Reject saves after
a process, blueprint, company assignment or mapping revision changes.
Show missing owners, source changes, decisions and route changes separately
from coverage. An explanation for omitted work cannot clear a control gap.
These local annotations never change execution, grant approval, move to a
different company or ship with a portable blueprint.

## Comparing executable invoice policies from a saved process

Offer the two reviewed supplied-data mappings on shared AP-SOP-014 designs.
Resolve both sides from stored versions and the pinned source inside one
transaction. A missing alternative requires explicit local creation. An
existing design opens unchanged, including its own workflow references.
Reject edited mappings, stale versions and company copies. Never carry a
connection, approval, workflow or execution from one process to the other.
Keep the separate Finance check and illustrative collection lab independent.

## Company adoption of a reviewed invoice policy

The shared comparison still creates only shared alternatives. A company can
adopt either or both. Resolve the selected policy from the stored adoption
and its immutable process and blueprint revisions. Validate that source using
the same AP-SOP-014 digest and exact mapping as the shared workflow. Rebuild
the expected sanitized copy before compiling a company draft. Refuse changes
to executable content instead of silently falling back to an advisory branch.
An exact restoration may use the new local revision.

Use the local process and blueprint identities, the reviewed public outcome
and the sanitized local steps. Keep company profile, goals, reviewer notes,
source workflows and original evidence out of the generated draft. Retain
the deterministic price and quantity checks and tool-free AP review. Changes
to a shared policy never silently revise an existing local adoption. This
does not authorize a connected operation or enable the separate ERP pilot.

The generation manifest must retain and verify the exact invoice rule.
For a mapped decision, reconstruct the approved plan from pinned versions
on the server when recording and reopening it. Compare its instructions
and branch mapping. A stored rule does not grant permission to select a
compiler. Unknown or mismatched rules fail validation. Continue to reopen
older advisory artifacts using their original generic compilation.
