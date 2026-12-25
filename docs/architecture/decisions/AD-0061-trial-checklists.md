---
title: Share structured invoice feedback as a review checklist
status: Proposed
---

# AD-0061 · Carry review questions across invoice rehearsals

- Human decision owner: Project maintainer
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
