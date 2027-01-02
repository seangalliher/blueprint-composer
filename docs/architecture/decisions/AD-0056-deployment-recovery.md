---
title: Review retained attempts before resuming deployment
status: Accepted
---

# AD-0056 · Find unfinished drafts across a selection

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 6857b31ec55d0c03e1fa6637132c8a17880f94b8
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local evidence and selected-target safeguards
- Dependencies: Local Studio draft history and deployment selections

## First Implementation Slice

Let the operator check the entire selection against retained history without
contacting Studio. Inspect each process separately and keep partial failures
visible. A changed selection, revision or destination invalidates the review.
Provide a path to process history for uncertain work. Never infer authorization
from history. A saved successful attempt for the same environment with no
corresponding process link is a reason to inspect the existing draft before
authoring through the selection again. Check this on the server as well.

## Validation

Exercise an interrupted draft, a lost link, a different environment, failed
history reads, stale selections, cancellation and a changed account. Prove that
the local check never sends a Studio request or revives a confirmation.
