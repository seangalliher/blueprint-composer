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
