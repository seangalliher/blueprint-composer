---
title: Private legal entity proposals
status: Accepted
---

# AD-0047 · Prepare a company for Finance discovery

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob f5eb8cbdd17b3010c01d9484d429bd3e4442dc9e
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local preparation and a manual read-only handoff
- Dependencies: Company design history, [AD-0045](AD-0045-ledger-comparison.md) and [AD-0046](AD-0046-company-templates.md)

## First Implementation Slice

Keep the proposed legal name, language, Finance time zone, localization
and primary address in the private new-company design. The profile belongs
to one legal entity, environment and country. Reset it on a target change.
A new profile can be saved incomplete. Keep historical plans readable.

Offer an explicit private download only from a saved, complete profile
with no conflicting local mapping. Include the selected design revision,
target, proposed business values and intended ledger references. Use
a strict field list. Exclude generated IDs, contacts, tax and bank data,
process documents, environment credentials, execution commands and live
workflow links. A proposal can contain sensitive business addresses.
Do not include profiles in portable finance or process templates.

The discovery prompt is fixed text. The user can give it to an authorized
ERP client with the private proposal. It requests read-only checks.
The file is neither authorization nor a verified receipt. A future
connector must independently check metadata, principal, target, duplicate
records and shared baselines and obtain explicit consent before writes.

## Validation

Exercise partial drafts, owner review, scope changes, duplicate mappings,
versioned export, excluded fields, new versus existing companies and
reopening. A standalone company must never need a Finance profile.
