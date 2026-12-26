---
title: Carry step prerequisites with a company template
status: Proposed
---

# AD-0072 · Review process requirements across company workspaces

- Human decision owner: Project maintainer
- Delivery status: Proposed for #117 and #122
- Dependencies: AD-0070, AD-0071 and the local requirement review

## First Implementation Slice

Each member of a company template may include a named version of a
requirements file. The file contains step labels, types, setting keys and
rationale. It excludes step identifiers, private company values and evidence.
Check for a unique step with matching label and type, and reject duplicate
links. Validate both when authoring and at the portable file boundary.
Reject a revision with invalid links until the author removes or replaces
the affected requirements in a separate copy. Retain the existing templates.

Resolve suggestions only for adopted members, using company, source process,
template and pinned source versions. Review the suggested links against the
actual local design, including any later changes. Existing links win. Add
links only on explicit review, preserving the existing limit, source credit
and local save boundary. No execution or remote configuration is implied.

## Validation

Exercise the industry starters, altered steps, duplicate links, exclusions,
cross-workspace import, revision and adoption. Verify local review and
duplicate refusal using the Windows browser walkthrough.
