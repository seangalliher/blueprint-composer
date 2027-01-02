---
title: Architecture Decision Register
description: Accepted decisions and their delivery status for a human-led, agent-operated process lifecycle.
ms.date: 2026-11-05
---

## Governing product decision

[AD-0124](AD-0124-company-composer-vision.md) defines Company Composer, the enterprise explorer, the ontology and both Infinite Company Factory loops. Use the [vision review](../../implementation/vision-review.md) for changes.

## Operating Principle

Humans lead through goals, policy, review and accountability. Agents operate
through scoped commands, evidence and enforced permissions. Copilot Studio is
the workflow runtime; the workbench manages reusable process knowledge, its
lifecycle, and its relationship to generated artifacts and results.

The product must work standalone, ingest permitted content from existing BPM
solutions, and coexist with those solutions when customers retain them. External
BPM integrations are optional, not a prerequisite for the native process library.
[AD-0008](AD-0008-interoperable-process-packs.md#operating-modes) defines ownership
and validation boundaries for all three modes. The detailed architecture is accepted
as direction, and the [implementation status](#implementation-status) table says how
much of it exists.

The roadmap also covers agentic business processes across Microsoft, not only
Dynamics 365. [AD-0009](AD-0009-microsoft-automation-modernization.md) adds
Power Automate and Azure Logic Apps as sources: reconstruct configured behavior,
extract reusable blueprint templates, propose agentic variants, then generate
through verified Copilot Studio capabilities after human review. Broad source
and service coverage does not silently expand the current execution-target scope.

The roadmap connects persistent agents to process responsibility
through [Agent 365 mapping](AD-0010-agent-365-process-mapping.md), compare human
and agent-led work through [process economics and what-if scenarios](AD-0011-process-economics-and-scenarios.md),
and recommend [models for individual inline agents](AD-0012-inline-agent-model-optimization.md).
Keep inventory, callable capability, financial estimates and observed outcomes
distinct. These additions do not authorize tenant access, payroll ingestion,
paid evaluations or automatic workflow changes.

[AD-0013](AD-0013-agentic-process-redesign.md) adds an explicit process-redesign
stage before native generation. Compare Preserve, Augment and Redesign options
against the retained baseline, including a deterministic-automation comparator.
Use the [research and adoption gate](AD-0013-agentic-process-redesign.md#research-and-adoption-gate)
to inform constrained transformations and evaluation; no research runtime or
library is an approved dependency merely because it is referenced.

Decision Lab is contextual to an exact process/blueprint revision, with Process
Design under AD-0013 and Case Evaluation under AD-0007. Domain evaluators are
explicit configurations, not inferred from arbitrary blueprint text. Any selected
blueprint can be the Process Design baseline with explicit JSON configuration.
Case Evaluation stays empty until a trusted binding exists; authenticated success
paths remain TEST_ONLY. Recovery and the cost/model comparison modals are
explicitly synthetic samples.

AD-0002 owns consistent process/revision navigation, AD-0005 owns operation
preflight and status/history clarity, and AD-0011 owns contextual economics and
selected-versus-recommended comparisons. The [implementation status](#implementation-status)
table below separates implemented first slices from future live phases.

AD-0001 through AD-0126 are accepted. AD-0127 records the owner’s subsequent direction pending review of its exact text. Sean Galliher accepted AD-0001 through AD-0015
on 2026-11-05, AD-0122 and AD-0124 on 2026-12-31, and the remaining 109 as a set on
2027-01-01. Each record names the exact revision. An **Acceptance note** in a record
says where [AD-0124](AD-0124-company-composer-vision.md) is broader or a later decision
takes over. Limits on a first slice describe that slice, not the long-term direction.
Where two records differ, AD-0124 comes first, then the later decision. Acceptance sets
direction. It does not verify delivery or authorize tenant access, live writes,
publishing or production use, and confirmations inside a record still apply.

[AD-0014](AD-0014-copilot-studio-mcp-transport.md) adopts the Copilot Studio MCP
server as the authoring transport, and
[AD-0015](AD-0015-service-first-hosting.md) adopts a service-first hosting model
with interchangeable shells and helper agents on a persistent Copilot agent host;
neither authorizes tenant access or an unattended run.

## Decision Register

| AD                                                       | Decision                               | Initial priority     | First delivery slice                                              |
| -------------------------------------------------------- | -------------------------------------- | -------------------- | ----------------------------------------------------------------- |
| [AD-0001](AD-0001-decision-records.md)                   | Decision records and delivery status   | P0                   | Decision and delivery-status checks; reproducible baseline        |
| [AD-0002](AD-0002-process-knowledge-revisions.md)        | Versioned process knowledge            | P0                   | Recoverable immutable revisions                                   |
| [AD-0003](AD-0003-human-authority-and-review.md)         | Human authority and review             | P0                   | Authenticated, revision-bound review decisions                    |
| [AD-0004](AD-0004-agent-operated-lifecycle.md)           | Agent-operated lifecycle               | P0                   | Source-change proposal with impact and review                     |
| [AD-0005](AD-0005-capability-aware-generation.md)        | Capability-aware generation            | P0                   | Capability report and native-artifact fingerprint                 |
| [AD-0006](AD-0006-bounded-agent-action.md)               | Bounded agent action                   | P0 pilot gate        | Exact-action contract against an isolated adapter                 |
| [AD-0007](AD-0007-evaluation-and-outcomes.md)            | Evaluation and outcomes                | P0 evidence contract | Correlated case evidence and measurement states                   |
| [AD-0008](AD-0008-interoperable-process-packs.md)        | Interoperable process packs            | P1                   | Standalone pack round trip; optional BPM adapters                 |
| [AD-0009](AD-0009-microsoft-automation-modernization.md) | Microsoft automation modernization     | P1                   | Offline source reconstruction, template and agentic proposal      |
| [AD-0010](AD-0010-agent-365-process-mapping.md)          | Agent 365 process mapping              | P1                   | Read-only inventory fixture and reviewed participation mappings   |
| [AD-0011](AD-0011-process-economics-and-scenarios.md)    | Process economics and what-if analysis | P1                   | Role/rate cards, human/hybrid cost comparison and ROI scenarios   |
| [AD-0012](AD-0012-inline-agent-model-optimization.md)    | Inline-agent model optimization        | P1                   | Constrained per-node ranking from offline benchmark evidence      |
| [AD-0013](AD-0013-agentic-process-redesign.md)           | Agentic process redesign               | P1                   | Compare operating-model alternatives and select before generation |
| [AD-0014](AD-0014-copilot-studio-mcp-transport.md)       | Copilot Studio MCP transport           | P0                   | Pinned bridge, allowlisted client and read-only contract probe    |
| [AD-0015](AD-0015-service-first-hosting.md)              | Service-first hosting, persistent host | P1                   | Registry discovery, attach and a consented credential loan        |
| [AD-0016](AD-0016-organizational-authentication.md)      | Organizational OIDC authentication     | P1                   | OIDC/JWKS Bearer verification on governed routes; loopback intact |
| [AD-0017](AD-0017-environment-readiness-and-provisioning.md) | Environment readiness and provisioning | P1               | Read-only readiness check; provider interface with a fake         |
| [AD-0018](AD-0018-business-skills.md)                    | Business skills                        | P1                   | Reviewed skill record and Agent Skills export                     |
| [AD-0028](AD-0028-company-portfolio.md) | Company portfolios | P1 | Independent local drafts |
| [AD-0029](AD-0029-blueprint-collections.md) | Unified Blueprint Composer collections | P1 | Portable designs |
| [AD-0031](AD-0031-design-studio.md) | Design studio and process economics | P1 | Shared model |
| [AD-0032](AD-0032-host-correction.md) | One bounded host correction | P2 | See implementation status |
| [AD-0033](AD-0033-process-grouping.md) | Process grouping | P2 | Read-only preview |
| [AD-0034](AD-0034-record-lists.md) | Record lists in procedures | P2 | See implementation status |
| [AD-0045](AD-0045-ledger-comparison.md) | Compare owner-supplied ledger results with the company design | P1 | See implementation status |
| [AD-0046](AD-0046-company-templates.md) | Link company templates to shared process revisions | P1 | See implementation status |
| [AD-0047](AD-0047-entity-intent.md) | Prepare a private legal entity proposal | P1 | See implementation status |
| [AD-0048](AD-0048-finance-discovery.md) | Check Finance connector metadata | P1 | See implementation status |
| [AD-0049](AD-0049-ledger-check.md) | Compare a saved design with a Finance ledger | P1 | See implementation status |
| [AD-0050](AD-0050-company-preflight.md) | Inspect company prerequisites and retain evidence | P1 | See implementation status |
| [AD-0061](AD-0061-trial-checklists.md) | Share structured invoice review questions | P2 | See implementation status |
| [AD-0063](AD-0063-studio-comparisons.md) | Keep scoped Studio comparisons | P1 | See implementation status |
| [AD-0064](AD-0064-process-comparison.md) | Compare process economics | P1 | See implementation status |
| [AD-0065](AD-0065-what-if-scenarios.md) | Save monthly scenarios | P1 | See implementation status |
| [AD-0067](AD-0067-trial-feedback.md) | Exchange structured invoice feedback | P1 | See implementation status |
| [AD-0068](AD-0068-inventory-scope.md) | Check the Studio account for workflow inventory | P1 | See implementation status |
| [AD-0069](AD-0069-template-revisions.md) | Review company template revisions | P1 | See implementation status |
| [AD-0070](AD-0070-company-template-exchange.md) | Exchange linked company templates | P1 | See implementation status |
| [AD-0071](AD-0071-linked-finance.md) | Link finance and process templates | P1 | See implementation status |
| [AD-0072](AD-0072-template-requirements.md) | Bundle step requirements | P1 | See implementation status |
| [AD-0073](AD-0073-python-workflow-step.md) | Review Python calculations | P2 | See implementation status |
| [AD-0074](AD-0074-erp-access-estimates.md) | Model ERP access methods | P2 | See implementation status |
| [AD-0075](AD-0075-workflow-start.md) | Preserve workflow starts | P2 | See implementation status |
| [AD-0076](AD-0076-external-links.md) | Map existing Studio workflows | P2 | See implementation status |
| [AD-0077](AD-0077-current-state.md) | Reconstruct current-state blueprints | P2 | See implementation status |
| [AD-0078](AD-0078-existing-assets.md) | Map existing assets to processes | P2 | See implementation status |
| [AD-0079](AD-0079-review-selection.md) | Carry collection review priorities | P2 | See implementation status |
| [AD-0080](AD-0080-proposal-comparison.md) | Compare the proposal with Finance exports | P2 | See implementation status |
| [AD-0090](AD-0090-peer-setup.md) | Compare recorded company setup | P2 | See implementation status |
| [AD-0091](AD-0091-workflow-handoffs.md) | Trace local assets to process workflows | P2 | See implementation status |
| [AD-0092](AD-0092-reported-designs.md) | Inspect designs behind operating reports | P2 | See implementation status |
| [AD-0093](AD-0093-cash-impact.md) | Compare reported cash spending with invoice outcomes | P2 | See implementation status |
| [AD-0094](AD-0094-variant-source.md) | Trace Finance variants in the local plan | P2 | See implementation status |
| [AD-0098](AD-0098-company-home.md) | Start with a company and preserve context | P1 | See implementation status |
| [AD-0099](AD-0099-product-name.md) | Company Composer product name | P1 | See implementation status |
| [AD-0100](AD-0100-reported-plan.md) | Propose responsibilities from history | P1 | See implementation status |
| [AD-0101](AD-0101-enterprise-history.md) | Enterprise structure history | P1 | See implementation status |
| [AD-0102](AD-0102-goal-history.md) | Compare saved goals and process designs | P1 | See implementation status |
| [AD-0108](AD-0108-prospective-impact.md) | Prospective operating baselines | P2 | See implementation status |
| [AD-0117](AD-0117-production-calendar.md) | Manufacturing shift comparison | P2 | See implementation status |
| [AD-0127](AD-0127-managed-company-objects.md) | Manage the full lifecycle of company model objects | P0 | Owner direction, written revision proposed |
| [AD-0126](AD-0126-enterprise-scope.md) | Separate enterprise and company scope in the explorer | P1 | See implementation status |
| [AD-0125](AD-0125-invoice-record-review.md) | Check sandbox invoice inputs before Studio validation | P0 | See implementation status |
| [AD-0124](AD-0124-company-composer-vision.md) | Company Composer and the Infinite Company Factory | P0 | Accepted |
| [AD-0122](AD-0122-business-ontology.md) | Business ontology and optional Fabric IQ exchange | P2 | Accepted |
| [AD-0123](AD-0123-finance-company-starter.md) | Start with a Core Finance company blueprint | P0 | See implementation status |
| [AD-0121](AD-0121-invoice-rule-exchange.md) | Reviewed invoice rule exchange | P2 | See implementation status |
| [AD-0120](AD-0120-structure-process-history.md) | Processes in enterprise history | P2 | See implementation status |
| [AD-0119](AD-0119-selection-review.md) | Deployment selection review | P2 | See implementation status |
| [AD-0118](AD-0118-invoice-check-history.md) | Failed invoice rule checks | P2 | See implementation status |
| [AD-0116](AD-0116-model-adoption.md) | Scoped company adoption | P2 | See implementation status |
| [AD-0115](AD-0115-company-example.md) | Portable reference company | P2 | See implementation status |
| [AD-0114](AD-0114-company-model-identity.md) | Portable company object identity | P2 | See implementation status |
| [AD-0113](AD-0113-operating-receipts.md) | Independent operating measurements | P2 | See implementation status |
| [AD-0112](AD-0112-staggered-rollouts.md) | Compare staggered rollouts | P2 | See implementation status |
| [AD-0111](AD-0111-operating-peers.md) | Site comparisons for operating reviews | P2 | See implementation status |
| [AD-0110](AD-0110-spending-reviews.md) | Cash evidence for operating reviews | P2 | See implementation status |
| [AD-0109](AD-0109-summit-pumps.md) | Summit Pumps as the shared reference company | P2 | See implementation status |
| [AD-0107](AD-0107-impact-targets.md) | Strategic context for impact reviews | P2 | See implementation status |
| [AD-0106](AD-0106-impact-proposal.md) | Impact review proposals | P2 | See implementation status |
| [AD-0105](AD-0105-operating-impact.md) | Reported operating impact | P2 | See implementation status |
| [AD-0104](AD-0104-impact-followups.md) | Invoice follow-up periods | P2 | See implementation status |
| [AD-0103](AD-0103-studio-check-history.md) | Studio comparison history | P1 | See implementation status |
| [AD-0097](AD-0097-finance-updates.md) | Review parent Finance changes by company | P2 | See implementation status |
| [AD-0096](AD-0096-finance-reuse.md) | Continue Finance decisions from a local design | P2 | See implementation status |
| [AD-0095](AD-0095-finance-contract.md) | Carry Finance prerequisites between designs | P2 | See implementation status |
| [AD-0089](AD-0089-setup-follow-up.md) | Record local follow-up without changing a baseline | P2 | See implementation status |
| [AD-0088](AD-0088-setup-baseline.md) | Investigate possible configuration drift | P2 | See implementation status |
| [AD-0087](AD-0087-finance-variants.md) | Separate private Finance variants from reusable rules | P2 | See implementation status |
| [AD-0086](AD-0086-owner-timeline.md) | Replay owner reports without backdating evidence | P2 | See implementation status |
| [AD-0085](AD-0085-impact-comparison.md) | Review effort and quality together | P2 | See implementation status |
| [AD-0084](AD-0084-company-view.md) | Explore the company model through an optional spatial view | P2 | See implementation status |
| [AD-0083](AD-0083-library-review.md) | Check public revisions with the Composer importer | P2 | See implementation status |
| [AD-0082](AD-0082-company-snapshot.md) | Review private Finance snapshots before reusing settings | P2 | See implementation status |
| [AD-0081](AD-0081-proposal-studio-check.md) | Compare a new company after setup through Studio | P2 | See implementation status |
| [AD-0066](AD-0066-outcome-plans.md) | Plan from a reviewed outcome | P1 | See implementation status |
| [AD-0062](AD-0062-studio-restrictions.md) | Retain Studio environment restrictions | P1 | See implementation status |
| [AD-0060](AD-0060-finance-history.md) | Compare saved Finance checks by target | P2 | See implementation status |
| [AD-0059](AD-0059-switch-history.md) | Retain synthetic invoice switch comparisons | P2 | See implementation status |
| [AD-0058](AD-0058-invoice-staging.md) | Stage synthetic invoices per company | P2 | See implementation status |
| [AD-0057](AD-0057-offline-setup.md) | Install the local designer without npm access | P1 | See implementation status |
| [AD-0056](AD-0056-deployment-recovery.md) | Review retained attempts across a selection | P1 | See implementation status |
| [AD-0055](AD-0055-erp-mcp.md) | Check proposed company visibility | P1 | See implementation status |
| [AD-0054](AD-0054-invoice-trials.md) | Retain local invoice trial feedback | P1 | See implementation status |
| [AD-0053](AD-0053-invoice-alignment.md) | Check linked invoice percentages | P1 | See implementation status |
| [AD-0052](AD-0052-invoice-simulation.md) | Simulate invoice edits | P1 | See implementation status |
| [AD-0051](AD-0051-implementation-progress.md) | Show implementation progress | P1 | See implementation status |
| [AD-0044](AD-0044-step-requirements.md) | Link company setup requirements to adopted process steps | P1 | See implementation status |
| [AD-0043](AD-0043-deployment-review.md) | Review a deployment by process revision | P1 | See implementation status |
| [AD-0042](AD-0042-operating-model.md) | Operating model lifecycle across scopes | P1 | See implementation status |
| [AD-0041](AD-0041-governed-actions.md) | Governed business actions | P1 | See implementation status |
| [AD-0040](AD-0040-group-model.md) | Group strategy and operating models | P1 | See implementation status |
| [AD-0039](AD-0039-pdf-layout-review.md) | PDF line review | P2 | See implementation status |
| [AD-0038](AD-0038-nested-word-evidence.md) | Nested Word evidence | P2 | See implementation status |
| [AD-0037](AD-0037-structured-sources.md) | Structured evidence | P2 | See implementation status |
| [AD-0036](AD-0036-word-list-boundaries.md) | Word checklist boundaries | P2 | See implementation status |
| [AD-0035](AD-0035-guided-recovery.md) | Guided invoice recovery | P1 | See implementation status |
| [AD-0030](AD-0030-visual-authoring.md) | Visual blueprint authoring | P1 | Role swimlanes |
| [AD-0027](AD-0027-execution-plans.md) | Step recommendations and sharing | P1 | Review-only packs |
| [AD-0026](AD-0026-catalog-drafts.md) | Recommendations | P1 | Review-only drafts |
| [AD-0025](AD-0025-desktop.md) | Desktop | P1 | Recovery |
| [AD-0024](AD-0024-portfolio.md) | Portfolio | P1 | Sample isolation |
| [AD-0023](AD-0023-windows-alpha.md) | Windows Alpha | P1 | Per-user installation |
| [AD-0022](AD-0022-guided-process.md) | Guided deployment | P1 | Check-only sandbox test |
| [AD-0021](AD-0021-invoice-note.md) | Supervised invoice note | P1 | One internal note after human review |
| [AD-0020](AD-0020-invoice-pilot.md) | Invoice exception pilot | P1 | One manual sandbox review |
| [AD-0019](AD-0019-process-kits.md)                       | Process kits                           | P1                   | A kit for one template, with modeled cost and value               |

Priority is a recommendation, not an accepted schedule. This register tracks
architectural rationale; [implementation status](#implementation-status) is
recorded separately.

The project owner accepted AD-0122 and AD-0124 on 2026-12-31 at revision 0c453c5. The decision records identify the reviewed file versions. This acceptance does not approve individual deployments.

## Decision Lifecycle

1. Proposed: an agent or human records the problem, options, recommendation,
   consequences, evidence, first slice, and rejection conditions.
2. Accepted or Rejected: an accountable human records their identity, date, reason,
   and the exact reviewed document revision. Agent review may inform but cannot
   supply human acceptance.
3. Superseded: a later AD references the earlier decision and explains the change.
   Do not silently rewrite an accepted decision's intent.

Implementation status is separate: Not started, In progress, Verified, or
Retired. Accepting an AD does not mark its implementation Verified. Completing an
initial slice does not imply every future phase in the AD is delivered.

## First Review Order

This is the dependency order for review and staged delivery.
[Implementation status](#implementation-status) records which first slices already
exist.

Review AD-0001 and AD-0002 first. AD-0003 gates shared operation and any accountable
approval claim. AD-0007's evidence contract can be designed alongside these.
AD-0004 and AD-0005 then establish agent maintenance and exact artifact lineage.
AD-0006 must pass its isolated tests before a separately authorized native pilot.
AD-0008 broadens reuse through optional adapters without gating the standalone
foundations or replacing the execution target.
AD-0009 applies those contracts to existing Power Automate and Azure Logic Apps
automation. Begin source-format discovery and sanitized fixture selection early;
do not bypass revision, review, capability or evidence gates for native conversion.

AD-0010 inventory mapping and AD-0011 economics can begin with isolated fixtures
after the same foundations; neither requires a live Agent 365 connection.
AD-0012 depends on target capability, evaluation and economic contracts. Its
recommendations require both node-level and affected-process checks before
adoption. None of these P1 items delays the standalone lifecycle foundation.

Design AD-0013 alongside these contracts, then implement its offline candidate
comparison after revision, review, capability and evidence foundations. It owns
structural operating-model changes; AD-0011 supplies economics and AD-0012 supplies
optional model recommendations. Start with one observable quality-hold redesign,
not unrestricted runtime self-modification or another workflow harness.

For the Decision Lab and workspace UX, first isolate the recovery sample and qualify
evidence scope, then expose the exact native-generation scope and blocker reasons.
Restore permitted context across navigation, reduce duplicate mobile navigation and
separate source reading from generation input staging. Contextual scenario and
comparison capabilities follow their revision, evaluator and authority contracts.
Preserve the existing keyboard/modal behavior and synthetic/forecast labels.

## Implementation Status

Verified means a bounded first slice, not completion of the full AD or its
future live phases.

| AD      | Delivery    | First-slice scope or remaining gate                                     |
| ------- | ----------- | ----------------------------------------------------------------------- |
| AD-0001 | Verified    | Delivery checks; dispositions recorded 2026-11-05                       |
| AD-0002 | Verified    | Immutable history, backed-up migration and exact context                |
| AD-0003 | Verified    | Registered review routes and guarded UI; TEST_ONLY identities           |
| AD-0004 | Verified    | Registered source proposals; deterministic, review-bound fixtures       |
| AD-0005 | Verified    | Manifests, preflight, author-time access probe and retained history     |
| AD-0006 | Verified    | Exact isolated actions and recovery; no native business adapter         |
| AD-0007 | In progress | Technical evidence/binding contracts; reviewed baseline pending         |
| AD-0008 | Verified    | Packs and local release lifecycle fixture; no catalog-release API       |
| AD-0009 | Verified    | Bounded offline automation subsets and published compatibility matrix   |
| AD-0010 | Verified    | Permission-scoped inventory/reuse fixtures; no live Agent 365 adapter   |
| AD-0011 | Verified    | Synthetic economics and explicit modal comparison                       |
| AD-0012 | Verified    | Offline model ranking/readback fixtures; synthetic modal comparison     |
| AD-0013 | Verified    | Configured Process Design; actual human-selected candidate still needed |
| AD-0014 | In progress | Pinned bridge, allowlisted client, read-only probe; no live authoring   |
| AD-0015 | In progress | Host discovery, attach, containment, prose helper and Composer MCP      |
| AD-0016 | In progress | OIDC/JWKS RS256/ES256 governance auth slice; remote JWKS/PKCE pending   |
| AD-0017 | Not started | Readiness check, then provider interface (#5, #6)                  |
| AD-0018 | In progress | Draft skill and Agent Skills check; record and review pending (#7)    |
| AD-0028 | In progress | Company adoption and comparison |
| AD-0029 | In progress | Invoice collection and app preview |
| AD-0031 | Accepted | Editing workspace implemented in #13. Remaining proposals tracked in [#1](https://github.com/seangalliher/blueprint-composer/issues/1) |
| AD-0032 | Accepted | 16 samples evaluated under #11. No live correction triggered. |
| AD-0033 | Accepted | Read-only discovery and workflow coverage preview under #10. |
| AD-0034 | Accepted | Preserve explicit record lists as evidence under #9. |
| AD-0045 | Accepted | Compare scoped Finance ledger responses without asserting live verification. |
| AD-0046 | Accepted | Reuse pinned process designs as independent company drafts. |
| AD-0047 | Accepted | Separate private Finance proposals from reusable settings. |
| AD-0048 | Accepted | Inspect Finance tables without inferring readiness. |
| AD-0049 | Accepted | Check one ledger against the company design. |
| AD-0050 | Accepted | Review new-company prerequisites and retain private receipts. |
| AD-0061 | Accepted | Share review topics without transferring decisions. |
| AD-0063 | Accepted | Bring the last Studio comparison into company progress. |
| AD-0064 | Accepted | Compare process economics before choosing automation. |
| AD-0065 | Accepted | Keep saved scenarios separate from observed results. |
| AD-0067 | Accepted | Review a portable request against local invoice rules. |
| AD-0068 | Accepted | Exclude inventory from a different sign-in. |
| AD-0069 | Accepted | Save a reviewed template revision as a separate copy. |
| AD-0070 | Accepted | Import public template members in a single transaction. |
| AD-0071 | Accepted | Compare linked finance definitions before applying to a local draft. |
| AD-0072 | Accepted | Carry setup requirements by process and review local matches. |
| AD-0073 | Accepted | Keep curated Python calculations separate from automatic deployment. |
| AD-0074 | Accepted | Separate ERP cost assumptions from live bindings. |
| AD-0075 | Accepted | Keep proposed workflow starts separate from verified Studio bindings. |
| AD-0076 | Accepted | Link existing workflows to processes locally without changing Studio. |
| AD-0077 | Accepted | Keep configured paths, owner decisions and observed events separate. |
| AD-0078 | Accepted | Reuse a local owner reference across companies without claiming a service identity. |
| AD-0079 | Accepted | Keep review selections separate from the imported collection. |
| AD-0080 | Accepted | Compare the proposed company without changing its implementation path. |
| AD-0090 | Accepted | Keep temporary comparisons separate from approved baselines. |
| AD-0091 | Accepted | Keep owner descriptions separate from observed definitions and usage. |
| AD-0092 | Accepted | Resolve reported designs from the company journal without introducing new storage. |
| AD-0093 | Accepted | Separate recorded spending changes from modeled capacity and verified benefits. |
| AD-0094 | Accepted | Keep the last applied Finance file revision and mark later field edits locally. |
| AD-0098 | Accepted | Keep company selection through shared process review and adoption. |
| AD-0099 | Accepted | Retain installation identity through the product rename. |
| AD-0100 | Accepted | Revalidate pinned reports before drafting local responsibilities. |
| AD-0101 | Accepted | Preserve labels and recording times alongside effective dates. |
| AD-0102 | Accepted | Trace changes through verified process and blueprint revisions. |
| AD-0108 | Accepted | Pin measurement assumptions before reported adoption. |
| AD-0127 | In progress | Start with the empty initial ledger of a managed company under #168. Verify other adapters separately. |
| AD-0126 | Accepted | Verify enterprise and company navigation and separate goals before release. |
| AD-0125 | Accepted | Verify fixed invoice and order lookups in a new company before claiming live support. |
| AD-0124 | Accepted direction | Verify delivery separately against #168 and the linked workstreams. |
| AD-0122 | Accepted direction | Offline vocabulary, export and drift comparison implemented. Fabric service verification pending. |
| AD-0123 | Accepted | Create and review a company design before adding workflows. |
| AD-0117 | Accepted | Keep working time designs separate from private site evidence. |
| AD-0121 | Accepted | Reuse an invoice limit with regenerated synthetic checks. |
| AD-0120 | Accepted | Compare saved process revisions alongside ownership and service changes. |
| AD-0119 | Accepted | Explain changed selections without exporting business details. |
| AD-0118 | Accepted | Retain local regression failures separately from successful switches. |
| AD-0116 | Accepted | Recheck model scope and destination before a local copy. |
| AD-0115 | Accepted | Keep company examples separate from private workspaces. |
| AD-0114 | Accepted | Pin model and asset versions separately from local company identities. |
| AD-0113 | Accepted | Reconcile reported effort and rework against signed case measurements. |
| AD-0112 | Accepted | Separate calendar windows from time since reported adoption. |
| AD-0111 | Accepted | Compare like periods across sites while preserving local control breaches. |
| AD-0110 | Accepted | Preserve late spending evidence separately from capacity estimates. |
| AD-0109 | Planned | Reconcile the public Explorer, library fixture and Composer through one versioned company model (#150–#155). |
| AD-0107 | Accepted | Keep the original target and require explicit measurement scope. |
| AD-0106 | Accepted | Retain the source decision when comparing a process change. |
| AD-0105 | Accepted | Pin performance evidence and decisions to reported work. |
| AD-0104 | Accepted | Compare follow-up periods against one fixed baseline. |
| AD-0103 | Accepted | Keep local check history separate from deployment and execution evidence. |
| AD-0097 | Accepted | Compare upstream changes without replacing local values. |
| AD-0096 | Accepted | Preserve matched Finance decisions and fork without private values. |
| AD-0095 | Accepted | Validate portable Finance checklists against the target design. |
| AD-0089 | Accepted | Preserve scoped decisions and derive expiration separately from observations. |
| AD-0088 | Accepted | Compare company settings with a selected owner review. |
| AD-0087 | Accepted | Separate private Finance values from portable decisions for a new target. |
| AD-0086 | Accepted | Separate the operating date from the date an owner report was recorded. |
| AD-0085 | Accepted | Compare effort and rework without hiding site regressions. |
| AD-0084 | Accepted | Derive optional 3D scenes from scoped company data and test against 2D. |
| AD-0083 | Accepted | Validate library contributions separately from publication. |
| AD-0082 | Accepted | Separate imported observations from design intent and deployment evidence. |
| AD-0081 | Accepted | Separate post-setup Studio comparisons from preflight for the same design. |
| AD-0066 | Accepted | Trace a local change plan to a saved decision. |
| AD-0062 | Accepted | Keep Studio access restrictions through partial status reads. |
| AD-0060 | Accepted | Separate changed settings from changed check results. |
| AD-0059 | Accepted | Bind local invoice checks to the saved revisions. |
| AD-0058 | Accepted | Preserve local invoice examples across rehearsals. |
| AD-0057 | Accepted | Include the local runtime and keep Studio optional. |
| AD-0056 | Accepted | Separate local recovery from permission to create. |
| AD-0055 | Accepted | Keep ERP identity separate from Studio. |
| AD-0054 | Accepted | Separate trial feedback from service evidence. |
| AD-0053 | Accepted | Check linked price requirements before Studio draft creation. |
| AD-0052 | Accepted | Compare synthetic routes before saving a policy. |
| AD-0051 | Accepted | Separate company progress from prerequisite checks. |
| AD-0044 | Accepted | Scope owner-defined core dependencies to a company and exact adopted step revision. |
| AD-0043 | Accepted | Select process revisions locally and require separate Studio checks and confirmations. |
| AD-0042 | Accepted | Concurrent operating and proposed revisions across the business. |
| AD-0041 | Accepted | Separate extension design and system evidence under #121. |
| AD-0040 | Accepted | Group navigation, ownership and change proposals under #116 and #117. |
| AD-0039 | Accepted | Explain PDF line boundaries under #9. |
| AD-0038 | Accepted | Separate outer actions and roles from nested evidence under #9. |
| AD-0037 | Accepted | Bind local Word and PDF records to their source text under #9. |
| AD-0036 | Accepted | Preserve literal slashes within Word checklist items under #9. |
| AD-0035 | Accepted | Bind recovery confirmation to the interrupted operation under #20. |
| AD-0030 | In progress | Diagram edits and participation layers |
| AD-0027 | In progress | Execution plans and personal copies |
| AD-0026 | In progress | Catalog workflows |
| AD-0025 | In progress | Desktop and BPC |
| AD-0024 | In progress | Portfolio and desktop prototype |
| AD-0023 | In progress | Windows distribution |
| AD-0022 | In progress | Guided process walkthrough |
| AD-0021 | In progress | Sandbox note with authenticated approval and readback |
| AD-0020 | In progress | Read-only invoice evidence and human review |
| AD-0019 | In progress | Draft kit and ZIP for a blueprint; recipe/plugin export pending (#8)  |

Governance, proposal, action, evidence and inventory routes are registered and
remain default-deny when unauthenticated; when `PBC_OIDC_*` is configured
(`AD-0016`), governed review and approval routes authenticate organizational
OIDC Bearer tokens while keeping live external action adapters disabled. Local
pack/import routes remain unauthenticated public/internal draft-only intake
with rights declarations. Catalog release uses strict service checks and real
governance-service review in isolated fixtures, not release API routes or
production approval.

Human gates remain open: a reviewed baseline worksheet and a separately authorized
observed-outcome pilot. Fixture identities cannot supply human acceptance or
authorize live action.
