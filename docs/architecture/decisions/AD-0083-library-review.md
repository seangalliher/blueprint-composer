---
title: Review public blueprint revisions using the Composer importer
status: Accepted
---

# AD-0083 · Check community contributions before publication

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 72995e5afc39c07b8eec8425f6492a53becb08f0
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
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

## Keep release history reviewable

Store an append-only CHANGELOG.md in the library. A new entry names the
design folder and explains the effect on users. Include companion files
in change detection so replacing a skill or removing an app plan cannot
bypass review by leaving the process revision alone. Use the validated
tree and full Git commit IDs to produce the review summary. Print only
approved relative paths, content hashes and fixed messages. Never copy
contributor prose, JSON values or unvalidated Git paths into Actions.

The base commit identifies the reviewed starting point. A green check
alone cannot establish that a deployment worked. Before recovery, match
the revision to successful publication evidence and check the complete
design folder with its companion files. Restoration must go through
review. Never rewrite main, roll back deployments automatically or infer
a release from the temporary pull request merge commit.

## Validation

Exercise a real public pack and synthetic mutations. Check duplicate
fields, credit loss, private content, mismatched assets, stale revision,
example errors and approval bypass. Verify a pull request without
publishing or exposing secrets.
