---
title: Compare adopted invoice routing with linked requirements
status: Proposed
---

# AD-0053 · Respect the company price requirement

- Human decision owner: Project maintainer
- Delivery status: Supplied-data invoice policies and Studio MCP draft authoring
- Dependencies: [AD-0052](AD-0052-invoice-simulation.md)

## First Implementation Slice

Use the adopted source identity to show the intended 1% or 2% invoice
variant. The existing compiler still checks the actual process and steps.
Show differences from the proposed company percentage and let the designer
inspect representative cases. Require alignment only for an explicitly
linked invoice tolerance in a Dynamics company design. An unrelated
company setting cannot decide which alternatives a designer can try.

A missing, ambiguous, different or outdated linked policy needs review.
Keep local draft edits possible. Check again on the server at validation,
at create and immediately before the Studio MCP write. Never substitute a
different workflow implicitly. Keep existing readback available to
investigate differences. A matching percentage cannot establish ERP
configuration, publication or conformance with the $100 line limit.

## Validation

Use synthetic companies and a simulated Studio connection. Include a policy
change between validation and creation, missing and stale links, independent
designs and recovery after selecting a matching policy. Keep tenant data,
policy prose and company names outside the generated workflow.
