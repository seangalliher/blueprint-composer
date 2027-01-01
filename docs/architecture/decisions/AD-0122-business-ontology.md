---
title: Derive a business ontology from the company model
status: Accepted
---

# AD-0122 · Business ontology and optional Fabric IQ exchange

- Human decision owner: Sean Galliher (project owner)
- Decision status: Accepted by Sean Galliher (project owner) on 2026-12-31
- Reviewed revision: commit 0c453c5447fc914e5cc9d2a9faa202501b88c7c4, file blob 2b325584a5f199902d32207a39750da471b3d793
- Reason: Derive business meaning from the company model while keeping Fabric IQ optional and preserving offline use.
- Recorded by: an AI coding assistant following the project owner's explicit acceptance of both file revisions.
- Delivery status: Offline scope delivered for #157, #158 and #160. Fabric import verification remains open in #159.
- Dependencies: [AD-0114](AD-0114-company-model-identity.md), [AD-0116](AD-0116-model-adoption.md) and [AD-0042](AD-0042-operating-model.md)

## Context

A process owner wants to know why an agent exists, what it may recommend,
who can authorize the next action and how to tell whether the process improved.
A list of deployed agents cannot answer those questions. A proposed design
also cannot prove what happened in production.

The [existing manifest](../../../app/src/domain/company-manifest.ts) defines
15 object kinds, containment and six directed relationships. Its public evidence
is illustrative. Process packs hold the executable design details and local
adoption gives each company its own identities. See the
[identity contract](../../implementation/company-manifest.md).

## Decision accepted in [AD-0124](AD-0124-company-composer-vision.md)

Use one vocabulary across design, implementation and operation. Derive it from
the validated company model and its linked sources. Do not introduce a second
editable graph, a required graph database or a mandatory cloud service.

| Question | Authority |
| --- | --- |
| What does a term mean? | A versioned vocabulary defines types, properties, units and permitted relationships. |
| What should happen here? | The company model, pinned process blueprint, local policy and assigned responsibilities define intent. |
| What was deployed? | Private mappings and verified deployment records identify the actual environment and revision. |
| What happened? | Scoped operational evidence carries source, time, coverage and confidence. ERP records remain authoritative for transactions. |
| What should change? | A reviewer compares results with the baseline and objective, then proposes a new design revision. |

The hierarchy, blueprint and digital twin are views of these same identities.
An AI assistant may explain an authorized view. A relationship never grants
permission to invoke a tool, approve work or change a record.

## First Implementation Slice

Start offline with Summit Pumps. Define the semantics, valid endpoints,
direction and cardinality of `uses`, `requires`, `optional`, `approves`,
`guards` and `measures`. Preserve containment separately from process order.
Reuse public source ID, revision, digest and object ID. Keep private instance,
company and environment identifiers separate. Never merge by display name.

For “Can AG-104 release the hold?”, trace the discrepancy analyst to the
invoice step, supporting workflow and evidence. Ten billed and eight recorded
is a discrepancy. A second receipt can explain the difference. The human
reviewer decides on the hold. Releasing it does not authorize payment.
Resolve approval from the role and step, not from the agent's access to data.

Return links to the exact supporting revisions. Show missing, conflicting,
stale or inaccessible evidence as unknown. Distinguish simulation, owner
reports and observed results. Compare like periods, volumes and units before
reporting change. A shorter simulated review time does not establish realized
savings or causation.

Invoice, receipt and supplier are examples of future business data types.
They are distinct from design objects such as a workflow or role. Introduce
new meaning through explicit versioning and tested migrations. Do not silently
extend the strict v1 manifest or require existing files to be rewritten.

## Optional Microsoft Fabric IQ integration

1. **Export a reviewed schema.** Map selected public definitions to stable
   identifiers in a Turtle file, with a versioned mapping and loss report.
   For example, an invoice may relate to multiple receipts. The schema can
   express that relationship without exporting a single invoice. Keep live
   mappings, people, evidence, permissions and credentials private.
2. **Validate the projection.** Compare an authorized import into an empty
   test ontology with the expected types, properties and directions. Record
   transformations and omissions. Workflow execution, approvals, policy
   enforcement and calculated outcomes do not transfer by implication.
3. **Compare privately.** Begin with user-supplied files. Scope any later
   bindings to the selected tenant, workspace, ontology, company and model
   revision. Compare normalized definitions with an approved baseline.
   Missing access is not deletion. Offer a diff and a change proposal.
   Require a separate decision for connected writes or automated refresh.

Microsoft documents [Fabric IQ Ontology](https://learn.microsoft.com/en-us/fabric/iq/ontology/overview)
and [file import and export](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-import-export)
as preview features. The documented file import requires an empty ontology.
Keep this path distinct from the [native item definition](https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/ontology-definition).
[Get Ontology Definition](https://learn.microsoft.com/en-us/rest/api/fabric/ontology/items/get-ontology-definition)
currently requires read and write access and delegated `Item.ReadWrite.All`.
Its response excludes the sensitivity label. Recheck the contract and permissions
before implementation. Never infer permission to redistribute from that response.

## Offline vocabulary boundary

For #157 the developer command may derive a read-only design view from the
original manifest bytes and exact process packs. Use the v1 validator for
endpoint rules. Keep the alias table, typed relationships, containment and
pinned execution nodes distinct. Qualify all object references by the
manifest source, revision and digest. An incompatible revision requires
explicit reconciliation. Local bindings may be resolved separately but
must never enter this public vocabulary. This experiment does not enable
Fabric exchange or change the Alpha user interface.

For #158 derive the design explanation from that same validated view. Use
workflow edges to find possible paths to human review and exact step IDs to
identify the agent task. Do not infer permission or actual execution from
a path. A rehearsal requires its separately validated scenario and may
never fill in an operating result. Keep the public command free of private
workspace inputs.

A separate in-process reader may join an authorized store's actual adoption
receipt to the exact local company, process and blueprint versions. Never
accept a caller's reported match as proof. Read the company's own operating
review and use the existing independent receipt verifier. Recheck identity
after asynchronous work. Leave private results outside the public command
and all portable files.

For #159 restrict the first file exchange to the pinned public Summit Pumps
example. Export reusable classes, string property declarations and the
directed class pairs present there. Keep containment separate from inheritance.
Require the review digest covering the entire proposed bundle before writing
a new output directory. Test the bytes independently of the producer. This
offline path makes no promise about a preview service's import result.

### Private comparison decision for #160

Retain manual exchange only. The [permission and format review](../../implementation/fabric-drift.md)
rules out a connected client for this read-only purpose. Compare explicitly
mapped concepts in two manually exported Turtle files with separately
declared key and unit metadata. Require an approved baseline, exact private
scope, current access, review rights, complete coverage and fresh evidence.
Keep the offline checker independent of the app, telemetry, prompt assembly
and shared pack publication. Emit only public vocabulary names and fixed
diagnostic categories. A review token can request a local proposal. It
cannot apply changes or confer any remote authority.

## Validation

Use the offline Summit Pumps fixture to trace AG-104 to the review step in
two companies with different approvers. Assert that identical role names
cannot cross company boundaries and that a stale revision produces an
explicit gap. Remove the observed evidence and confirm no actual savings
are reported. Export twice and compare the results. Parse the file
independently, check direction and identifiers, and prove that private
bindings and unsupported actions cannot appear in the exported definitions.
An offline pass is not evidence of a successful Fabric import.

## Consequences and roadmap

- #157 defines and tests the vocabulary against existing company files.
- #158 uses #157 for evidence-linked explanations and outcome review.
- #159 uses #157 for optional offline Fabric IQ export and compatibility checks.
- #160 follows #158 and #159 for private mappings and drift review.

A projection costs mapping and compatibility work, but preserves offline use
and lets organizations choose their data platform. Community blueprints can
share reviewed definitions and synthetic examples. Private evidence stays
local even when it motivates a shared improvement.

**Alpha boundary.** The company and workflow deployment gate in #168 remains unchanged. No new runtime, tenant consent, Fabric license, ontology
editor, deployment check or live data access is required by this decision.
