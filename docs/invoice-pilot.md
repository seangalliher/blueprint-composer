---
title: Vendor invoice exception resolution
description: Rehearse a single AP review in Procure to Pay with a read-only snapshot.
---

# Vendor invoice exception resolution

Start in **Processes → Source to pay → Vendor invoice exception resolution**.
The AP manager wants to reduce the minutes from opening an exception to having
a brief ready for review. Compare a manual review with an assisted one and
include the time to check the brief. Count corrections as well as minutes.

## Compare two price rules locally

Choose **Start with a procedure → Try vendor invoice exceptions → Compare
price rules for step 4**. The example has one unit, matching quantities,
no prior posting and a $100 order billed at $101.50. With a 2% limit AP
continues routine review. Select 1% to route the same line to the buyer.
Both policies flag a total price difference above $100. An exact match to
a limit does not exceed it.

Edit the synthetic USD prices and whole-unit quantities to compare both
routes. Try $101 per unit for 101 units ordered, received and billed. Both
rules send the $101 total difference to the buyer. Lower all three counts
to 100 and both continue routine review. A prior posting takes precedence
over quantity and price checks. A short receipt takes precedence over price.

Expand **Use this example in Studio** to select the Case details JSON for
a separately authorized supplied-data test. The preview does not read ERP
records or start a run. It saves the selected policy only. Leave the price
and quantity fields free of real business data.

**Save 1% process** creates a separate blueprint and process for the
supplied-data workflow. Reopening it preserves the stricter rule. Saving
the same preset again reuses the unchanged process. Any edits to the
reviewed mapping require a new review. This local comparison does not
connect to Finance or change an existing Studio workflow. The guided
Finance duplicate check remains separate and uses the standard pilot.

## What the Alpha demonstrated

| Question | Evidence | Limit |
| --- | --- | --- |
| Did the Finance check find an existing marker? | One authorized live sandbox run confirmed it through action evidence. The workflow returned to Draft and a separate session confirmed its state. | A fresh workspace used the packaged runtime. Interactive Windows Setup was tested separately. |
| Does a price rule affect routing? | Two independent Studio workflows received the same synthetic $101.50 invoice line against a $100 order. The 2% case took routine review and the 1% case requested investigation. Both returned to Draft. | Supplied line data only. Neither test queried Finance. |
| How does the guide handle an interrupted start? | Simulated service tests covered lost responses, partial history, wrong company, stale connections and replay prevention. | Simulations cannot establish live service behavior for every failure. |
| Is a supervised note safe to retry? | The experimental compiler checks the approved note and record versions. | No atomic guarantee across concurrent runs. Reconcile in Finance. Do not retry an uncertain write. |

See [the pilot evidence log](https://github.com/seangalliher/blueprint-composer/issues/20).
The read-only and price experiments tested separate paths. They provide no
measurement of time saved, production readiness or business impact.

## Connected pilot · read-only Finance check

For a guided duplicate check, choose a sandbox invoice that already has a
Composer test note. Review the signed-in account, environment, legal entity,
invoice, order and Finance host. After validation, create one manual draft.
Only with separate permission to use credits and activate that draft, choose
**Activate, check once and disable**. Keep Composer open.

The only accepted input is `CHECK/<invoice>`. The new definition reads the
invoice header, status, order line and matching internal note. It checks company
and identity before accepting a match. Zero notes is a negative result.
Multiple matches, conflicting fields or incomplete run evidence cannot confirm
a result. The definition contains no agent, approval or write operation.
Use one owned Finance connection. An agent or Teams connection is unnecessary.

An incomplete connection list blocks the connection check. If Studio returns
only part of the run history, Composer cannot establish that the draft has
never run. It stops before activation. If history or action evidence is
partial after starting, Composer attempts to disable the workflow and keeps
the recovery reminder. Conflicting environment, workflow or run identifiers
also stop verification. Check the workflow and its full run history in Studio.

A confirmed result needs the matching run ID, revision checks, successful
reads, passed guards and exactly one successful marker branch. The service
may confirm revision through a post-dispatch check rather than an executed
revision receipt. No second run is started to resolve missing evidence.
Confirm the result and **Workflow disabled · Draft**. If interrupted, inspect
the named workflow in Studio, disable it if active, and reconcile its run
history before clearing recovery. **Portfolio** shows the generated name
when available and links to the workflow if its saved Studio address is
valid. For a missing or incomplete entry, check the sandbox directly.
If the earlier check is still busy, keep Composer open. Choose **Refresh**
when it finishes. A restart or a newer interruption invalidates an old
confirmation. Review the latest entry before confirming again. This only
clears the local reminder. It does not disable anything or verify a run.
Never repeat a test to resolve an unknown outcome. A duplicate check does not verify the supervised write path.

## Experimental supervised note

Newly compiled supervised definitions check the company returned by Finance
for the invoice header, processing status and purchase order before and after
approval. An OData next link stops the review because another page could
change the decision. The guided duplicate branch accepts a single internal
Note with the expected company, header and marker. Ambiguous or inconsistent
rows stop the run. After creation, verification also compares the returned
text with the approved note. A failed verification requires manual review
before any retry.

These changes have synthetic compiler coverage only. The earlier connected
test below used a prior definition. Existing Studio drafts stay unchanged.

This sandbox specialization covers a pending USD draft with a processing error,
one PO line, no returned invoice lines and no returned receipt. Missing rows
are a reason for investigation. They do not prove that goods never arrived.

1. The manual input must match the configured invoice. Finance supplies the
   invoice header, processing status, order, lines, receipts and existing notes.
2. An inline agent drafts a review question in the run history. The private
   Teams card shows the exact template-based internal note. The agent cannot
   pick the recipient or modify the text written to Finance.
3. Only an explicit approval from the configured Teams identity proceeds.
   The flow repeats the Finance reads, checks for the existing marker and
   compares ERP fields and OData versions before creating the note.
4. The workflow performs a single create with connector retries off and reads
   the note back by header and marker. Inspect the Verify step for text,
   restriction and type. A failure after Create_note needs reconciliation
   in Finance before considering another run.

The [connected compiler](../app/server/studio-mcp/invoice-note.ts) takes a
reviewed pilot definition, scoped connector bindings and one explicit target.
The operator used the Studio bridge for this deployment. Standard draft
generation and the offline command below do not provision this connection
or grant write access. Never commit bound payloads or live run data.

### Which system is responsible?

| Decision | Where it happens | What the pilot establishes |
| --- | --- | --- |
| Investigate the mismatch | Agent and workflow | A proposed question and routing decision |
| Authorize the exact note | Teams response checked by the workflow | A workflow approval for that text and identity |
| Create the note | Finance connector using PostItem | A scoped record creation attempt. Reconcile against Finance before retrying. |
| Post an invoice or pay a supplier | Outside this pilot | No authority or evidence for either operation |

The workflow checks the approval and re-reads the invoice. A successful
connector response cannot establish that Finance independently enforces the
same approval rule or prevents concurrent duplicate submissions. Keep those
controls unverified until the system of record supplies evidence. See
[governed business actions](https://github.com/seangalliher/blueprint-composer/issues/121).

### Connected test evidence

The first run verified the Teams response and stopped before writing because
the connector assigned a different ItemInternalId on the second read.
The revised comparison omits that transient value and retains the ERP version.
A fresh approval passed. Finance returned HTTP 201 and a separate list query
found one internal Note matching the approved text and invoice header.
The workflow was then disabled and the saved definition verified.

The demo account approved the sandbox test. Production segregation of duties,
a real rejection run, and atomic duplicate protection across concurrent runs
remain untested. Keep the pilot single-run. The note records the next action.
AP still needs to investigate and resolve the underlying exception.

## Prepare the offline snapshot example

After [local setup](../README.md), stop the app and run
`npm run pilot:invoice --prefix app` from the repository root. Restart Composer.
This imports the [eight-step SOP](../samples/process-documents/source-to-pay/invoice-exception-triage.md)
and its reviewed decision mapping into the local catalog. Repeating it checks
the existing record. A changed source requires a new mapping. Importing another
document alone never grants permissions or infers executable finance policy.

Open the blueprint and inspect step four. The question in the diagram is
whether investigation is needed. Yes means investigate. The SOP describes
the matching check in positive terms, so use the computed route if the agent
paraphrases the yes/no answer ambiguously. Only the line check and review
brief run in Studio. A person checks the invoice identity, vendor, currency,
dates, prior totals and other lines and makes the final decision.

## Try the manual trigger

Use the existing link under Workflows if the pilot is already registered.
For a new sandbox use the Studio MCP transport, validate the draft and review
its definition before creating and publishing it. Use only approved test data.
Supply this synthetic JSON as the **Case details** string.

```json
{"source":"Synthetic short receipt","currency":"USD","ordered":100,"received":95,"billed":100,"poCents":1500,"invoiceCents":1500,"posted":0}
```

Expect Receiving to reconcile five units. Change received to 100 for routine
AP review. A positive posted quantity takes precedence and sends AP to check
prior postings. It never establishes duplication. A price difference above
2% or USD 100 goes to the buyer after the quantity check. These illustrative
limits are not a company's matching configuration. Use whole positive units,
integer cents per each and a known posted quantity. Invalid JSON or missing
fields can fail the run. Never interpret failure as clearance.

For a demo record, sign into PAC for the sandbox and run
[Read-InvoiceCase.ps1](../tools/Read-InvoiceCase.ps1) with -Environment
(the Dataverse URL), -Company, -PurchaseOrder and -Lot (inventory transaction).
It reads five Finance virtual tables and prints only the case JSON. It requires
one row per query including a prior posting, USD per each and simple decimal
formatting. Stop on split lines, unexpected units or missing data. Verify the
source in Finance before copying. This is a point-in-time snapshot and can
become stale. The workflow does not fetch or update ERP records.

## Sandbox evidence

Three manual runs succeeded on 21 December 2026 Mountain time. The actual
demo snapshot routed to AP for a prior posting. Two variations removed the
posting and exercised routine review and a short receipt. Studio returned human
review required and no execution in each brief. The first run exceeded the
client wait. Check run history before another start. The saved workflow was
disabled and read back as Draft. Those runs did not test price routing.
The later synthetic comparison above tested the two price thresholds separately.
After these runs, the local prompt was revised to lead with the computed route
and omit yes/no shorthand. That wording has not been run in Studio.

These three snapshot runs issued no approval requests or writes. The separate
connected test above exercised the supervised internal note path.
