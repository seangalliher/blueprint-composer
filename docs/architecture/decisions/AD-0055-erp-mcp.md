---
title: Separate Finance sandbox discovery from Studio
status: Proposed
---

# AD-0055 · Check visibility of a proposed company code

- Human decision owner: Project maintainer
- Delivery status: Experimental, simulated integration only
- Dependencies: Saved company revision and dedicated delegated ERP MCP registration

## First Implementation Slice

A local administrator supplies a sandbox host mapping. Review the mapping before
sign-in and the returned identity before a single fixed LegalEntities lookup.
Require a fresh match to the saved revision and registration at each boundary.
Keep credentials in memory for one short session. Do not expose a generic tool
proxy. A missing row can reflect restricted visibility. Neither result establishes
permission, provisioning readiness or correctness of the supplied host mapping.

## Validation

Simulate registration changes, identity mismatch, cancellation, stale designs,
unsupported contracts, matching and empty responses. Require separate sandbox
validation before claiming live support or proposing any company writes.

## Isolated prerequisite tests (#168)

In a source-only test process, allow an operator to opt in to one short Finance
sign-in for repeated prerequisite checks. This is separate from installed
Composer. Bind the account in memory to one sandbox mapping and one saved
preflight revision for at most 15 minutes or the token lifetime, whichever
ends first. No refresh, persisted credentials, automatic retries or sharing
between processes. Cancel, shutdown and scope changes end reuse.

Each check still needs its own connection review, account review and single-use
confirmation. Only the fixed five-key prerequisite reader is available through
this test session. No creation, inspection, invoice checks or deployment.
This diagnoses the reader. It cannot supply the installed release evidence
required by AD-0124. Verify isolation and expiry with synthetic identities.
