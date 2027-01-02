---
title: Pin company process designs to structure revisions
status: Accepted
---

# AD-0120 · Processes in enterprise history

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 4858a61a5ff7da5e0c5e18e2bbf58a41c68b9e28
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed under #141
- Dependencies: AD-0101, process and blueprint revision journals

## First Implementation Slice

Record the process and blueprint revision keys of local adopters in the
same transaction as each new structure save. Limit scope to participants
in ownership, service or decision relationships. Retain an empty snapshot
when the participating companies have no processes. Never backfill an
older structure with today's portfolio. A process designed at save time
may differ from the one operating on the structure's effective date.

Resolve each reference from both revision journals and check its company
adoption and content hashes before returning a compact read-only summary.
Omit inaccessible process details. Identify gaps rather than substituting
current values or inferring that a company stopped a process. Never return
workflow URLs, prompts or case records. Do not include these references in
portable designs. Opening history makes no changes to the workspace or Studio.

## Shared workflow evidence

Compare participation independently from Studio revisions. Match the
company and process identity on both sides. Infer a local link change
only across the same blueprint revision with complete link inventories.
A process missing from either snapshot or a different design revision
requires review. Never infer a Studio deployment or retirement.

Group links to each pinned design by a digest of the Studio environment
and workflow identifier. Return the display name and, only for saved service
checks, lifecycle and a digest of the known revision. Keep grouping local
to the selected companies. Report a changed revision only with a continuing
company and process, complete revisions and agreement within each save.
A difference describes saved evidence. It cannot date an upgrade or prove
that every adopter received it.

When saved records conflict, keep that group warning. Compare each
continuing company and process separately within the same workflow group.
Describe whether its saved revision matches the earlier record only when
each side supplies one link with a known revision. Do not resolve a group
conflict by majority vote or count individual differences as upgrades.

## Agent and approval assignments

Resolve approval and agent steps from the same verified blueprint revision
as the process summary. Project the step kind, display label, lane and a digest
of the step ID. Scope comparisons to one adoption across its two saves.
Never match by wording, array position or lane. A step newly visible in this
subset may have changed kind. Describe its presence in the design only.
Absence of a saved projection leaves comparison unavailable. Role labels
describe intended assignments and confer no authority. Omit instructions,
source text, credentials, model settings and raw IDs from this projection.

## Collection dependencies

Save a separate local collection summary alongside the existing structure
pins in the same transaction. Keep the old pin format readable. For each
participating process, bind the summary to its company, process and blueprint
versions. Retain the collection name and revision, app name and owner role,
skill names and references to the approval, rule and read steps. Resolve the
labels only from the verified historical blueprint. Never retain prompts,
procedures, records or connection details in this summary.

A missing summary means unknown. An explicit empty selection means no linked
collection was recorded. Never substitute today's library entry. Show missing
or incompatible steps for review. These are design dependencies and provide
no evidence of installation, access, actual usage or performance.

## Strategy and capability history

In the same transaction pin each participating company's current goal
model revision and content digest, including companies without processes.
Record zero explicitly when there is no model. Resolve only a verified
revision for the same company. Missing pins, unreadable models and digest
mismatches remain gaps. Never backfill a structure with today's goals.

Use the company goal history comparison and its verified process references
at the goal revision, which may differ from the process portfolio at the
structure save. Return display rows with opaque identity digests, without
later operating reviews. A change in the target is not a measured outcome.

## Rollout history across companies (#141)

Freeze site summaries with each participating process in the structure
transaction. Keep the planned date, baseline day, measurement deadline,
reported adoption and latest eligible measurement verdict as of that save.
Keep operating revisions distinct from the structure's design revision.
Use the site's local label. Omit case data, supporting documents, reviewer
notes, external identifiers and connection details. Never infer deployment
or economic impact. Compare by date, company and process without combining
results from similar names.

Include a fixed projection of aggregate period counts, effort, period length,
reported versions, policy thresholds and the review decision. Freeze both
periods with the verdict. Keep missing totals distinct from zero. Allow only
the existing fixed comparison warnings, never reviewer-entered source text.
Do not add measurements to earlier saves that lack them.

Keep summaries separate from existing process pins to preserve older
workspaces. Check the structure version and pin with the summary digest,
then apply the same visibility checks used for the design. Treat an old,
incomplete or unreadable snapshot as unknown. Never fill it from current
operating reports. Empty means no prospective plans were recorded.

## Validation

Compare two saves on one effective date with a changed owner, a new process,
and an independent company. Check saved revisions after reopening and after
a later edit. Verify legacy gaps, restricted records, company filtering,
keyboard access and narrow layouts. Do not infer an acquisition caused a
process change, or claim a workflow was running from the existence of a link.
