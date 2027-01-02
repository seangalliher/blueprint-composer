---
title: Explain saved deployment selection changes
status: Accepted
---

# AD-0119 · Deployment selection review

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob fd19a568bcb04fb74052dc5304f82b29918e699d
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed under #115
- Dependencies: AD-0056

## First Implementation Slice

A saved selection is a private bookmark for a local workspace. A business
owner needs to know which part of a design to revisit before selecting its
current revision. A newly linked workflow and a changed legal entity require
different checks.

Keep the existing company and process identity fingerprint and whole revision
comparison. Version 2 adds five fixed fingerprints scoped to this identity.
Compare company profile and entity, process details and revision, blueprint,
workflow links and library origin including the collection. Use labels from
Composer only. Never use a file to supply a display name, destination, link,
approval or receipt. A difference in any fingerprint requires review even if
another fingerprint matches. Fingerprints are not proof of authenticity.

Accept version 1 files with their original comparison. Explain when the older
format cannot identify a changed part. Write version 2 on the next save.
Bound both formats to 500 unique identities and cap the file size. Treat
missing designs separately. Preserve the existing partial selection review
and require a fresh Studio review for every draft.

## Validation

Cover isolated and simultaneous changes, unchanged designs, missing items,
legacy imports, invalid fields, and the maximum supported count. Reopen a
selection after a simulated draft creation and confirm the new workflow link
is visible before the user accepts the revision. Check keyboard focus and
ensure the explanation clears on reselection.
