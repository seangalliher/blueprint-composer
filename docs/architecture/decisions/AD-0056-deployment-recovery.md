---
title: Review retained attempts before resuming deployment
status: Proposed
---

# AD-0056 · Find unfinished drafts across a selection

- Human decision owner: Project maintainer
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
