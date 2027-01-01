# Core Finance company blueprint · Alpha proof

[Release test #168](https://github.com/seangalliher/blueprint-composer/issues/168) · [Company setup #122](https://github.com/seangalliher/blueprint-composer/issues/122) · [Decision 123](../architecture/decisions/AD-0123-finance-company-starter.md)

The model is the review surface. Use business paths to explain why a setting exists. Use the configuration sequence to decide when a step can run. Several paths can depend on one shared setting. A controller reviewing the ledger should see the same value as an AP owner reviewing invoice matching.

## Product goal · Define and manage the company in Composer

The company model expresses the desired state of a business. A functional owner should be able to change the design, review its impact, approve it and verify the result without opening each target application's setup screens. This includes the Finance foundation, workflows, apps, agents and skills. Users still control authentication, consent and business approvals. A blueprint references identities and connections by role and never carries credentials.

For the Alpha, demonstrate this within the supported Core Finance baseline and one invoice workflow. If the operator must manually configure a required setting in Finance or Studio, the demonstration has a gap. Show it on the model and keep the release requirement open. A dependency outside the baseline should be disclosed before anyone applies a plan.

## Walkthrough for the review build

1. From Home choose **Explore blueprints** and **Core Finance · v1**. Pick a new company code, owner and country. Confirm the paths and replace the example ledger references.
2. Open the saved model. Expand the legal entity and ledger. Inspect the planned chart, currency and calendar. Review the source version separately from the editable company revision.
3. Use **Core setup** to identify the intended environment, complete the proposed legal entity and confirm local controls. Save the design and reopen it. Check progress against that exact revision.
4. Stop before live work unless the following proof is available. Local saves and example defaults cannot attest to target readiness.

## Implementation and evidence

| Stage | What the reviewer should see | Evidence needed for Build |
| --- | --- | --- |
| Target | Company code, tenant and environment, proposed or existing, revision | Connected identity and target match. Unreadable lookups stop creation. Check the entity and ledger separately. |
| Shared references | Currency, calendar, chart, dimensions, active account structures | Exact reference matches and an explicit decision to reuse each. Never alter a shared chart during company creation. |
| Organization | Legal name, language, country, localization, address, time zone, operating unit | Resolve required fields against target metadata. Read back the new entity and compare the intended values. Flag unsupported required fields as blockers. |
| General ledger | Company ledger, chart, calendar, accounting currency | Open the ledger in the new company context. Compare an independent ledger query after saving. A matching currency by itself is insufficient. |
| Account structures | Each intended structure attached to the company ledger | Verify each association separately before continuing. Preserve unresolved items after partial success. |
| Number sequences | Proposed references, module and scope | Inspect missing references, review the proposed wizard changes, then verify assigned references. Opening the wizard does not prove completion. |
| Source to pay | Purchase policy, AP controls, matching and tolerance | Show any manual items and require evidence for the dependencies used by the invoice workflow. |
| Order to cash | Customer posting setup | Coverage is currently a planned path. Customer posting profiles require separate setup. |
| Workflow | Source blueprint, version, dependencies, target company and environment | Read back the deployed definition. Run a controlled case and verify company identity and outcome. Reopen both receipts from the same model. |

## Lessons from prior implementations

The earlier designer grouped actions by phase and owner. The configuration plans added business coverage, assumptions and unresolved decisions. The demo builder separated entity creation, form-driven ledger setup and verification. Treat those as design inputs. Check current target capabilities before choosing entity or form actions.

A failed read is unknown, never evidence of absence. A timed-out write requires a fresh read before any retry. Existing records with a conflicting name, country or ledger require review. Never copy a customer's source plan, run log or environment credentials into a community blueprint.

The local starter covers model creation and inspection. The connected deployment proof is outstanding. The progress view should count verified settings separately from defined settings.
