---
title: Reuse Finance decisions from a company design
status: Accepted
---

# AD-0096 · Link matching Finance settings and continue their history

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 5f241c470884af81f258f5d202bc425f1b5e58ee
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: This also applies to the version three files added by AD-0095.
- Delivery status: Proposed for #138
- Dependencies: AD-0094 and AD-0095

## First Implementation Slice

Let a designer attach a resolved version two checklist even when its bound
values already match. Require at least one bound setting. Distinguish copied
and matched values from later edits. Preserve the prior behavior for legacy
files. Retain only the anonymous revision chain, the effective portable
decisions and controlled exclusion reasons alongside the local source note.
Validate that the chain ends with the reported revision, covers the stated
generation and accounts for all four settings. File history is unverified.

Offer a fresh portable branch from the local plan without access to the
original private file. Restore kept codes as local questions and kept names
as shared references. Never restore target answers, approvals or evidence
from the note. Preview and download remain separate. A new download never
changes the company. Older notes without full history require the original
file to continue the chain.

## Validation

Exercise matching and changed bindings, later edits, incomplete or
contradictory history, reopening, privacy and a second company import.
