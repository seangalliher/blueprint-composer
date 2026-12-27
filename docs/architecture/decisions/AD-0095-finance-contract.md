---
title: Carry Finance dependencies between company designs
status: Proposed
---

# AD-0095 · Check target requirements when reusing Finance decisions

- Human decision owner: Project maintainer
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
