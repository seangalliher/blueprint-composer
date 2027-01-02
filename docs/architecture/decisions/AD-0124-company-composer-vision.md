---
title: Company Composer and the Infinite Company Factory
status: Accepted
---

# AD-0124 · Company Composer and the Infinite Company Factory

- Human decision owner: Sean Galliher (project owner)
- Decision status: Accepted by Sean Galliher (project owner) on 2026-12-31
- Reviewed revision: commit 0c453c5447fc914e5cc9d2a9faa202501b88c7c4, file blob c2252eb085116a4f9f23fe5d7b9a47063dab5f73
- Reason: Keep the enterprise explorer, shared model, ontology and both feedback loops aligned as Company Composer evolves.
- Recorded by: an AI coding assistant following the project owner's explicit acceptance of both file revisions.
- Delivery status: In progress. See #168 for the Alpha gate.
- Dependencies: AD-0098, AD-0114, AD-0122 and AD-0123.

This is the governing product and architecture decision for [roadmap #1](https://github.com/seangalliher/blueprint-composer/issues/1). Acceptance establishes direction. Delivery requires separate evidence. This decision supersedes process-only launch scope and tool-first navigation wherever older plans conflict.

## What a company owner should be able to do

Design, simulate, build, operate and improve a company from one Business Information Model. The people who know the work should be able to answer why an agent exists, which process it serves, who remains accountable and whether the business outcome improved.

Start with a reusable blueprint, a blank design or reviewed discovery of existing systems. An SOP or a Business Process Catalog entry can supply a process. Keep source, inferred intent and observed execution distinct. A company can exist before it has an ERP binding. Independent implementations can share a design while retaining local policies and operating evidence.

## One model across the lifecycle

```text
Shared GitHub Blueprint Library
    └─ Enterprise, company and reusable component blueprints
        └─ Business Information Model
            ├─ Derived business ontology ── optional Fabric IQ exchange
            └─ Shared visualization engine
                ├─ ComposerBlueprints.com   explore, review costs, try scenarios, select
                └─ Company Composer         tailor, simulate, deploy, operate, improve
```

The public library presents reviewed examples. The desktop app adopts pinned components into private, editable company revisions. Preserve identity, version, authorship, license and dependencies during handoff. CompanyComposer.com explains the application. Keep these roles distinct. No website rollout follows from this decision.

Use a common read-only projection for the tree, hierarchy, 2D diagrams and optional 3D views. Hosts own editing, permissions, connections and deployment. A choice in any view must resolve to the same object and revision everywhere. A building represents a company, a floor a business area, a room a process, mechanical systems workflows, equipment agents or apps, and connections skills and dependencies. Detect conflicting controls before build. Compare cost, capacity, time, risk and ROI scenarios with a baseline. Keep essential actions accessible without 3D.

## Navigate the enterprise

Home resumes work and shows scoped results and exceptions. The enterprise is the root. Companies can be reached directly or through groups. Legal ownership, management, geography and operations are different relationships. A joint venture or shared service can appear in multiple views without duplicating the underlying company, evidence or totals. Single-company users can open their company directly. Filters never confer rights.

Use one explorer, a primary canvas and a contextual inspector. Keep Blueprint Library and Settings directly available. Preserve existing deep links. Support keyboard navigation, focus return, narrow layouts and search. Put actions where the user is working. Avoid a top-level destination for every capability.

- Show enterprise strategy, objectives and OKRs, capabilities, shared services and outcomes above the company level. Distinguish inherited standards from company overrides.
- In a company, expose strategy, objectives and OKRs, capabilities, business processes, people and AI agents, workflows, apps and skills, core business systems, performance and outcomes.
- Default to business area → process. Also allow lookup by object type across processes, people, AI agents, workflows, apps and skills. Jump to all uses and back without losing company, revision or selection.
- Keep lifecycle actions independent of the selected view. Different processes can be in different phases. An agent can call a workflow, and a workflow can contain inline agents or call existing agents.

### Design references

Use Revit for linked building views, Figma for canvas and contextual editing, the Dynamics AX application object tree for fast navigation, Signavio for process exploration, and ARIS and Mavim for connecting business architecture to operations. Palantir Ontology informs relationship tracing. GitHub provides the contribution and review model. Evaluate interactions against Windows design guidance and Apple Human Interface Guidelines. These are references for original design decisions. Test discoverability with functional users.

## Meaning, execution and evidence

Derive a versioned ontology from the model. Preserve typed relationships, direction, scope and provenance. Trace strategy → objectives → measurable key results → capabilities → processes → people and agent responsibilities → enabling assets → operating results → business outcomes. A relationship explains responsibility and never grants authority.

Keep design intent, simulated estimates, verified deployments and measured performance separate. Transactions stay authoritative in the system of record. Maintain snapshots, confidence, coverage and dates. Compare results against an appropriate baseline before claiming value. Leadership reviews the outcome and adjusts strategy or design.

Keep the model usable offline. Fabric IQ is optional. The current file exchange is limited to reviewed vocabulary and private comparison. Live synchronization would need a separate decision covering permissions, supported formats, conflict resolution, provenance and privacy. Nothing here authorizes tenant access.

Dynamics 365 Finance is the initial core. Model its configuration and dependencies alongside the agentic layer in Copilot Studio. Prefer supported configuration and extensions above the core. For supported scope the design should contain everything needed to deploy after sign-in, review and approval. Surface unsupported settings before build. Verify actual target state, retain receipts and reconcile partial results before retrying.

The owner clarified on 2027-01-02 that Composer manages the full lifecycle of every object brought into a managed company, including existing objects. [AD-0127](AD-0127-managed-company-objects.md) records how adoption, shared objects and target permissions fit together. A discovered reference alone does not change management scope.

## Two feedback loops

1. **Optimize within the enterprise.** Discover existing work → understand execution → identify opportunities → design and simulate → configure the company → deploy workflows, agents and skills → measure results. Feed observations from stage 7 back to stage 3. For example, when invoice reviews get faster but late payments persist, investigate the downstream payment schedule.
2. **Reuse across implementations.** At stage 8, turn validated learning into an improved reusable blueprint. Explore → adopt → tailor → simulate → deploy → operate → measure → improve → contribute → review and publish → explore again. Return from stage 8 to stage 1. Only explicit, reviewed contributions enter GitHub. Remove private data, bindings and operating evidence. Existing adopters review changes before upgrading.

## First Implementation Slice

Start with the scoped enterprise branch and two company models using independent drafts of an invoice process. Preserve selection through the model, diagram and inspector. Keep the Finance setup review and the linked workflow receipt in the same company.

## Validation

Exercise a single-company scope, two companies in a group and return from the blueprint. Reject stale evidence and mismatched scopes. Compare the same public fixture in both hosts before claiming a shared renderer. Test with functional users and keep independent usability reviews separate from automated checks.

## Release and review

[Alpha gate #168](https://github.com/seangalliher/blueprint-composer/issues/168) requires a fresh installed app, review of a Core Finance blueprint, a new verified Finance company, then adoption, deployment and controlled execution of the invoice workflow for that same company. Reopen both receipts and verify cleanup. A simulated setup, a duplicate-note check alone or a workflow on another company cannot close this gate. Broader vision items do not silently become release requirements.

At issue intake, before implementation, at pull request review and before release, use the [vision review](../../implementation/vision-review.md). A change that departs from this direction needs maintainer review before implementation. Keep unrelated aligned work moving.

Related decisions cover [navigation](AD-0098-company-home.md), [identity](AD-0114-company-model-identity.md), [ontology](AD-0122-business-ontology.md) and [Finance setup](AD-0123-finance-company-starter.md).
