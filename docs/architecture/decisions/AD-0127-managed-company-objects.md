---
title: Manage the full lifecycle of company model objects
status: Proposed
---

# AD-0127 · Manage the full lifecycle of company model objects

- Human decision owner: Sean Galliher, project owner
- Direction given on 2027-01-02 by the project owner. Formal acceptance of this written revision is pending.
- Amends [AD-0123](AD-0123-finance-company-starter.md) and applies the model in [AD-0124](AD-0124-company-composer-vision.md) to existing and new objects.
- Delivery status: In progress. The first implementation is initial ledger setup in #168.
- Dependencies: AD-0003, AD-0114, AD-0123 and AD-0124.

## Decision

Once a company is managed by Company Composer, Composer has full configuration responsibility for the company. Once an object is part of that managed model, Composer has the same control over its lifecycle, whoever created it. The owner should be able to make every supported change from the model. This includes Dynamics 365 configuration, processes, policies, workflows, applications, agents, skills and their bindings. A user who adopts an existing workflow should be able to update that same workflow. Creating a replacement just to gain control can break callers and lose operational history.

Manage includes creating, configuring, updating, testing, deploying, activating, disabling, replacing, retiring and explicitly removing objects as needed. An unchanged target is reused. Leaving a definition out of a blueprint or removing a reference does not delete the deployed object. Ending management preserves the target and its history unless an explicit removal was reviewed.

## Scope and execution

- Creating or adopting an object into a managed company establishes its management scope. A discovery result, library preview or link to an external dependency alone does not adopt it. Make this distinction visible in the model. A draft can be managed before deployment. Resolve its private target binding before touching a service.
- Use the stable object identity, company or shared owner, tenant, environment and revision. Reuse one binding for a shared object. Show every affected company, caller, dependency and control before applying a shared change. If ownership or impact is uncertain, resolve it first. A company-specific override stays local.
- The model defines what to manage. The connected principal and service enforce permissions. No tenant role grants, impersonation or permission changes follow automatically. Respect platform restrictions, business controls and the app's review and confirmation steps. Keep reviewed intent, simulated results and measured outcomes separate.
- Plan from fresh observations. Show current and desired values, dependency order, impact, unsupported actions and recovery options. Apply the reviewed change to the same object. Recheck scope and conflicts before each write. Invalidate stale approvals. Record results and independently verify them. Reconcile partial or uncertain results before attempting another change.
- Manage configuration through the appropriate supported interface. A configuration decision does not implicitly authorize business transactions, messages, production access, public contributions or changes in another environment.

## First Implementation Slice · Initial Finance configuration

An existing row alone cannot disqualify an object. This supersedes the blanket ban on changing existing ledgers in the original AD-0123. In a newly created managed company, the Ledger form may expose an empty row before the first save. Treat a single verified row with all four initial settings empty as eligible for first configuration. An explicit review can cover a missing row becoming empty when that form opens. No assumption about who created the row is necessary.

Bind the review to the exact company creation receipt, current identity, revision, target, observed starting state and four proposed values. Verify shared references. Reserve once before opening the form. Recheck identity and empty state after opening and before saving. Stop on ambiguity or unexpected changes. A matching ledger needs no write. Changing populated fields needs a separate update plan that accounts for dependencies, posting history and platform restrictions. Initial setup cannot overwrite them.

## Validation and rejection conditions

Verify creation and adoption, in-place updates, reuse, drift, retirement and restart against the original identities. Include a shared object with two consumers and a discovered item that remains unmanaged. Reject cross-company changes, stale approvals, unknown ownership, unsupported operations and retries after uncertain writes. A successful ledger inspection or form save cannot establish transaction readiness. Verify each adapter and operation independently before claiming support.
