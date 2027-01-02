---
title: Preserve Studio target restrictions across partial status reads
status: Accepted
---

# AD-0062 · Preserve Studio target restrictions across partial status reads

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob bc9c26e19286a4c47229f853175692ee5d417649
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Simulated connector coverage
- Dependencies: [AD-0014](AD-0014-copilot-studio-mcp-transport.md)

## Context

The environment directory and selected target status can return different subsets of metadata.
A missing maker field on a later response must not erase a known denial. A connection
can still be useful for reading inventory and cleaning up a supervised test.

## First Implementation Slice

Keep restrictions in memory for one sign-in and selected environment. A reported
default environment or denied author access from either response takes precedence
until fresh selection. Forget selection metadata on an account or tenant change.
Do not infer permission from the absence of a restriction or reuse a positive
directory result as a live grant.

At the session queue boundary apply a connection-level veto to durable operations
before any caller reservation. Preserve existing policy checks, approval requirements
and the uncertain-write latch. Permit already authorized deactivation for cleanup.
Add no grants. Readiness for service reads stays distinct from permission to create.

## Consequences

After an administrator restores access, select the environment again. A status
check cannot prove the tenant permits a specific action. The provider still
decides. The change covers the Composer Studio connector, not the separate
browser adapter.

## Validation

Simulate a partial status response and a conflicting directory, a denial
during preparation, a change of tenant and an administrator restoring access.
Verify the connection refuses creation and publication before reserving a
write, preserves authorized cleanup, and permits rechecking the same target.
Use the deployment walkthrough to check recovery at both viewport widths.
