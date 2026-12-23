---
title: Unified Blueprint Composer collections
status: Proposed
---

# AD-0029 · Unified Blueprint Composer collections

- Human decision owner: Project maintainer
- Delivery status: In progress
- Dependencies: AD-0027, AD-0028

## First Implementation Slice

One portfolio manages company profiles and processes. A company can operate without an ERP identifier. A reusable company design describes roles and capabilities. Environment bindings remain local. Dynamics 365 is an optional implementation choice.

Use a versioned process pack extension for one business process, its native workflow graph and an exact-version dependency graph of declarative assets. Preserve the existing atomic import, attribution and sanitization boundaries. Rebase step references on copy. Keep company adoptions private and allow a shared collection to be forked without changing its source. Reject unknown, incomplete and cyclic designs. Render an allowlisted app preview from synthetic data only. Imported data cannot execute code, provision a company or publish an app. Older clients reject an unknown extension instead of silently stripping dependencies.

This avoids separate installers and divergent copies of the workflow. The tradeoff is that the first collection format supports one process at a time. Multi-process distribution, connected app deployment and additional ERP adapters require separate decisions.

## Validation

Exercise the sample through the library and persistent store. Confirm a file can move between workspaces, step mappings survive rebasing, the app preview uses synthetic quantities and company adoption needs no ERP identity. Reject cycles, missing assets, invalid bindings and executable properties.
