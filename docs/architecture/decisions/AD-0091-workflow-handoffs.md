---
title: Trace a local asset to a specific process workflow
status: Proposed
---

# AD-0091 · Workflow handoffs in the company model

- Human decision owner: Project maintainer
- Delivery status: Proposed for #134
- Dependencies: AD-0076, AD-0078, versioned company process links

## First Implementation Slice

Let the owner select a workflow already attached to this company's process
and say which way the work moves. An external agent can start a workflow
or be called by one. A workflow can start a Cowork task. An inline step
belongs to its workflow and has no separate asset identity.

Keep this optional relationship inside the local assignment. Reference the
position and link timestamp within the exact saved process revision. That
revision contains the unique environment and workflow identities. Display
both IDs for selection. Never copy a Studio URL or account into the asset
record, match by name or carry a position over to a later revision.
Reject incompatible asset types, obsolete blueprint links and conflicting
owner-declared trigger types. After changes require explicit review,
including a fresh choice to remove an earlier relationship.

Show direction in the asset detail and company model. Keep owner statements
separate from definition observations and actual execution. This gives no
new service access, deployment behavior or export fields.

## Validation

Test identical names, opposite directions, invalid references, moved
revisions, reopening a workspace and removal. Keep a second company's
association independent. Verify saved labels never establish actual use.
