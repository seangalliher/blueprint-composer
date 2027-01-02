---
title: Preserve local invoice regression failures after rollback
status: Accepted
---

# AD-0118 · Failed invoice rule checks

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 3110dffe255eeb0a7d1e27909ad88ba431a4aa4b
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed under #128
- Dependencies: AD-0052, AD-0053, AD-0059

## First Implementation Slice

A successful local rule switch owns a new blueprint revision. A failed
compiled decision check has no new revision. Preserve its evidence separately
after rolling back the entire attempted switch. Identify the company, process,
saved design and blueprint revision, attempted rule, check version and time.
Show whether the saved or proposed rule failed. Keep only a fixed synthetic
case name, expected route and a category of failure when available. Exclude
expressions, compiler errors, unexpected output, credentials and peer data.

Read failures through the same company and process adoption check as saved
switches. Never treat a failed check as a saved design, an execution in
Studio or proof of a live regression. An unrelated save conflict or uncertain
response cannot be reported as a confirmed failed check.

## Before a switch

Use the entire adopter report for an optional, temporary rehearsal, even
when a display filter hides some companies. Apply the proposal only to the
selected process. Compare all available copies using the same synthetic
invoices at the 1% and 2% workflow boundaries and the proposed boundary.
Check expected routes separately from saved approval paths. Missing designs
and unknown rules are coverage gaps. Never persist this exploratory run as
a successful switch or as evidence from Studio.

During adopter checks compile each reproducible saved invoice plan locally.
Replay the fixed 1% and 2% boundary suite with the switch checker. Report
the first failed example and expected route or an incomplete check beside
the saved revision. Keep this result separate from arbitrary proposed
percentages, which only exercise the simulator. Do not retain generated
expressions or treat this read-only report as a saved switch.

## Explain the combined result (#128)

One design can have a correct simulation and a broken saved decision or
missing approval. Give confirmed failures priority over skipped rules,
incomplete evidence, and review requests. Keep all reasons visible, including
scope of the proposed limit and unresolved company policy links. A new
shared version needs separate review. Never count agreement with a simulation
as approval for a policy change. Summarize across all adopters, including
ones hidden in the main table, and link the reason to the affected step.

## Validation

Inject a wrong route, unsupported syntax and reversed decision. Check rollback,
company isolation, retained history after a later successful change and restart,
and the distinction between a mismatch and an inconclusive check.
