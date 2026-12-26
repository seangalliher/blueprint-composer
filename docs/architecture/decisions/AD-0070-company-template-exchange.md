---
title: Exchange a company template as linked public designs
status: Proposed
---

# AD-0070 · Move a company template between workspaces

- Human decision owner: Project maintainer
- Delivery status: Proposed for #117 and #129
- Dependencies: AD-0069 and the public process pack import boundary

## First Implementation Slice

A template file wraps ordered public process packs with a required flag per
design. Use the same export projection, rights, credits, source history and
collection validation as single designs. Require current shared references
and human review of the actual file before download. Exclude corporate
identifiers, local adoptions, original evidence, connections and runtime
bindings. A person still needs to check the visible design text for private
information. Do not export restricted designs or silently omit a process.

Preview without importing. Validate the entire file again on the server.
Allocate fresh local identifiers and require a local owner. Prepare all
imports before opening a single SQLite transaction. Roll back every draft
and allocation on failure. Reject name collisions. An import creates one
local template, never an environment or adoption. Company configuration,
leadership objectives and live operational records remain separate.

## Validation

Round-trip an industry example into an empty workspace. Check required and
optional roles, collection assets and credit history, duplicate and invalid
members, failure rollback, restart, and the absence of deployment links.
