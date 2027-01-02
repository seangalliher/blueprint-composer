---
title: Trace company goal changes through pinned process designs
status: Accepted
---

# AD-0102 · Compare saved goal revisions and linked responsibilities

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 70d73164b4502deb783577b624f9f3540d550f7f
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #141 and #118
- Dependencies: Company models, process revisions and blueprint revisions

## First Implementation Slice

Compare two saved company goal revisions by stable object identities.
Preserve the company label and UTC save time alongside new model saves.
Earlier rows have unknown save metadata. A save does not establish
when a change took effect or whether the company met a target.

Resolve linked process and blueprint versions on the server. Require
current company membership and verify the pinned revision hashes. Return
only the design fields needed to compare responsibilities, agent steps
and workflow links. Never fetch a replacement version or send connection
URLs, instructions or evidence text. An unavailable design cannot prove
a workflow or agent was removed.

## Trace supporting work in a comparison

Follow a key result through each linked capability to its pinned process,
or trace a process assignment back through that capability to the objectives
and targets it supports. Resolve each side independently using the saved IDs.
Do not infer links by name or show today's design in a gap. A change to a
target does not count as a change to the process. Expand the supporting
work on demand even when unchanged rows are hidden. This is a design trace
and provides no evidence of realized benefit.

## Operating evidence beside a historical target

Project local owner reviews alongside the target revision they explicitly
reference. Recheck the company, objective, result, capability and pinned
design using the report that anchored the target. A prospective plan
anchors the baseline. Other reviews anchor the follow-up. Keep both
process and blueprint revisions visible. Distinguish the day of the
reading from the date the review was recorded. The view uses all reports
available now, including later corrections. Suppress comparisons for
superseded readings, corrected coverage or unconfirmed scope.

Use the existing operating impact calculation. Exclude private references,
free-text notes, case details and site labels from this projection. Keep
individual site reviews separate. No aggregation, automatic attainment or
causal attribution. The projection is read-only and excluded from the
design diff and portable blueprints.

## Validation

Exercise two companies, multiple objectives with identical titles, renamed
processes and capabilities, role and target changes, removed links, missing
history, restart, comparison direction, narrow screens and keyboard use.
