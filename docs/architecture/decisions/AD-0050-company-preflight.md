---
title: Company preflight and local Finance receipts
status: Proposed
---

# AD-0050 · Check a proposed company and retain scoped Finance evidence

- Human decision owner: Project maintainer
- Delivery status: Read-only Finance preflight
- Dependencies: [AD-0049](AD-0049-ledger-check.md)

## First Implementation Slice

Use the existing separate Studio validate, draft, activate-once and disable
steps for a saved new-company design. Only query the exact proposed code in
legal entities and ledgers and the named currency, calendar definition and
chart. Resolve projected fields from connector metadata before authoring.
Exclude the profile and address. Reject ambiguous or incomplete results.
No visible record is not proof of absence. The check never grants permission
to create an entity, reuse a reference or unblock dependent workflows.

After confirmed deactivation keep a private local receipt with the reviewed
scope, workflow, run, revision, check time and comparison flags. Do not store
tokens, service payloads or raw rows. Only display evidence for the exact
company, version, dependencies and environment. A receipt is historical.
No client route may submit a result for storage.

## Validation

Exercise existing and proposed companies, missing and conflicting evidence,
read-only definitions, isolation across revisions, restart, download and
loss of the original HTTP acknowledgement. Verify a live run only with
specific sandbox authorization.
