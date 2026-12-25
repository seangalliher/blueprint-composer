---
title: Keep the latest scoped Studio comparison separate from design revisions
status: Proposed
---

# AD-0063 · Keep the latest scoped Studio comparison separate from design revisions

- Human decision owner: Project maintainer
- Delivery status: Local implementation with simulated Studio validation
- Dependencies: AD-0062, existing Studio draft plans and company assignments

## Context

The last saved publishing state can outlive a change in Studio. Closing the
review should not hide a known discrepancy from a company owner.

## First Implementation Slice

After an explicit company or assigned deployment check, retain one local
comparison per company, process, environment and workflow. Bind it to the exact
saved link and blueprint. Keep only time, match status, lifecycle and revision
comparison alongside the lookup keys. Exclude remote content, reasons and
account details. Failed reads leave the dated comparison intact.

Show the result outside the company fingerprint and reusable design. A mismatch
or incomplete check disqualifies that link from published counts. A read cannot
promote a draft, authorize deployment or establish operating performance.

## Operating evidence

Use the same exact-link comparison for implementation progress, group coverage
and company target reviews. Preserve historical reports and decisions. Exclude
a contradicted workflow from current build and case coverage, including the
server-side quality comparison. An independent manual process observation still
stands on its own. An aligned comparison supplies no evidence of execution.

## Validation

Exercise fresh and stale company requests with a simulated service, reopen the
company, verify fingerprint stability and test published counts against changed
definitions, missing workflows, incomplete evidence and different targets.
