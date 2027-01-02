---
title: Keep nested Word evidence separate from outer responsibilities
status: Accepted
---

# AD-0038 · Nested Word evidence

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob fb9fd12914ee083ab6f45202455aadc34eeb3dbd
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Word import and evidence review under #9
- Dependencies: AD-0037 and the local Word row reader

## Decision

Preserve nonempty paragraphs of mixed procedure cells in document order.
Record each nested paragraph's physical table, row and cell path relative
to the outer cell. Use a flat list of paths so a deeply nested document
does not require a recursive traversal. Encode lengths and coordinates
in the source anchor and verify the parts reproduce the decoded cell.
Coordinates identify source positions only. They grant no execution rights.

## First Implementation Slice

Only one explicit outer paragraph may supply a role or action in a mixed
cell. Nested examples cannot supply a step, role or system. Preserve the
old review fallback for missing, ambiguous or excessively deep ownership.
Show the evidence breakdown alongside the original row. Single-cell
narratives keep their existing fenced example handling.

## Validation

Check nested and sibling tables, edits to paths or text, deleted rows,
legacy rows and a save/reopen cycle. Check both import entry points.
