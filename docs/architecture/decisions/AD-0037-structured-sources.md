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

### Local case evidence for procedure review (#123, #22)

Before deployment, an owner may compare a documented sequence with de-identified legacy activity mapped to its original instruction IDs. Scope the file to the selected company, process version and blueprint revision. Shared templates accept synthetic illustrations only. This is a comparison with a design snapshot, independent of the invoice pilot's deployment-bound evidence. No claim about a deployed version or independent verification follows from an event file.

Count recorded visits, absent events, repeated visits and first appearances out of document order per case. Keep unknown steps visible as unmapped events. An omitted event may reflect sampling, optional work or missing instrumentation. An apparent shortcut cannot remove a control. Use an explicit review decision. Only aggregate counts, source label and dates may accompany the private review export. Do not persist event rows, case keys or timestamps in the workspace, feed them to a model or use them to update a shared blueprint.

Company adoption strips original evidence. For an adopted procedure the reviewer supplies a local baseline for this session. Only unique exact action wording suggests a local match. No positional or inherited policy inference is permitted. Bind example logs to the supplied text and parsed instructions by digest to catch accidental mix-ups. The digest does not authenticate the source.
