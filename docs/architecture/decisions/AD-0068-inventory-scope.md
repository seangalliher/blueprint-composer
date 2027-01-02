---
title: Keep workflow inventory tied to the displayed Studio account
status: Accepted
---

# AD-0068 · Check the account when reading workflows

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob c9b5503c0c1e18beae02a8718d65ea319475e78a
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #5 and #115
- Dependencies: Studio connection identity, exclusive inventory read and local client

## First Implementation Slice

The same sandbox may appear under different sign-ins. When the connection
supplies a sign-in key, pass it with the expected environment in the local
inventory request. Send the key in a request header. Keep it out of URLs,
responses, exception text, saved designs and Studio tool arguments.

Check the expected key against the active connection under the inventory
lock before the tool call and again before returning any results. If the
account or tenant changes, discard the result and prompt for a fresh check.
The key is a comparison value and grants no permissions. Older clients
without a key retain the environment check alone.

## Validation

Exercise stale, malformed and changed identities, unchanged requests,
legacy clients, recovery and a target switch with an isolated fake service.
Verify an early refusal sends no workflow request and a late mismatch
returns no inventory.
