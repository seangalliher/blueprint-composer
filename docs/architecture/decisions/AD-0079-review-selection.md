---
title: Carry review priorities from the library into Composer
status: Accepted
---

# AD-0079 · Collection review selections

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 525be7e4aa57deabdc36cb09022f965c892fbe28
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: The review list is a reading aid. AD-0114 and AD-0116 govern choosing parts, and #232 tracks it for the website.
- Delivery status: Proposed for #129
- Dependencies: Process packs, the pinned public invoice collection and Blueprint Explorer

## First Implementation Slice

A visitor wants to review an agent first without losing the workflow and its human
approval. Offer an optional JSON review file containing the complete original
collection text and an ordered list of explicitly selected asset keys. Keep the
ordinary collection download for existing clients. A reference subset remains
a reading aid only.

Composer validates the bounded wrapper and requires an exact match to the
known public collection inside it. Show the file checksum separately from
the source check. Treat the selection as untrusted display preferences.
Only the original collection or its explicitly tailored revision enters
the process importer. Preserve every linked design. Never resolve a URL,
request access, skip an approval or store a selection as deployment scope.

## Validation

Check mobile and desktop downloads, altered sources, invalid keys and duplicates.
Preview a selection, customize the reviewer, save and reopen all seven designs.
Check the ordinary file path and checksum mismatch handling independently.
