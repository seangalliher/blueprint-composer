---
title: Plan process grouping without execution authority
status: Proposed
---

# AD-0033 · Process agent references

- Human decision owner: Project maintainer
- Delivery status: Offline contract review for #10

- Dependencies: AD-0014, exact environment and asset identity, read-only service discovery

## First Implementation Slice

A process agent can describe a business outcome and reference existing
workflows or agents. A reference must never authorize an invocation. Inline
agents belong to their workflows and do not have standalone asset identities.

Start with a local preview built from a reviewed goal, an ordered list of
steps and verified asset references in one sandbox. Pin the environment,
process and blueprint revisions, step mapping, asset identities and revisions.
Recompute the scope after fresh reads. Discard approval when anything changes
or the review expires. Require a new explicit confirmation for each operation.

The observed Studio contract allows implicit publication on legacy creation.
Always set publish to false. Omit account configuration, authentication
changes, Work IQ, execution and sharing. Do not infer a write grant from a
successful read. Read the process-operations guide and action schemas in the
selected environment before preparing a definition.

This slice provides no write grant or service adapter. The future adapter
must persist intent before sending a request, consume authorization once and
reconcile unknown outcomes by readback before retrying. Verify the saved
asset list against the preview. Keep operational inspection separate from
business outcome verification under AD-0007.

## Offline confirmation

Pin the local company identifier alongside the process and blueprint revisions.
Keep the company identifier and sign-in key out of the Studio payload. The
in-memory review expires after three minutes. Consume it on the first attempt,
including a refusal or a mismatch. A successful local confirmation returns
only an unpublished draft. A service adapter still needs fresh server evidence,
a separate policy grant and durable reconciliation.

## Validation

Use synthetic references to verify that the preview matches the discovered
creation schema. Reject ambiguous mappings, stale revisions, mixed environments
and any publish flag supplied by the caller. Before live authoring, test
one-time confirmation, failure recovery and readback in an authorized sandbox.
