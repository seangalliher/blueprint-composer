---
title: Keep explicit record inventories with review evidence
status: Proposed
---

# AD-0034 · Record lists in imported procedures

- Human decision owner: Project maintainer
- Delivery status: Local extraction and replay under #9
- Dependencies: Local parser, document set replay and human review evidence

## Decision

A list can describe the records an operator retains. Turning every item
into a task creates work that the procedure never requested. Recognize
only a contiguous inventory under a clear records heading, with at least two
short document names. Preserve action lists, checkboxes, numbered steps
and mixed lists as reviewable steps. When structure is uncertain keep the
normal list behavior.

## First Implementation Slice

Attach the whole inventory verbatim to the human review step. Include
its heading, original line breaks and extraction anchors. Show how many
lists were identified. When multiple documents are combined, keep each
reference scoped to its source. Replay from original source text on save.
Do not infer a retention requirement, assign an owner, or authorize work
from these records. Existing saved revisions keep their original evidence.

## Validation

Check Markdown, Word and PDF through the offline benchmark. Exercise mixed
lists, unsupported headings, instructions and multiple documents. Verify
the server rejects a modified evidence quote.
