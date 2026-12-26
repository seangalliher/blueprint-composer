---
title: Compare a proposed company with private Finance exports
status: Proposed
---

# AD-0080 · Post-setup review of a proposed company

- Human decision owner: Project maintainer
- Delivery status: Local comparison proposed for #122
- Dependencies: AD-0045, AD-0047 and AD-0049

## First Implementation Slice

An administrator may set up a company outside Composer. Preserve the
saved proposal while the owner checks the result. Use the two narrow
Finance projections for the company and ledger. Confirm the host mapping
separately. Require one matching business key in each file and the same
exact host. Show expected and observed values for the four existing
comparison fields. Never infer successful creation from an empty result
or from these files alone.

Read the files only in the client. Recheck the current saved proposal with
the local service before showing the result. Clear it when inputs change
or the view closes. Never promote it to a connected check, lift a preflight
block, change the implementation path or copy private data to a template.

## Validation

Exercise conflicts, a changed local revision, wrong company, wrong host,
empty and multiple records, unexpected fields and malformed input. Check
that the revised design and manual comparison stay independent. A connected
read and authorized provisioning remain separate work.
