---
title: Map existing Studio workflows to company processes
status: Proposed
---

# AD-0076 · Map workflows from either direction

- Human decision owner: Project maintainer
- Delivery status: Proposed for #133
- Dependencies: AD-0068, versioned process catalog and company directory

## First Implementation Slice

Offer the same explicit read-only Studio discovery from process registration
and from the portfolio inventory. A person chooses an environment-scoped
workflow ID and confirms the receiving process, company context and outcome.
Keep the inventory and session checks transient. Reuse the existing process
link and optimistic version check. A link is a user assertion about business
purpose. It grants no publishing rights or verification status.

Support many processes using the same workflow. Never merge by name. Do
not infer a Cowork task, owner, blueprint match or business impact from
the workflow title. Unlinking changes only the local process record.

For a user-linked workflow, let the process owner declare the relevant
step, trigger and invoked components independently. Scope these notes to the
specific process link and blueprint revision. Preserve them with the local
process history. Exclude links from portable blueprints. Never execute notes
or treat them as Studio observations. Require goal review after a revision.

## Workflow purpose and operating evidence

Use the model's existing revision checks for company, process and design.
Show separate objectives even when names repeat. Scope case history by
company, process, blueprint and Studio environment plus workflow ID. Link a
review only through the current model revision and result ID. An owner link
can show reported cases as context but cannot establish service verification
or causation. Keep simulated and other workflows' samples outside the
workflow-specific operating view. Reuse the process scorecard for the
broader evidence.

## Validation

Exercise duplicate names, preview and standard URLs, duplicate prevention,
a changed account, partial results, an invalid ID and a second company
using the same workflow. Verify the only mutation is the selected local
process save. Verify sample mode stays disconnected.
