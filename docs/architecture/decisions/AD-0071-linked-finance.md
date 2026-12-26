---
title: Link reusable finance definitions to process templates
status: Proposed
---

# AD-0071 · Finance choices in a company template

- Human decision owner: Project maintainer
- Delivery status: Proposed for #117 and #122
- Dependencies: AD-0069, AD-0070, the strict finance template and local company drafts

## First Implementation Slice

An optional finance template carries only the named, versioned chart of
accounts, fiscal calendar, dimensions and account structures. Review the four
values before saving a separate linked copy of an existing template. Retain
the parent ID locally and preserve the definitions on process revision.
Allow a separate copy without finance for independent organizations.
Keep process-only files compatible and reject unknown fields on intake.

Adoption records which immutable template supplied each process. Resolve
finance suggestions from these adoption links per company. Present competing
sets separately. No automatic preference, adoption of configuration, evidence
transfer or external write. A user compares values and explicitly applies a
set to an eligible Dynamics 365 draft before saving through existing checks.
Never include addresses, company ledger, legal entity, environment, owner,
currency or verification details in the finance portion of the shared file.

## Validation

Check local revision, independent and ERP companies, competing profiles,
cross-workspace transfer, restricted fields, rollback and explicit draft
comparison in the desktop browser walkthrough.
