---
title: Reuse Finance decisions without exporting source settings
status: Proposed
---

# AD-0087 · Separate private Finance variants from reusable rules

- Human decision owner: Project maintainer
- Delivery status: Proposed for #138
- Dependencies: AD-0082 and the local company design review

## First Implementation Slice

A private JSON file records four scoped decisions. Keep only explicitly
retained or entered settings. Bind the target from the open company design
at review time. Never copy an environment, entity code, evidence, approval
or process from a file. Require explicit local mapping of shared references
and the target values before copying. An owner decision blocks transfer.
Exclusion leaves the target unchanged. Check the resulting four fields and
show affected target requirements before editing the unsaved design.

A separate portable file holds only a closed set of rules and anonymous
revision ancestry. Convert retained values into requests for local values.
Keep shared reference requests unresolved. No free text, bindings, literal
values, source snapshot, identifiers from the company model or permissions.
Generate random revision tokens unrelated to any system identifier.
Treat ancestry as self-reported and reject duplicate or excessive histories.
Opening a file previews the rules. Editing and downloading forks a revision.
No change to company storage, connected operations or public publication.
These are four-field setup rules, separate from complete company packages.

## Validation

Test private and portable round trips, ancestry, malicious extra fields,
duplicate keys, unsupported mappings, partial and invalid settings, stale
ownership, two destinations and cancellation. Verify local review through
the installed company-design walkthrough. No deployment claims.
