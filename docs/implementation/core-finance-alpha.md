# Core Finance company blueprint · Alpha proof

[Release test #168](https://github.com/seangalliher/blueprint-composer/issues/168) · [Company setup #122](https://github.com/seangalliher/blueprint-composer/issues/122) · [Decision 123](../architecture/decisions/AD-0123-finance-company-starter.md)

The model is the review surface. Use business paths to explain why a setting exists. Use the configuration sequence to decide when a step can run. Several paths can depend on one shared setting. A controller reviewing the ledger should see the same value as an AP owner reviewing invoice matching.

## Product goal · Define and manage the company in Composer

The company model expresses the desired state of a business. A functional owner should be able to change the design, review its impact, approve it and verify the result without opening each target application's setup screens. This includes the Finance foundation, workflows, apps, agents and skills. Users still control authentication, consent and business approvals. A blueprint references identities and connections by role and never carries credentials.

For the Alpha, demonstrate this within the supported Core Finance baseline and one invoice workflow. If the operator must manually configure a required setting in Finance or Studio, the demonstration has a gap. Show it on the model and keep the release requirement open. A dependency outside the baseline should be disclosed before anyone applies a plan.

## Walkthrough for the review build

1. From Home choose **Explore blueprints**, **Company blueprints and shared processes**, then **Start with Core Finance**. Pick a new company code, owner and country. Optionally choose **Review saved sandbox**, verify the host and ID and select **Use**. Saving validates the reviewed mapping again and copies only the environment ID. A changed mapping requires a new review. Confirm the paths and replace the example ledger references.
2. Open the saved model. Expand the legal entity and ledger. Inspect the planned chart, currency and calendar. Review the source version separately from the editable company revision.
3. Use **Core setup** to identify the intended environment, complete the proposed legal entity and confirm local controls. Save the design and reopen it. Check progress against that exact revision.
4. Stop before live work unless the following proof is available. Local saves and example defaults cannot attest to target readiness.

### Review account structures

In General ledger, open Account structures and enter one name per line. For an existing company, compare a manually recorded list in Core setup. Review account structures lists each name with its status. Names can contain commas. Repeated names and differences in capitalization need review. The initial ledger receipt does not confirm these assignments.

### Review number sequences

Open **Core setup → Number sequences**. Record the module, reference, scope and planned sequence code. A company or legal entity reference uses this model's target. Specify the unit for operating unit scope. Review shared sequences with the other companies that use them. The same reference can have different assignments in separate units.

For an existing target use **Compare recorded settings**, identify the source and date, then add recorded assignments. A missing entry stays unchecked. A mismatched code or ambiguous spelling needs review. Changing the target clears observations. The company revision retains the plan. The four-field Finance template excludes these local assignments.

The current editor does not cover fiscal period variants, execution of the setup wizard or live readback of assignments. Manual comparison cannot establish transaction readiness.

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

See the [proposed company setup order](company-setup-order.md) for independent checks, the General ledger prerequisite and a repeatable offline test.

## Lessons from prior implementations

The earlier designer grouped actions by phase and owner. The configuration plans added business coverage, assumptions and unresolved decisions. The demo builder separated entity creation, form-driven ledger setup and verification. Treat those as design inputs. Check current target capabilities before choosing entity or form actions.

A failed read is unknown, never evidence of absence. A timed-out write requires a fresh read before any retry. Existing records with a conflicting name, country or ledger require review. Never copy a customer's source plan, run log or environment credentials into a community blueprint.

The local starter covers model creation and inspection. The connected deployment proof is outstanding. The progress view should count verified settings separately from defined settings.

## Experimental sandbox legal entity step

**Check prerequisites** is an optional read-only action after sign-in. It queries the exact legal entity and ledger keys plus the proposed currency, calendar and chart. Each result describes visibility to the signed-in account. Access restrictions can hide existing records. A result is local to this review and cannot satisfy a deployment check. The five reads share a 90-second limit. After the local API accepts the prerequisite request, its socket allows 120 seconds for the response. The desktop server keeps its default 15-second idle limit for ordinary requests. Sign-in expiry and the one-use confirmation still apply. A timeout, changed mapping, changed revision or invalid response discards the result without retrying. A stopped lookup can identify the connection phase, tool definition, response format or key under review. Messages use local labels and selected HTTP statuses. A stopped check provides no evidence about whether a company exists. The prerequisite reader now accepts and discards the optional [Dynamics 365 ERP MCP query citation](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/copilot/mcp/mcp-deep-links) in `Result.DeepLinks`. Only a validated row in `Result.Value` counts as a visible key. No links are opened or saved. Synthetic tests cover this response variant. The installed sandbox walkthrough verified prerequisite visibility, a single legal entity creation, independent identity readback and duplicate prevention after restart. Format errors now distinguish invalid JSON, unexpected fields, the row list, multiple rows, citations and success flags using fixed descriptions. Do not infer availability or retry automatically.

The review build contains a separate opt-in creation step. Its tests use a simulated Finance server. No new company has been proven in a connected sandbox by this implementation. The standard direct comparison and company-code lookup remain read-only. This step does not use the Copilot Studio connection.

- Save the company code, business owner, ledger references, target environment and complete proposed identity in Core setup. Resolve duplicate company codes before using this path.
- From the company model expand the direct Finance comparison. Inspect the registered sandbox and sign in. **Inspect company** reads the exact code, company identity and country. If unseen, it checks the ledger key and currency, calendar and chart references. A missing reference, unsupported contract, existing entry or ambiguous response stops creation.
- Review the exact name, language, street, city, state, postal code and address region sent with the company code. The address country ID is a Finance reference. The country code is a separate two-letter ISO value checked on readback. Confirm both against sandbox metadata. Do not use real personal information for the test.
- The operator must verify access, permissions, metadata and code availability independently. Explicit confirmation and retyping the code are required. The review expires in two minutes or sooner if the session or permission expires. A new inspection runs before submitting the single record.
- Legal entity preflight has 30 seconds. Once reserved, the single creation call has its own 90-second limit. After acknowledgement, a separate connection checks the fields with a fresh 30-second limit. Cancellation and scope checks still apply. An uncertain local receipt may include a fixed failure category for troubleshooting. No service text or unknown field names are retained. Earlier receipts without a category remain unresolved. A timeout cannot tell you whether Finance committed the change.
- A creation response must report one success. If Finance includes a batch summary, it must specify Create, one request and zero failures together. If the summary includes `CreatedEntities`, it must be a single OData URL for the reviewed host and exact LegalEntities key. Composer compares the literal reference in memory without following or saving it. Partial summaries, warnings, unexpected fields and nonempty errors leave the submission unverified. A newer parser cannot recover a discarded response.
- Only a positive create response and matching independent readback count as confirmed. Pending, acknowledged or uncertain results block further submissions to the same company code and host or environment in this workspace. For an acknowledged submission on the same revision, sign in and choose Inspect company or Inspect initial ledger. Composer confirms the saved acknowledgement locally only when a fresh read matches all required fields, the host, tenant, company and design still match, and the receipt is unchanged. This inspection sends no create or save operation. Build history shows the verification time. Compare Finance again after recovery before testing the invoice workflow. A pending or uncertain submission without the acknowledgement remains blocked even if a record matches. Never delete the reservation or switch workspaces to retry. A matching record alone cannot attribute its creation to Composer.
- Later setup includes localization, time zone, address description and purpose, ledger, structures and number sequences. The identity step does not create these. These gaps keep #168 open.

### Optional test session for prerequisite reads

Installed Composer still signs out after one check. For a **source-only test** on Node 24.4 or later, build the app, then run the following from `app` with the folder containing an approved `erp-mcp.json` and an available local port.

```sh
node --import tsx server/test-support/finance-preview.ts --reuse-prerequisites "<mapping folder>" 48983
```

Open the printed loopback address. The launcher copies only the sandbox mapping into a disposable workspace. Save a new Core Finance model against that mapping. In its preflight review, confirm the sandbox and sign in. Review the account before choosing **Check prerequisites**. No other Finance operation is enabled in this test session.

For each separately authorized repeat, review the connection and select **Sign in to Finance** again. The test process reuses the same account in memory until 15 minutes after authentication or earlier token expiry. Review the account again and choose **Check prerequisites** once. A failed check never retries itself. Each confirmation is single-use. The normal five-minute deadline for an individual check still applies.

Stop the launcher to end sign-in and remove the disposable workspace. Closing the browser alone may leave the process running. Canceling an active review, requesting a different Finance operation or detecting a changed mapping or saved revision ends reuse. Restarting requires a fresh sign-in. No refresh or disk credential cache is used. A test session cannot provide installed Alpha proof.

### Test operator boundary

The current build fails closed without the [direct Finance mapping](../alpha-preview.md#finance-sandbox-registration). Ordinary read-only users should leave this feature disabled. For a separately authorized disposable sandbox test only, an operator may place a private erp-sandbox-create.json beside erp-mcp.json. It is a local opt-in safety check, not a substitute for Dynamics permissions or organizational approvals. An administrator must independently confirm the target is nonproduction and the tenant and environment map to that exact host. Use a temporary least-privilege test account. Do not grant a read-only comparison account write access.

The file must have exactly six properties. The target is the exact registered mapping object, company is the local company UUID, revision is the saved integer design version, entity is the uppercase code, account is the exact signed-in user name and expires is a UTC ISO timestamp no more than one hour ahead. No defaults, tokens or wildcards. Remove after the authorized test. Protect local workspace backups. This test-only setup is not the intended end-user authorization experience.

## Initial ledger for a newly created entity

This experimental step supports only the exact saved revision for which Composer recorded both an acknowledged creation and matching identity. An independent enablement file named erp-sandbox-ledger.json uses the same six properties as the legal entity permission. The creation permission alone cannot authorize a ledger. Leave both files absent for ordinary use.

1. From the company model, use Finance setup and comparison. Sign in for a fresh operation and choose **Inspect initial ledger**. Review the company, environment and tenant.
2. Review the chart, calendar, accounting currency and reporting currency together. This starter assumes identical accounting and reporting currencies. If that is unsuitable, stop. [AD-0127](../architecture/decisions/AD-0127-managed-company-objects.md) covers the lifecycle of objects in a managed company. The first setup action supports an absent ledger or a single existing ledger whose four fields are all empty. A partial or conflicting configuration requires a separate update plan. A matching row alone cannot confirm a Composer submission.
3. Review the observed state and type the company code. **Configure ledger** applies to the existing empty row. **Initialize ledger** requires independent confirmation of absence. Composer rechecks identity, the ledger and reference values, reserves the operation and opens the Ledger form in the new company. Opening the form may leave an empty ledger even without a save. Treat opening it as a possible write. Composer checks the identity and reads the ledger again through independent connections before the first lookup. The reviewed starting state must still match before opening the form. Opening it may turn absence into one empty row. After opening, the observed state must remain unchanged until save. The four lookups must each resolve uniquely, including when filtering returns unrelated rows. A failed lookup ends the session without saving.
4. After checking again for a competing ledger, Composer requests one save and checks the response identifies the Ledger form. It reads all four ledger values from a separate connection. Ambiguity blocks another submission. Confirmed ledger values alone do not mean that account structures, number sequences or the invoice process are operational.

A sandbox diagnostic initially found no ledger. After opening the form, a separate read found a ledger with four empty settings. The diagnostic made no selections and sent no save. The cause remains unproven. Never use the form as a read-only probe. Use **Inspect initial ledger** to review the record. **Ledger setup is incomplete** means Finance returned a ledger with all four settings blank. The values below the warning are the proposed settings. A reviewer with a current ledger permit can configure those settings after fresh inspection. Do not retry an uncertain operation, delete the ledger or clear a reservation.

For Finance sessions with row identity support, Composer checks the lookup's session, company, parent form and parent field. A reference group may prevent typing but still offer a lookup. Composer uses [Finance lookup tools](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/copilot/copilot-mcp) only. It resolves the field's technical column to its displayed label, filters incomplete pages and requires one exact match on a complete page. It sends the row ID with the row number so Finance can reject a changed row. The private receipt records which phase failed without saving service content. This information cannot release a reservation.

In an isolated sandbox investigation with a previously verified empty ledger, Composer resolved all four proposed references through separate lookup sessions with selection and save disabled. This does not establish permission to select a value or proof of a saved configuration. Selection, save and independent confirmation remain simulated until the installed journey passes #168.

When the legal entity is confirmed and the ledger is still unconfirmed, Composer saves the latest inspection finding and time in the local workspace. Reopen the company before adding processes to see the finding on **Record to report** in either Building or List. **Review ledger** opens the saved history without contacting Finance. A change to the design, dependencies, sandbox mapping or submission state hides the earlier finding. Only a fresh inspection can evaluate the current ledger. A saved finding cannot authorize a change or verify deployment.

## Reopen and reconcile

Build history in the company model reads local evidence only. Refresh local history after an interruption. A confirmed step reflects a positive save acknowledgement and a matching readback at setup. Pending, uncertain and acknowledged-only submissions need reconciliation. Do not repeat a write. Earlier revisions and changed dependencies are labeled historical. If the configured target cannot be established, no receipt is displayed as current.

A later Finance comparison is a separate observation. A difference can coexist with a confirmed setup. Review the changed value before continuing. A comparison alone proves neither creation nor permission to create. The user can revisit the model without signing in. Refreshing local history never starts a live ERP query.

## Add the first invoice process

In the company tree, expand **Source to pay → Vendor invoice exceptions**. Choose **Save and review blueprint**. This saves a shared local copy of the bundled invoice collection once per pack revision. Reopening it returns to that shared design, which may have been edited locally. Review the steps and requirements before adopting it.

Check the destination company, choose **Review for** that company, supply local ownership and review details, then create the company draft. Its workflow links and approvals start empty. Return to **Finance configuration → Review changed dependencies** to review the company again. Adding a process changes the model and does not authorize deployment. No ERP or Studio request is needed to add this draft.

## Validate the Finance connection for an invoice draft

The invoice reader supplies the selected company to Finance, includes the same company in the SQL filter and validates each returned company key. Finance can strip that redundant filter and append a fixed note that the company parameter takes precedence. Only this exact note is accepted on those scoped queries. Other messages and unexpected rows stop verification. Empty results do not establish permission or authorize creation.

Open the adopted invoice process and select **Build → Check Finance connection**. The default experiment checks for a duplicate note. The optional missing receipt route also checks one purchase order line and receipt visibility. The rest of the collection still uses manual inputs. Validation itself creates no draft. Creation and a single sandbox test are separate choices.

- Keep the imported starter and adopted steps unchanged. Review changed company dependencies and save the new design. The initial entity and ledger receipts must both be confirmed for this company and still match its identity and ledger plan.
- Compare Finance from this revision. All four settings must match within the previous 15 minutes. The comparison does not verify the sandbox invoice exists.
- Check the comparison expiry shown under Build. If it expires, return to Finance setup for a fresh comparison. If a Studio draft already exists, inspect it before starting a new validation. Expiration never deletes a draft or repeats an operation.
- Enter a sandbox invoice and purchase order identifier. Review the Studio identity and Finance hostname before sending the identifiers to Studio. Only the saved company code is used. The installed Studio connector and the local ERP registration must point to the same sandbox.
- Composer verifies the owned Finance connection and the returned workflow definition, then checks the connection and model again. Validation creates no reusable approval. The new company still requires suitable test data and separate authorization for a connected run.

### Optional controlled test

1. Confirm the sandbox, displayed workflow name and reference. **Create draft in Studio** sends the validated definition once and reads back its definition, revision, environment and connections. Opening an existing receipt never authorizes a new run.
2. Select whether the invoice should already have the test note. Only choose **Activate, run once and disable** for an authorized test. The run can consume credits and retain identifiers in Studio. Composer checks that the workflow has no previous runs, checks the active revision and requests one run. It checks for deactivation separately.
3. Reopen the company's invoice process under Build. Previous Studio checks show historical outcomes for that company and process. A shutdown confirmation does not imply the result matched. A draft without a run receipt requires inspection in Studio. If an operation is uncertain, reconcile it before continuing. A fresh validation does not resume a prior draft.
4. The optional [missing receipt route](../invoice-sandbox-example.md#test-the-receipt-route) records a reviewer recommendation alongside the duplicate note result. If Finance reports another page of invoice headers, statuses, purchase order lines or matching notes, the workflow stops without making a duplicate determination. It does not post, pay, write a note or send a message. It does not establish that the entire invoice exception workflow has been deployed.
