---
title: Reuse Finance decisions without exporting source settings
status: Accepted
---

# AD-0087 · Separate private Finance variants from reusable rules

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 096ba7b90cf92195a0d86818536c09733e5fa580
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Later records add storage for these rules: AD-0094 and AD-0096.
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

## Progressively review bindings (#138)

Show valid provisional answers as they are entered. Keep the complete patch
unavailable while any binding is unresolved. An excluded value stays local
and requires a reason. Display the source kind and setting scope locally.
A branch profile applies only to the downloaded child. Retain the imported
contract for the current draft. Keep impact checks and copying gated on the
complete review. Preview answers convey no evidence or authorization.
