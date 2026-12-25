---
title: Finance connector discovery
status: Proposed
---

# AD-0048 · Inspect Finance metadata before planning company changes

- Human decision owner: Project maintainer
- Delivery status: Read-only sandbox metadata
- Dependencies: [AD-0047](AD-0047-entity-intent.md)

## First Implementation Slice

Use the existing Studio sandbox connection and discovery read grants.
Ask the user for the Finance hostname and show the active Studio account
and environment before inspecting metadata. A matching display name does
not prove that a dataset belongs to a Power Platform environment.

Use a single owned connected Finance connection. Pin the session, target,
contract and connector response identities. Resolve only the fixed dataset
and table lists for GetItems. Never pass a proposal, address, process text,
arbitrary descriptor or company data to the service. Discard unrelated
metadata and connection identifiers. Keep the result in the open panel.

This tells the designer which setup tables appeared in a connector list.
It cannot establish company existence, read or write permissions, ownership
of the ERP instance or deployment readiness. No provisioning gate changes.

## Validation

Test wrong accounts, targets, ambiguous connections, partial lists, changed
metadata, unknown tables and a real read-only sandbox. Verify the fixed
requests and make stale results disappear when the selection changes.
