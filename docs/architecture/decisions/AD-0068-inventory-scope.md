---
title: Keep workflow inventory tied to the displayed Studio account
status: Proposed
---

# AD-0068 · Check the account when reading workflows

- Human decision owner: Project maintainer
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
