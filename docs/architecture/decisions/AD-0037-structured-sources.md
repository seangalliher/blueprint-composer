---
title: Replay structured Word and PDF evidence locally
status: Proposed
---

# AD-0037 · Structured local source evidence

- Human decision owner: Project maintainer
- Delivery status: Document import and replay under #9
- Dependencies: Local document extraction, source schemas and blueprint storage

## Decision

Keep each extracted document's ordered page, paragraph and table records
with the original source. A Word row carries logical cells, grid offset,
table identity and layout flags for spans, nested content and lists. Render
the records back to anchored text and require an exact match after newline
normalization. This checks consistency only. It cannot authenticate a file.

## First Implementation Slice

Use the records for row ownership and cell values in the local parser and
on replay. Retain the text path for older drafts and plain text. The
combined display source never inherits the first file's records. Corrected
procedures carry only the reviewed replacement source. Model requests use
the existing textual representation. Preserve local evidence from the
request when accepting a host result. Keep existing size limits.

## Validation

Exercise saved drafts, changed cells and anchors, LF and CRLF, Word and PDF,
the sample pack and model input. Mixed nested content remains review evidence
until its internal ownership can be represented without guessing.

### Reviewing an updated procedure (#123)

Compare SOP uses the saved requirement text and structure, the saved design and a locally extracted replacement. A corrected import has only its reviewed table and excerpts as the baseline. Pair only unique identical action and role combinations, excluding source pointers. Show changed excerpts, movement and local label or owner edits. Leave ambiguous instructions for manual comparison. Read full sources for policy changes outside steps.

A private JSON review can carry excerpts, decisions and reasons. It has no import or execution authority. Closing discards the in-memory review. Owners edit the diagram separately and keep the original evidence. No automatic rewrite, approval, process mining or proof of control equivalence follows from matching text.
