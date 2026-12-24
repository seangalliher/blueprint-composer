---
title: The Infinite Company Factory
description: How to connect a business goal to an implementation and learn from the results.
---

# The Infinite Company Factory

Blueprint Composer is an open-source design tool for people who know how their
company works. Its first implementation path is Dynamics 365 Finance and
Supply Chain Management with Copilot Studio. A company can also model its
processes without an ERP connection.

## What you compose

The **company model** shows how a particular company works. A **blueprint**
describes a design you can reuse. For example, two companies can start with
the same invoice blueprint and assign different people to review exceptions.
A **workflow** runs the steps you have configured in a specific environment.

Open **Company model** and choose **Browse model** to find a process by
business area and see who and what it depends on. You can also start directly
with an SOP or catalog process and add company goals later.

## Try the invoice example

Start with a question. Can we pay more suppliers on time while keeping
independent review of disputed invoices?

1. **Design.** Adopt the invoice exception blueprint for a company. In
   **Company model**, set the finance director's target for invoices paid on
   time from 90% to 98% over the next quarter. Link the result to supplier
   settlements and the invoice process. These numbers are illustrative.
2. **Examine the work.** Open the process map. Who checks price differences?
   Who can approve a correction? The agent can explain a discrepancy. A
   controller owns the exception. Record authority and escalation in Strategy.
   Describing a limit in Composer does not enforce it in another system.
3. **Check implementation.** Use **Review workflows**. Check the target
   environment, version and connection permissions. The existing
   [invoice pilot](invoice-pilot.md) has a narrower scope than the model.
   A workflow link alone cannot tell you whether it ran successfully.
4. **Review results.** Use **View outcomes**. Compare review time, rework
   and cost per case. Separately measure the proportion paid on time using
   actual payment and due dates. Check for changes in invoice mix and volume.
   If late payment persists, investigate the next delay before adding more
   automation.

## What the community can contribute

Share reusable process designs through the [blueprint library](https://github.com/seangalliher/process-blueprints).
Keep company records, credentials, tenant identifiers and operating evidence
in the local workspace. Use synthetic examples in public issues and fixtures.
Preserve upstream attribution and the license of each asset.

For a new integration, document the business task, required permissions,
supported product versions and a reproducible fixture. Show how to preview
the change, verify it, recover from partial failure and detect a stale target.
Identify every manual step. Mark unsupported operations explicitly. Include a
test for a user changing the selected company before confirming a change.

## Implementation direction

The following is the intended experience. See the [Alpha matrix](alpha-preview.md)
for current capabilities.

| Question | Evidence the design should expose |
| --- | --- |
| What are we changing? | Company, process, blueprint revision, owner and reason |
| Where will it run? | Confirmed environment and separate optional legal entity mapping |
| What can Composer apply? | Each asset marked supported, manual or blocked, with a reason |
| What happened? | A receipt and read-back for each applied revision, including failures |
| Did it help? | Observations with dates, source, cost and business outcome compared with baseline |

Track [environment selection](https://github.com/seangalliher/blueprint-composer/issues/115),
[shared implementation plans](https://github.com/seangalliher/blueprint-composer/issues/117)
and [measured outcomes](https://github.com/seangalliher/blueprint-composer/issues/118).
A reviewed improvement can be proposed for the local design or sanitized
and contributed back to the shared library.
