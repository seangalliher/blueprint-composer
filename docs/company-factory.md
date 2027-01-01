---
title: The Infinite Company Factory
description: How to connect a business goal to an implementation and learn from the results.
---

# The Infinite Company Factory

Company Composer is an open-source design tool for people who know how their
company works. Its first implementation path is Dynamics 365 Finance and
Supply Chain Management with Copilot Studio. A company can also model its
processes without an ERP connection.

[Accepted architecture and both feedback loops](architecture/decisions/AD-0124-company-composer-vision.md) · [Vision review](implementation/vision-review.md) · [Alpha deployment gate](https://github.com/seangalliher/blueprint-composer/issues/168)

## How people and agents can share a business vocabulary

When a supplier bills for ten pumps and receiving records eight, an agent
can explain the discrepancy. Who can release the hold? Which outcome should
improve? The **business ontology** defines the terms and relationships
needed to answer those questions consistently across company blueprints.
The company model supplies the local design. Operating evidence shows what
actually happened.

[AD-0122](architecture/decisions/AD-0122-business-ontology.md) defines the shared vocabulary (#157), traceable answers (#158), optional Microsoft Fabric IQ export (#159) and private mapping comparisons (#160). The offline examples work independently of Fabric. Connected import verification is pending. Live synchronization is outside the Alpha.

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

## Keep the core lean as automation grows

In this design, Dynamics 365 records the receipt, invoice, posting and
financial controls. A Copilot Studio workflow can gather evidence, ask an
agent to explain an exception and route it to a person. The business owns
the rule. Record where each rule is enforced, who can change it and which
version of the underlying setup a workflow depends on. Moving a decision
into a workflow must never weaken an ERP control.

## How one implementation helps the next

Consider a supplier who delivers eight units on Monday and two on Tuesday.
A workflow that checks only Monday's receipt will keep reporting a shortage
even after the second delivery. Two companies can learn from that mistake
without using the same chart of accounts or approval limits.

[Replay the six synthetic cases](implementation/receipt-replay.md) to see
which discrepancy disappears and which decisions stay with the reviewer.

1. **Optimize locally.** Compare all eligible receipts for the order line
   in the same unit, accounting for reversals. Hold ambiguous matches for
   investigation. Test eight plus two, a reversed second receipt and a
   duplicate reference. Keep the controller's decision. Compare review
   time and reopened cases against a baseline.
2. **Share the lesson.** Propose the general matching rule, synthetic
   examples, expected outcomes and limitations in a GitHub pull request.
   Leave local approvals, business records, results and environment
   bindings with the company.
3. **Reuse independently.** A second owner reviews the change against
   their version. They might keep a separate quantity tolerance and
   require a local controller. Rehearse both the shared cases and their
   local exceptions before approving a new deployment.
4. **Feed back the next improvement.** If a unit conversion changes the
   result, contribute a synthetic failing case and a proposed revision.
   Each company decides when to adopt it.

This is a design example. [The community feedback loop](https://github.com/seangalliher/blueprint-composer/issues/142)
tracks the remaining work to guide these steps in Composer. The
[Alpha walkthrough](alpha-preview.md) identifies the supported rehearsals.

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

## How would a tour of a company work?

Follow one short delivery from the receiving dock to the person who
decides what happens to the invoice. Trace the decision to a business
goal, then compare a proposed change with the current process.
The [3D company tour roadmap](implementation/spatial-company.md) describes
an optional view of the same company model. It is a design proposal for
a later release. The initial Alpha stays focused on creating a blueprint
from a procedure or catalog process and reviewing a Studio workflow.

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
[measured outcomes](https://github.com/seangalliher/blueprint-composer/issues/118),
[configuration capture](implementation/company-capture.md) and
[enterprise history](implementation/model-history.md).
A reviewed improvement can be proposed for the local design or sanitized
and contributed back to the shared library.
