---
title: Keep a local reference to the last Finance variant
status: Proposed
---

# AD-0094 · Trace a Finance proposal to the file used

- Human decision owner: Project maintainer
- Delivery status: Proposed for #138 and #117
- Dependencies: AD-0087 and the local Business Core checklist

## First Implementation Slice

When a user applies a private variant or portable rules file, record the
last anonymous revision token, generation, file kind and the changed
settings in the local design. Mark later edits to those settings.
A new file application replaces the note. Saved revisions retain their
own notes. A raw snapshot has no variant history. Starting an independent
design clears the reference.

Treat this as owner-supplied history. Do not infer approval, target identity,
unchanged values or verified ancestry from a token. Never include the note
in exported Finance rules, send it to a provider or use it for deployment
decisions. Keep existing designs readable.

## Validation

Reject unrecognized fields, invalid tokens and inconsistent edit lists.
Verify the original note on reopen, later changes, switching systems,
historical copies, and omission from portable rules. Trace affected steps
and missing prerequisites before transferring settings to a draft.
