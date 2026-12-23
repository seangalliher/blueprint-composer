---
title: "AD-0009: Microsoft Automation to Agentic Blueprints"
description: Reconstruct existing Power Automate and Azure Logic Apps automation as reusable blueprint templates, then propose reviewed agentic workflows across Microsoft.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Product architect and source-automation owner
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob cf8e57e48ed4
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: Verified (bounded first slice)
- Priority: P1 modernization capability after the lifecycle foundations
- Dependencies: AD-0002 revisions; AD-0003 authority; AD-0005 target capabilities;
  AD-0007 evaluation; AD-0008 portable packs and source ownership

## Product Direction

Support agentic processes across Microsoft, including conversion of existing Power
Automate flows and Azure Logic Apps workflows into blueprint templates that can
produce agentic workflows. Existing automation is a first-class process-knowledge
source alongside documents and BPM repositories.

Cross-Microsoft scope covers business processes spanning Microsoft 365, Teams,
SharePoint, Outlook, Dataverse, Dynamics 365 and Azure services as their verified
capabilities allow. These are coverage candidates, not claims of implemented
connectors or permission to access a tenant. Standalone adoption remains possible
through supplied files, with no external BPM product or live source connection.

Source coverage and generation targets are separate. The currently approved
execution target remains the new GitHub Copilot harness in Copilot Studio.
Azure Logic Apps and Power Automate are import sources here, not automatically
new deployment targets. Any additional native agent runtime requires its own
capability assessment and explicit architecture decision.

## Context

AD-0008 covers source ownership and process-pack interchange; AD-0005 covers
outbound generation. Neither defines semantic reconstruction of existing
automation or the review boundary between a faithful source blueprint and a
proposed agentic redesign. The current node/edge model and review-draft compiler
do not establish support for the richer semantics of imported workflows.

An automation definition describes configured behavior, not proof of how a
process actually runs, why a business rule exists, or whether it remains valid.
Imported actions and approvals are evidence to inspect, not authority to invoke
tools, retain credentials, approve policy, or publish a replacement workflow.

## Proposed Decision

Use a five-stage transformation with separately versioned artifacts:

1. Acquire a permitted, bounded source snapshot and classify its product,
   packaging, workflow identity, version, dependencies, rights and access scope.
   Start with owner-supplied exports; later read-only discovery is optional.
2. Parse the structured definition deterministically into an as-declared
   blueprint. Retain source locations and represent unsupported constructs or
   missing dependencies explicitly. Do not use an LLM to invent control flow.
3. Create a reusable blueprint template by separating process logic from
   environment bindings and instance data. Retain the exact source lineage and
   a reviewed parameter contract; do not discard behavior during generalization.
4. Propose an agentic variant as a semantic diff. Recommend bounded interpretation,
   triage, planning or exception-handling roles where they add value. Preserve
   fixed rules, calculations, integrations and human controls when appropriate.
   No change, partial augmentation and retained automation are valid outcomes.
5. After human review, use AD-0005's verified target compiler and authoring path
   to generate a new Copilot Studio draft, reopen it, and evaluate it against
   source-derived and newly approved tests. Publishing, running, cutover and
   business-action authorization remain separate gates.

[AD-0013](AD-0013-agentic-process-redesign.md) owns the shared pre-generation
redesign stage for imported automation, documents and BPM sources. This decision
retains responsibility for faithful reconstruction and reusable template
extraction; agentic alternatives must not rewrite what the source declared.

The source automation remains unchanged and enabled/disabled exactly as its
owner left it. There is no in-place migration or automatic trigger activation.
Calling retained Power Automate or Azure Logic Apps automation from a new
workflow is a possible capability mapping, not assumed connector support or
permission to duplicate side effects.

### Source Adapters

| Source                                   | Candidate input                                                                                                       | Required distinction                                                                                                                                               |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Power Automate solution-aware cloud flow | Owner-supplied solution export; workflow JSON plus connection-reference, environment-variable and dependency metadata | A solution package is not a legacy non-solution flow package. Published/exported configuration may differ from an editor draft.                                    |
| Power Automate non-solution cloud flow   | Owner/co-owner-supplied package ZIP                                                                                   | Detect and validate this package separately. Do not treat every ZIP as a solution or infer complete dependency coverage.                                           |
| Azure Logic Apps Consumption             | Workflow definition JSON, optionally contained in an exported ARM resource/template                                   | Separate deployment expressions, parameters and connection references from workflow logic. Do not deploy a template to read it.                                    |
| Azure Logic Apps Standard                | Selected workflow JSON and approved supporting project metadata                                                       | Preserve multi-workflow dependencies, stateful/stateless kind, managed versus built-in connections and relevant host settings. Exclude local settings and secrets. |

The source envelope and schema version must be recognized before extraction.
Shared JSON or expression conventions do not make products, packages, connectors,
identities, or runtime semantics interchangeable. Desktop/RPA flows, business
process flows, custom code, integration-account artifacts and unrecognized
package versions need separate adapters or explicit unsupported findings.

### Fidelity and Trust Requirements

- Preserve triggers and filters, action IDs/types, nested scopes, data references,
  expressions and variable mutations. JSON property order is not execution order.
- Preserve dependency conditions such as `runAfter`, including success, failure,
  timeout and skipped paths. Represent branches, joins, loops, concurrency,
  retries, pagination, asynchronous callbacks and termination without flattening
  them into a successful linear sequence.
- Retain connector/operation identity, child-workflow dependencies, input/output
  contracts and relevant runtime policies. Label unresolved external behavior,
  deployment expressions, secured parameters and custom code as unknown.
- Model approval intent, reviewer binding, expiry and escalation without treating
  a copied approval action or upstream authorization as approval for a new target.
- Assign every construct a status: faithfully mapped, preserved but opaque,
  requires binding/review, or unsupported. Report import coverage separately from
  target executable coverage; no universal or lossless conversion claim.
- Keep opaque source metadata in an access-controlled import record. It is not
  executable template content and does not bypass generation blockers. An LLM
  can explain or propose changes only from sanitized, permitted evidence.
- Bound archive sizes, entries, nesting and expanded bytes; reject traversal,
  malicious archives and external XML entities. Never run embedded scripts,
  evaluate workflow/template expressions, load assemblies, resolve arbitrary
  URLs or invoke triggers/connectors during import.
- Exclude or redact secrets, connection strings, tokens, callback signatures,
  sensitive sample data and environment values before model access or pack export.
  Keep only permitted provenance and secure references to the original artifact.
  Hashes identify snapshots; they do not make sensitive source content safe.

## Alternatives

- Diagram screenshots or LLM-only reconstruction lose explicit execution
  dependencies and conceal gaps in connector or runtime semantics.
- Direct source-to-agent rewrites mix extraction, policy changes and deployment,
  making it difficult for humans to review what behavior actually changed.
- Replacing every action with an agent sacrifices predictable calculations and
  controls without a demonstrated benefit.
- Keeping every imported flow unchanged provides documentation but does not meet
  the requested agentic-modernization path. Retention remains a per-step option.

## First Implementation Slice

- [x] Publish a source/construct compatibility matrix and select one sanitized
      Power Automate cloud-flow fixture plus one Azure Logic Apps fixture. Start with
      offline parsing; report other source flavors as pending rather than supported.
- [x] Extract identity, dependencies, triggers, actions, data references and
      outcome-specific paths into a versioned as-declared blueprint with source
      locators. Account for every source construct without executing it.
- [x] Produce a portable parameterized template, retaining original IDs and
      provenance while excluding credentials and environment-specific values.
- [x] Propose one bounded agentic change with a human-review diff, explicit
      unchanged deterministic steps, retained approvals and target capability gaps.
- [x] Produce an isolated Copilot Studio generation-plan fixture and verify
      expected node/binding/control mappings. If semantics cannot be represented,
      stop at a labeled blueprint or review draft and report the blocker.
- [x] Test failure/skipped/timeout paths, branches, loops and joins, stateful versus
      stateless classification, missing child flows/bindings, malformed archives,
      secret redaction, repeated import and source changes. Assert zero source-system
      calls, writes, trigger invocations and production artifact changes.
- [x] Define follow-on fixtures for the remaining Power Automate package and
      Azure Logic Apps hosting flavors, plus one Microsoft 365/Dataverse and one
      Azure-oriented process. Compatibility expands only when its fixtures pass.

## Implementation Notes

The [compatibility matrix](../../implementation/automation-compatibility.md#source-compatibility-matrix)
and sanitized fixtures are prepared and tested.
[Automation-import tests](../../../app/server/automation-import.test.ts) cover
the supported solution-workflow JSON and raw WDL subsets, bounded ZIP carriers,
inert construct inventories, templates, secret-parameter/HMAC-field sanitization
and an isolated review-only projection. Non-solution, ARM and Standard project
flavors remain explicitly unsupported follow-on fixtures, not inferred support.

[Workspace-route tests](../../../app/server/workspace-routes.test.ts) cover local
preview/import and typed limit-code propagation through both store and route.
These unauthenticated editor-like operations accept only public/internal draft
content with declared rights; they do not verify source permissions or transfer
approvals. Executable source-to-target coverage remains zero. This slice does not
claim live exports, connector calls, native execution or cutover.

## Validation and Reconsideration

Deterministic extraction must produce the same semantic model for the same
permitted source snapshot and adapter version. Run structural and contract tests
against fixtures; schema validation alone does not prove behavioral equivalence.
Trace each intentional agentic change and preserved invariant to a reviewed
requirement. A new model's reasoning outputs need bounded evaluation, not exact
text equality with the original deterministic flow.

An authorized native pilot must later show save/reopen fidelity, agreed negative
cases, bounded effects, observed results and a reviewed cutover/rollback plan.
Prevent duplicate event subscriptions and dual-running side effects before
cutover. No cloud export, publication, paid resource, connector consent, live
workflow run or migration is authorized by this AD.

## Evidence

Official documentation reviewed on 2026-09-11:

- [Power Automate solution export](https://learn.microsoft.com/power-automate/export-flow-solution)
- [Power Automate non-solution flow packages](https://learn.microsoft.com/power-automate/export-import-flow-non-solution)
- [Azure Logic Apps Workflow Definition Language](https://learn.microsoft.com/azure/logic-apps/workflow-definition-language-schema)
- [Azure Logic Apps trigger and action semantics](https://learn.microsoft.com/azure/logic-apps/logic-apps-workflow-actions-triggers)
- [Azure Logic Apps Standard project and deployment structure](https://learn.microsoft.com/azure/logic-apps/devops-deployment-single-tenant-azure-logic-apps)
- [AD-0005: target capability and fidelity](AD-0005-capability-aware-generation.md)
- [AD-0008: standalone, ingest and coexist ownership](AD-0008-interoperable-process-packs.md#operating-modes)

Official documentation establishes candidate source formats; the implemented
subset is bounded by the compatibility matrix above. No customer export, cloud
resource or live native conversion was tested. Human review of the detailed
decision remains pending.
