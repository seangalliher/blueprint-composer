---
title: Preserve Word checklist boundaries through replay
status: Accepted
---

# AD-0036 · Word checklist boundaries

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 73315375866cd3ae80f39fe5dcc89e4d463574f0
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local document import under #9
- Dependencies: Word row serialization, local extraction and replay

## Decision

A slash can be part of a business term or a separator between checklist
items. Keep the visible evidence row unchanged. For explicit multi-item
Word lists with ambiguous separators, append each decoded item's UTF-16
length to the existing column and count marker, separated by l. The parser
validates the count, item lengths, separators, list prefixes and full row
cell consumption. A mismatch leaves the action together for human review.

## First Implementation Slice

Use the same encoding for saved and newly imported document text. Existing
count-only markers retain their interpretation. Never infer list boundaries
from prose or inside a nested table. Earlier flattened ambiguous lists need
a fresh import from the original Word document.

## Validation

Exercise literal slashes, escaped pipes, malformed lengths, legacy lists,
shared evidence, role attribution, and local persistence.
