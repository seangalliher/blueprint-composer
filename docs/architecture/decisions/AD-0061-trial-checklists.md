---
title: Share structured invoice feedback as a review checklist
status: Accepted
---

# AD-0061 · Carry review questions across invoice rehearsals

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 230fa81507987fadeea67622e4d0933b9a033909
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local simulation only
- Dependencies: [AD-0054](AD-0054-invoice-trials.md)

## First Implementation Slice

Preserve the original two-field route suggestion. Add a separate versioned
file for the same synthetic invoice with a short list of review topics.
Render topic labels from the application. Accept only known, distinct codes.
No notes, author, company, target, disposition, service evidence, measured
result or free-form questions cross this boundary.

Keep questions optional in local history. A retest starts from the previous
questions. The local reviewer can revise them independently of the expected
route. Preview an import without writing, require explicit adoption, retain a
separate local decision and reject replacement over unsaved feedback. A
shared checklist starts a fresh trial and cannot resolve another trial.

Show elapsed wall time from saving the exact company design to the first
recorded local review of this process. Use insertion order, leave unknown
dates unavailable and keep this separate from sandbox readiness and effort.
No clock data travels with the checklist.

## Validation

Exercise export, preview, explicit use, rejection of unexpected content,
old-format compatibility and retention through restart and retest. Verify
the exported fields exactly and confirm no approval crosses workspaces.
