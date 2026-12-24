---
title: Link company setup requirements to adopted process steps
status: Proposed
---

# AD-0044 · Link company setup requirements to adopted process steps

- Human decision owner: Project maintainer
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
blueprint or authorizes deployment. A future portable template needs explicit rebinding.

## Validation

The company store rejects invalid revisions, foreign process IDs and duplicate links.
The quality hold fixture checks reverse lookup and outdated links. The Edge walkthrough
saves and reopens separate company requirements and verifies pack changes and removal.
