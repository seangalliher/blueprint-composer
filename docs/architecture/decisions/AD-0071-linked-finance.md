---
title: Link reusable finance definitions to process templates
status: Accepted
---

# AD-0071 · Finance choices in a company template

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob bba07368b81d3b5402a48d93a87711835e54afcd
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: The finance template carries four shared definitions. This limit covers the first slice, not the direction in AD-0124. AD-0123 describes the wider foundation.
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
