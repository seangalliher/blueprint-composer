---
title: Link company setup requirements to adopted process steps
status: Accepted
---

# AD-0044 · Link company setup requirements to adopted process steps

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 3e93c227ab46163b7097a5465f87995142c48f1e
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local mapping implemented. ERP verification remains open.
- Dependencies: [#117](https://github.com/seangalliher/blueprint-composer/issues/117) and [#122](https://github.com/seangalliher/blueprint-composer/issues/122)

## First Implementation Slice

Keep owner-defined requirements in the versioned company design. Each connects an adopted
process, local blueprint ID and revision, and step ID to a named core setting and rationale.
The same setting can support many processes. Keep the step label for historical review.
An independent company can describe these requirements before selecting an ERP.
A Dynamics plan resolves the links against its existing setup checklist.

## Consequences

A changed revision, removed step or different company requires an explicit new mapping.
Show the old rationale and allow removal before saving. Reject invalid or duplicate links
inside the existing optimistic transaction. Older designs have no manual links.
Keep suggested invoice links separate. Neither kind verifies the ERP, changes a shared
blueprint or authorizes deployment. Portable templates require explicit rebinding.

## Portable requirements

Export a single process's current requirements as composer.requirements.v1. Only the
template name and version, step labels and kinds, settings and reasons travel. Review
free text before sharing. Omit internal identifiers, configuration values, evidence,
connections, owner decisions and company metadata. No remote lookup occurs.

Suggest a destination only for a unique match by label and kind. Review every row,
including missing, ambiguous and occupied destinations. Allow explicit same-kind
remapping or skipping. Adding links to the draft is atomic and preserves existing
requirements. Keep the template name, version and source step label for attribution.
Local edits and deployment decisions remain the receiving company's responsibility.

## Validation

The company store rejects invalid revisions, foreign process IDs and duplicate links.
The quality hold fixture checks reverse lookup and outdated links. The Edge walkthrough
saves and reopens separate company requirements and verifies pack changes and removal.
