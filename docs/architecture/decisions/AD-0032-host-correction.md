---
title: Bounded correction in the existing Copilot host session
status: Accepted
---

# AD-0032 · One bounded correction in the existing host session

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob eab398da2b5a4ad6c72f6d51499a0e4bf21f87c1
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Fixture verification and a 16-sample evaluation under #11. Six host failures, no live correction triggered. See #109.
- Dependencies: Local Copilot host, validation rules and workspace consent

## First Implementation Slice

Proposed for #11. Keep the default one-turn contract for all other clients.
Require a new version of the workspace disclosure before enabling a
correction. On a complete turn only, a generator may request one fresh
answer after a known validation failure. Recheck consent before dispatch.
Send fixed wording and a rule from the closed vocabulary only. Keep the
same session, isolated directory, deadline and permission denials.

## Validation

Discard first-turn text before collecting the next answer. Preserve the
original request ID, check the new answer independently and publish only
the final valid blueprint. Do not follow up on host errors, cancellation,
refusals, secret echoes, tools, unsafe narrative or unknown failures. The
UI reports the extra attempt even if the answer fails. Re-run the evaluation
only with explicit authorization for credits and document disclosure.
