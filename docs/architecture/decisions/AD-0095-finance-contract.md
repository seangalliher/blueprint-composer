---
title: Carry Finance dependencies between company designs
status: Accepted
---

# AD-0095 · Check target requirements when reusing Finance decisions

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob c8d3a05e3ced17b748df71aecf60ac8a66b01d3c
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #138
- Dependencies: AD-0087, AD-0094 and the Business Core checklist

## First Implementation Slice

Offer company ledger and invoice review scopes. Each versioned scope names
a fixed set of prerequisite edges derived from the local setup checklist.
Include the ordered edges in version two files. Accept only the exact graph
for the declared scope. Do not execute instructions from files. Reject
missing, unexpected, repeated or cyclic edges and unsupported versions.

Require a controlled reason for each exclusion. It leaves the destination
value alone. It never removes a prerequisite. Display the sanitized portable
content before download. Private files can still retain selected values.
Neither file transfers authority, evidence or a target. Continue reading
version one files without assuming they specify a scope.

Preserve the selected scope in the local plan when applying a version two
file. Prevent review until the target company, environment and required
settings are present. Allow local drafts and explicitly mark unknowns.
The graph describes Composer's checklist and makes no claim that a
Dynamics environment is configured. No new connector operations.

## Validation

Test damaged edges, stale contracts, missing exclusion reasons, private and
portable round trips, prior versions and missing target setup. Verify that a
company can reopen the imported scope and inspect local gaps before review.

## Target compatibility (#138)

Allow a designer to explicitly declare a required two-letter country and
exact Finance release together in v3. These are design constraints, never
inferred from a snapshot. Carry them through private and portable branches.
Older files have unknown compatibility. Do not silently remove a constraint
when a parent has no declaration. Compare a changed declaration afresh.

A manual check compares the proposed country and the reviewer's two target
observations. An exact match permits copying into the draft only. A conflicting
or missing observation blocks a constrained copy or merge. Discard observations
on a target change. Never store them in the company file or send them to Finance.
Keep the country constraint on the local link and recheck it for owner review.
This does not validate tax, localization features, updates or deployment.
