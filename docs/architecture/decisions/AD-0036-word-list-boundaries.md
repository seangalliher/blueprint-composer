---
title: Preserve Word checklist boundaries through replay
status: Proposed
---

# AD-0036 · Word checklist boundaries

- Human decision owner: Project maintainer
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
