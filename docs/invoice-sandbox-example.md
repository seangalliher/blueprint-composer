# Prepare the supplier invoice sandbox test

This is the proposed test for [#183](https://github.com/seangalliher/blueprint-composer/issues/183). The plan and visibility checks have synthetic coverage. No live company has been verified with this procedure. Record each result privately against the company revision, sandbox, exact workflow version, owner and time.

## Before creating anything

Open the company’s Source to pay invoice process. Choose **Build → Check Finance connection → Plan a sandbox example**. Start with a newly provisioned company and a current matching Finance comparison. Check the legal entity and sandbox on every connection. A placeholder lookup company and a seeded demonstration company are both out of scope.

| Review | What the test owner needs to establish |
| --- | --- |
| Shared references | Confirm the chart, calendar and USD currency are available. Confirm the intended ledger assignments for this legal entity separately. |
| Company setup | Check ledger, account structures, dimensions, period, vendor group, posting profiles, purchasing and invoice matching controls, and the numbering rules in effect. Review [number sequence scopes](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/fin-ops/organization-administration/number-sequence-overview). |
| Vendor | Identify the synthetic vendor and its invoice account. Verify its vendor group and address, currency and tax requirements. See [vendor account setup](https://learn.microsoft.com/en-us/dynamics365/supply-chain/procurement/set-up-vendor-accounts). |
| Order | Confirm the line is permitted for an appropriate released item or expense category, including any required dimensions and units. See [purchase order creation](https://learn.microsoft.com/en-us/dynamics365/supply-chain/procurement/tasks/create-purchase-order). |
| Side effects | Check sandbox automation, integrations and notification settings. Stop if preparation could post, pay, submit for approval or send messages. Obtain separate authorization for any changes. |

This is a candidate dependency list. Track which settings were actually required in the target version. Avoid modifying global policies to force the test to pass.

## One repeatable example

Use the built-in manufacturing example, US small orders, seed 1, Missing evidence. Plan one vendor DEMO-V-1, one purchase order DEMO-PO-1-3 with one line of ten brake assemblies at USD 25 each and one invoice DEMO-INV-1-3 for USD 250. No product receipt or internal test note is planned. The local sample is a proposal only. Use a permitted test date and the actual issued IDs when Finance assigns numbers.

1. Choose **Check example IDs** after reviewing the account. The optional experimental check looks up only the proposed keys in the new company. Keep the result private. Any visible key requires reconciliation. No visible row is insufficient to establish availability. Confirm visibility and check assigned identifiers separately. Never overwrite or repeat an uncertain creation.
2. Have an authorized sandbox owner establish the records through a supported process. Verify the draft header has a nonempty reference and invoice account and matches the order and USD currency. Require a matching status row with the same account, Pending and ContainErrors. There must be exactly one order line. A missing receipt alone does not establish the error. A failed import can remain in staging, as described in [Microsoft’s invoice exception guidance](https://learn.microsoft.com/en-us/dynamics365/finance/accounts-payable/vendor-invoice-automation#exception-processing). Stop if the required state cannot be verified. Never edit internal status fields to manufacture a pass.
3. Independently verify access to the invoice’s internal notes and absence of the exact name PBC TEST DEMO-INV-1-3 on that header, substituting the actual invoice number if needed. Record that observation before running. Stop on hidden notes, incomplete data or an unexpected match.
4. Enter the actual IDs in Composer. After confirming the sandbox and signed-in account, choose **Check records and identity** for the separate Finance reader. It checks the header reference and compares both invoice account fields in memory. A basic **Check records** result leaves these fields unverified. Both options skip attachments. To include the independent check, expand **Also look for the test note** and choose **Check records and test note** instead. It checks identity first, then queries attachment metadata by exact test name in the selected company. It compares the header in memory and requires a single internal Note. A conflict, incomplete response or unavailable entity requires investigation. Empty results mean the marker was not visible. Verify access before interpreting that result. The lookup never selects a Studio expectation for you. Stop if identity cannot be confirmed. Record whether each entity and enum is supported. Validate the workflow against the same sandbox in Studio. Review its target, finance connection and readback before authorizing the controlled run. Choose **No matching test note** only after independent verification.
5. Compare observed and expected outcomes. Verify disabled status separately in Studio. Reopen Composer and compare Finance history with the saved Studio receipt. A draft, a definition validation, a missing row or a successful shutdown alone cannot demonstrate execution.

## Test the receipt route

The desktop keeps Finance setup, comparison and invoice responses open past the ordinary idle limit so that a slow readback can finish. This does not extend an approval. If the connection closes during submission, inspect the existing attempt before doing anything else.

The optional invoice and example ID checks allow up to 90 seconds for Finance to respond. Composer validates and discards optional [query links](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/copilot/mcp/mcp-deep-links). A link alone cannot verify a record. A timeout or unsupported result leaves the check inconclusive. No request is repeated automatically.

Before reviewing Studio, you can choose **Check invoice and order in Finance** and sign in. Expand **Check the missing receipt example** to opt into a separate read of the sample line and receipt keys. Composer checks the draft and processing records, their invoice accounts and a single order line with numeric quantity 10 and price 25. It then requests only the company and original order key from receipt rows for this order. It does not check delivered quantities or read a test note in this step.

Stop if a receipt is visible, the line differs or the result is inconclusive. A hidden receipt and a missing receipt can look identical. Confirm visibility independently for both connections and check the internal note separately. This inspection neither selects a route nor starts Studio.

The default Studio check only looks for the test note after checking the invoice, status and order identity. For this example, independently confirm the single order line has quantity 10 and purchase price 25, no receipt exists, no matching test note exists and the workflow connection can see receipt records in this company. Leave the option off if these conditions are uncertain.

Before validation, select **Also test missing receipt routing**. Review the exact sandbox and the additional fields that Studio can retain. The verified definition checks the example quantity and price, then queries receipt rows for that company and order. Choose **No receipt or matching test note** only after independent review. The test never requests receipt contents beyond company and original order number. It cannot verify the invoice amount, match received quantities or settle the exception.

- No receipt returned routes the investigation to Receiving for delivery confirmation. A lack of visibility can produce the same result.
- One matching receipt routes the case to Accounts payable for quantity review. That is an unexpected result for this example, even when the note check matched.
- Multiple rows, incomplete results, a changed price or quantity, or missing run evidence leave the result inconclusive. Review the existing run before taking any action.

The workflow only records advice. No one receives a message. Studio support for the receipt query and its field representations still requires a connected test.

## If a test stops unexpectedly

**Previous Studio checks** includes the latest 50 drafts for this company plus older test requests whose shutdown remains unconfirmed. A recorded result can still need a shutdown check. The process view filters this same history to the selected process. Review the company view for warnings across processes.

Reopen the company and check **Finance configuration → Previous Studio checks**. Composer saves the request before activation and records the run request, note observation and confirmed shutdown separately. These entries do not contain the invoice or order number. A request only shows intent. A note observation alone cannot prove shutdown. If the workflow state is uncertain, check the linked workflow in the original sandbox immediately and disable it if active. If creation stopped before the link was saved, use the generated workflow name in the recovery notice to search Studio.

Check the run history before acknowledging recovery. Acknowledgment clears the local warning. It does not run, disable or verify a workflow, or turn an interrupted test into a completed receipt. Never repeat an uncertain request.

## Retention

Maintain a private list of created record IDs, workflow, owner, creation date, agreed retention and dependencies. Record pre-existing objects separately. Do not delete shared records or accounting history. Any cleanup needs its own dependency review and authorization. If submission or shutdown is uncertain, inspect the existing object before taking further action. Publish only redacted results.
