---
title: Use Summit Pumps as the shared reference company
status: Proposed
---

# AD-0109 · One reference company across the library, website and Composer

- Human decision owner: Project maintainer
- Delivery status: Planned for #150 through #155
- Dependencies: AD-0098 and AD-0084

The maintainer chose Summit Pumps as the shared company. Formal review
of this document revision remains pending.

**Delivery** — Direction accepted. The [public Explorer](https://composerblueprints.com/?explore=CO-101#model) is an illustrative prototype. A portable Summit Pumps company and a shared renderer are planned.

## Decision

Use Summit Pumps, a fictional discrete manufacturer, for the first complete journey from evaluating a blueprint to reviewing operational results. Use the same example in onboarding, documentation, demonstrations, accessibility checks and regression tests. A reader who finds the discrepancy analyst on the website should recognize that same role, process and evidence when opening the matching revision in Composer.

The [shared library](https://github.com/seangalliher/process-blueprints) owns the released example and its revision history. The website presents a read-only preview. Composer imports a reviewed copy, lets an owner tailor it, and tracks its lifecycle independently. The operational twin is a view of a particular company, revision and time with supporting evidence. It never becomes a second editable source of truth.

Keep the Alpha path from an SOP or catalog process to a reviewed Copilot Studio workflow independent of 3D delivery. Preserve existing samples, saved workspaces and the multi-company study. They still test cases such as shared services and unmapped processes that a single manufacturer cannot cover.

## Model and boundaries

1. Publish versioned, validated data with stable object IDs, typed relationships, attribution, rights, a content digest and references to exact asset revisions. Reuse the existing company files, process packs and collection readers through explicit adapters. An invoice collection alone does not describe an entire manufacturer.
2. Represent company, areas, processes, steps, human responsibilities, agents, workflows, apps, skills, connectors, core configuration, controls and outcomes. Assets may serve several processes. A room can group related work. The linked process and step define the business meaning even without a spatial layout.
3. Separate a source identity (blueprint, revision, object) from a local instance (workspace, company, revision, object). Retain lineage through copies and updates. Never join on display names. Preserve the public CO-101, FL-102 and AG-104 routes with a tested mapping. Report missing or ambiguous mappings. Old links must not silently open a different object.
4. Derive the hierarchy, process diagram and optional 3D scene from a shared read-only projection. Carry selection, process context, revision, time, lens and return path across views. Keep camera positions and layout hints optional. Geometry must not determine approval rights, process order or dependencies.
5. Keep illustrative fixtures, simulations, deployed definitions and observations separate. Show source, scope, timestamp, units and assumptions where relevant. Unknown values remain unknown. A scenario cannot authorize a write or establish measured ROI. Keep operating data, credentials, environment bindings, approvals and private evidence out of public artifacts and links.

## First Implementation Slice

| Moment | What a user should be able to do |
| --- | --- |
| Discover | Open the whole company, find Finance and Accounts Payable, or search for AG-104. Follow the invoice workflow back to Receiving. |
| Understand | See ten pumps ordered and billed, eight recorded and payment on hold. Find the second slip for two. Distinguish the agent's recommendation from the person's decision. |
| Adopt | Review all or a selected process and its dependencies. Confirm target company, missing inputs, reuse rights and conflicts. Create an independent local draft with no automatic connection or deployment. |
| Design and simulate | Compare reviewing exceptions in Finance with capturing slips earlier at the dock. Change demand and compare capacity, cost, risk and estimated ROI on the same assumptions. |
| Build | Review the required core configuration, workflow and permissions. Use the existing separately authorized sandbox path. Keep installation and approval evidence scoped to that instance. |
| Operate and improve | Compare snapshots, inspect evidence and open the responsible step in its actual revision. Propose a new design without changing the operating baseline. Share only a reviewed, sanitized revision through a separate opt-in contribution. |

## Validation and delivery evidence

Follow [AD-0098](AD-0098-company-home.md) for contextual adoption and [AD-0084](AD-0084-company-view.md) for spatial evaluation. Require a canonical fixture, cross-surface identity tests, preserved article links, accessible 2D parity and an independent user walkthrough before promoting the shared experience. Test a second, differently structured company to catch assumptions tied to Summit Pumps.

The website already demonstrates simulated activity. Its data is currently authored separately. The [invoice example](https://github.com/seangalliher/process-blueprints/tree/main/vendor-invoice-exceptions) and [tour study](../../../studies/company-tour/README.md) are inputs to reconcile. Do not claim that the full company can be downloaded, deployed or monitored until those paths pass their own checks.

### Roadmap

Start the UX checks alongside the identity work. Build the fixture and renderer in parallel, then test preview and adoption together.

- [#150 Define shared Business Information Model identities and a versioned company schema](https://github.com/seangalliher/blueprint-composer/issues/150)
- [#151 Render one company model in the hierarchy, 2D blueprint and optional 3D Explorer](https://github.com/seangalliher/blueprint-composer/issues/151)
- [#152 Publish Summit Pumps as the reference manufacturing company blueprint](https://github.com/seangalliher/blueprint-composer/issues/152)
- [#153 Preview company blueprints interactively in the Blueprint Library](https://github.com/seangalliher/blueprint-composer/issues/153)
- [#154 Adopt a company blueprint or selected components with dependency review](https://github.com/seangalliher/blueprint-composer/issues/154)
- [#155 Test shared Explorer UX and accessibility across Composer and the website](https://github.com/seangalliher/blueprint-composer/issues/155)

## Alternatives and consequences

Independent demo implementations are faster initially but allow labels, decisions and numbers to drift. Sharing a complete application would expose editing and runtime dependencies in the public preview. Sharing validated data and read-only rendering instead requires compatibility tests and version management, while letting each surface keep its own navigation and permissions.

## Optional floor plan for local examples (#138)

Keep the original v1 download byte-for-byte stable. An explicit choice of
which area to show first uses a v2 envelope with a single layout hint in
the checked payload. Accept only an area identity from the pinned model.
Reject version mismatches and extra fields. Removing the preference returns
to v1. Business relationships, attribution and rights stay in the original
source. The adoption review and export use the same envelope. A display
preference has no effect on execution, dependencies or approval authority.
