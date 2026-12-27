---
title: Reuse Finance decisions from a company design
status: Proposed
---

# AD-0096 · Link matching Finance settings and continue their history

- Human decision owner: Project maintainer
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
