---
title: Compare adopted invoice routing with linked requirements
status: Accepted
---

# AD-0053 · Respect the company price requirement

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 1988b92ee924ec8c1cda80c97a8a4310b9083918
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: A tailored process cannot use the policy switch yet. This limit covers the first slice, not the direction in AD-0124.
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

## Changing an undeployed company draft

Offer a deliberate local switch for an explicitly linked, saved percentage.
Require the exact company snapshot, the adopted process and the desired
percentage. Rebuild the source and target through the existing verified
invoice mappings. Reject local step changes, template adoptions, existing
draft jobs, workflow links, another adoption of the target, ambiguous
policies and stale requirements. Prohibit replacing a company blueprint
that other processes reference.

Create revisions in one local transaction. Keep company, process and
blueprint identifiers, original snapshots and the human assignments.
Record the old and new shared source references in the process revision.
Rebind requirements by stable step ID and kind. Preserve the original
reason and attribution. Save a fresh unreviewed company design and require
new verification. No connected write is part of this action.

## Validation

Use synthetic companies and a simulated Studio connection. Include a policy
change between validation and creation, missing and stale links, independent
designs and recovery after selecting a matching policy. Keep tenant data,
policy prose and company names outside the generated workflow.
