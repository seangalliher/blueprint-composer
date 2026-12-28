---
title: Review public blueprint revisions using the Composer importer
status: Proposed
---

# AD-0083 · Check community contributions before publication

- Human decision owner: Project maintainer
- Delivery status: Proposed for #142
- Dependencies: AD-0029 and AD-0079

## First Implementation Slice

Run a pinned public Composer validator in the library pull request workflow
without access to the website repository or deployment environment. Use a
read-only token for checkout and discard credentials. Read the candidate and
base as Git blobs. Do not execute submitted files, follow links or echo
submitted content. Use the same pack decoder as the app. Check revision
continuity, credit, public scope, collection consistency and examples.
Preserve existing approval routes and block newly reachable actions that
would bypass review. Keep merge, adoption and deployment separate.

Automated checks cannot decide ownership, infer the meaning of a label,
identify every private fact or prove an external workflow runs. Require
human review of these points. A deliberate breaking change needs a new
design or explicit maintainer intervention.

## Review a new variant against its actual parent

A new folder is not sufficient evidence of independent authorship. When
a submission reuses a published blueprint or process identifier, require
an explicit parent reference. Resolve it against the base commit's exact
Git blobs. A collection variant must reference the complete collection.
Keep its pack identity distinct, advance its revision, compare inherited
attribution including the source hashes and change descriptions, and
check approval routes against that parent. New folders in the same pull
request cannot establish one another as trusted sources.

Later edits to an accepted variant retain its parent reference and
inherited credit. The original folder can advance independently. The
validator cannot recognize an uncredited rewrite with entirely new IDs.
Review meaning, rights and omissions separately.

## Demonstrate a proposed change

Use fixed synthetic deliveries in the preview and the exported review
brief. Compare a first-receipt assumption with a total of distinct,
confirmed receipts for the same order line. Unknown, duplicate or reversed
evidence requires investigation. Pass that result through the existing
prevention replay using the pinned public starter. Show what happens if
Accounts payable rejects a complete delivery. Keep the example separate
from the owner's actual evidence. The proposal expects a verified total
and does not implement an ERP aggregation or verify a live control.

## Validation

Exercise a real public pack and synthetic mutations. Check duplicate
fields, credit loss, private content, mismatched assets, stale revision,
example errors and approval bypass. Verify a pull request without
publishing or exposing secrets.
