---
title: Start a company before adopting any process
status: Accepted
---

# AD-0123 · Start a company before adopting any process

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob a962b2e93d26887283179b865e3fa3f78a7d8d04
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Broader coverage is the direction. #229 extends the foundation to Supply Chain Management. Accepting this record authorizes no write to Finance.
- Delivery status: Local review branch for #168
- Dependencies: AD-0098, AD-0047 and the Finance setup plan

## First Implementation Slice

A company design can exist before a workflow. Keep existing process bundles intact. Offer a built-in, versioned Core Finance blueprint in the same library. The local service resolves the template by identity and version, records its origin on the first revision and preserves it through later edits. Create the profile and design in one transaction. Reject duplicate company codes at creation. Do not copy credentials, environments, observations or approval from a template.

The blueprint separates business process coverage from setup sequence. The sequence follows the existing configuration plans and demo builder experience. Confirm identity and shared references, create the entity, reconcile the ledger independently, verify each account structure and finish number sequence setup before claiming transaction readiness. A successful form submission alone is insufficient. Track each step against the exact company, environment and design. A missing or ambiguous result needs reconciliation before retry.

## Validation

Exercise the starter and Finance walkthroughs, reject duplicate codes and reopen the edited model after restart.

This first local step creates a design only. The target environment, localized fields and readiness evidence belong to the company. The configuration dashboard remains the place to review actual checks. The Alpha gate requires a separate verified deployment and a workflow proven against that same company. Never include local customer plans, data, connection details or scripts in the public sample.

## Compare the planned foundation with Finance

Keep the one-code lookup unchanged. Offer a separate, explicitly reviewed post-setup comparison for a complete saved new-company proposal. Use one short-lived delegated session and fixed read queries only. Verify the operation kind, scope, revision and administrator mapping before each data request and before recording results. An absent, duplicate, malformed or unrelated response cannot verify a setting. Store only local comparisons with their target and time. Display these as historical observations only for the matching revision and mapping. They do not attest to permissions, creation by Composer, or readiness to post.

## Desired state and reconciliation

The design objective is to manage supported configuration from the company model across Finance, workflows, apps, agents and skills. A reusable blueprint contains versioned definitions, business keys, dependencies, validation rules and logical connection requirements. A private company revision supplies local values. A target binding supplies environment, company and approved identities. Neither shared definitions nor local revisions store credentials.

For each object, show the proposed value, source, actual value or comparison, observation time, dependencies and impact. Distinguish intentionally unmanaged settings from missing required values. Never infer deletion from absence. Do not claim a full deployment if a required field needs an external configuration step.

1. Discover the actual target state. Treat unavailable information as unknown.
2. Calculate a dependency-ordered plan of create, update, reuse and blocked items. Detect drift or shared changes before requesting approval.
3. Bind approval to that exact plan, target and revision. Invalidate it if any of these change.
4. Execute supported actions with scoped permissions. Reconcile every action independently. On uncertain results, inspect before continuing.
5. Reopen the company model and show the observed state with its timestamp. Replanning an unchanged company should result in zero writes. Bring drift back for a human decision to adopt or restore.

For example, a controller changes an invoice tolerance in Composer. Show whether the rule lives in Finance, a Studio workflow or both. Stop if the controls conflict. Verify the resulting behavior with a case on either side of the threshold. An agent may assist planning but cannot silently reinterpret policy or approve its own changes.

## First Finance mutation boundary

Isolate legal entity creation from Studio and from the read-only session commands. Use an explicit sandbox-only operator enablement bound to a single host, tenant, environment, client, company code and signed-in account. Keep credentials in memory. Derive the single LegalEntities record from the current saved proposal on the server. Never accept executable actions, SQL or field overrides from a blueprint. Do not write the ledger or shared records through this operation.

Preview the exact field values. Check entity and ledger visibility plus shared ledger references. Reject conflicts, unavailable results and changes to the reviewed scope. A separate confirmation names the code and acknowledges authority and the limits of visibility. Repeat checks just before submitting. Reserve the host and code durably before the single request. A lost response, app exit, partial response or inconclusive readback leaves a reconciliation requirement, including across revision changes. Never resend automatically. Check actual fields independently and distinguish observed agreement from a confirmed creation. Broader setup, localization and transaction readiness remain separate gates.

## Managed company configuration

The project owner revised the direction on 2027-01-02. [AD-0127](AD-0127-managed-company-objects.md) records full configuration authority within a managed company, including its existing objects, and the boundaries of that authority. The original accepted revision above remains the historical record. The following amendment replaces its blanket restriction on existing ledgers.

## Initial ledger boundary

Treat initial ledger setup as a separate action, never implied by entity creation. Require confirmed identity creation for this exact revision, a fresh matching identity read, an independent sandbox ledger permit and a separate user review. Review whether the initial settings are absent or a single existing ledger has all four fields empty. Permit first configuration in either state. A reviewed opening of the Ledger form can create an empty row. Stop on unexpected state changes, conflicting settings or ambiguous identity. Populated settings require an update plan outside this initial operation. The first supported policy uses accounting currency for reporting too. Show both values before approval. If another reporting currency is needed, stop.

Use the target company for every ledger read and form operation. Resolve each mandatory field through its own lookup and require an exact, unique result even after filtering. Stop the session on any lookup failure. Reserve before opening the form. Save once only after the four selections and another check for a conflicting ledger. Require the ledger-specific save acknowledgement plus an independent ledger read from a new connection. Never retry or count a mismatched readback as success. Structures, dimensions and sequences remain separate steps.

## Reopen the build in the company model

Read the two operation receipts and the latest comparison locally. A matching saved revision, dependency fingerprint, company, code and mapped target are required before associating evidence with the current design. A different revision or dependency set can only be labeled historical. A missing mapping or unreadable receipt is unknown. Do not clear a reservation, infer a successful write from a match, or infer drift from an earlier comparison taken before a confirmed creation. Keep the model available offline. Return status and timestamps without registration secrets, account names or private addresses.

## Blueprint-defined company

The approved model is the desired state for a company. A functional owner should be able to implement a supported design from Composer without re-entering settings in Finance, Studio or another application. This applies to the ERP foundation, workflows, agents, applications, skills and their connections. People choose targets, grant access, resolve ambiguity and approve changes in context.

- Describe each component once, link it to its business process and declare dependencies, configuration, version and expected result. Reference target-specific bindings privately. Keep secrets, consent and deployment history out of shared templates.
- Before deployment show the difference between observed and desired state. Distinguish create, change, already matched, blocked and unknown. Surface unsupported work at design time. Never claim a fully automated deployment while a required external setup step remains.
- Apply only reviewed changes in dependency order. Read back each effect and preserve evidence. A second plan for the same confirmed state should propose no writes. Reconcile interrupted actions before retrying.
- Keep observed state separate from desired state. On drift, let the owner decide whether to revise the model or restore the intended setting. A fresh check of four ledger fields after adding a process cannot certify the whole company or transfer an earlier approval.

This is a design goal. The Alpha proof covers one Finance baseline and one linked Studio workflow. Broader component coverage, automatic reconciliation and general deployment remain future work.

## Company-bound invoice validation

Validate only the explicitly selected, unchanged copy of the bundled vendor invoice workflow. Use a Finance-only duplicate marker check as the first integration test. This proves a limited path through the process. It cannot represent the entire resolution workflow. Require matching setup evidence for both the legal entity and ledger, then a current comparison after process adoption. Pin the environment, host, model and design versions and recheck after Studio validation. No implicit demo company, free-form target override, approval or creation token.

## First-time Finance mapping

The local desktop app can save one administrator-approved Finance sandbox mapping under Settings → Connections. Require a same-origin request, explicit review and a new file. Never replace a mapping, repair a malformed file automatically or enable an existing write permit. Only store the public client and target identifiers. This does not register an Entra application, attest that a host is a sandbox, request credentials or authorize ERP activity. Existing installations retain their private mapping. Changes to it remain administrator-managed.

## Controlled Studio check for the adopted invoice process

Validation alone cannot authorize creation. Keep an expiring preview in memory. Require separate, single-use requests for creating the exact reviewed draft and for activating, running once and disabling it. Reconfirm model, connector and Studio identity at each boundary. Verify the returned definition and connection before storing the draft. Declare the expected marker outcome before running. Store the confirmed Studio URL, revision and run evidence against this company and process outside the model fingerprint. Do not store the invoice number, order, credentials or signed-in identity in these receipts. Preserve unresolved outcomes for operator reconciliation. This limited diagnostic is not the entire invoice exception resolution workflow and must never count as a deployed business process.

### Review shared structures by name

Keep the version-one text field for template compatibility. Enter one shared account structure name per line. Do not split legacy descriptions on punctuation or infer an assignment from the initial ledger receipt. Compare exact trimmed names independent of order. Flag repeated names and case ambiguities for review. A recorded list is a manual observation, never proof of activation, ledger assignment or permission to change shared configuration. Keep existing revision fingerprints and deployment controls unchanged.

### Review number sequence assignments

Under #122, plan a module, reference, scope and sequence code in the local company revision. Company and legal entity resolve to the current target. Operating unit requires its own identifier. Shared references need separate review before changing them. Repeated module and reference pairs within a scope are ambiguous, including case variants. Preserve existing drafts without this optional list. Record observations separately under the existing environment, company, source and date boundary. An unlisted reference is unknown. A manual match never unlocks a deployment or attests transaction readiness. Fiscal period variants and wizard execution require further work. Do not infer them or modify shared setup.

This follows [Microsoft's number sequence guidance](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/fin-ops/organization-administration/number-sequence-overview) and AD-0124's separation of design and evidence.
