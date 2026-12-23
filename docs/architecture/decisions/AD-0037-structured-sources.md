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
