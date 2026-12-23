# Sample process documents

Sixteen invented process documents, one for each Business Process Catalog area, so everyone tests document import and blueprint generation on the same data. Nothing here is real: the people, numbers and policies are made up for testing, and the company names are the fictitious ones Microsoft uses in its documentation, such as Northwind Traders and Litware, Inc.

Each document describes the same process as the template of the same name, written the way a team would write it. The shapes differ on purpose: numbered SOPs, checklists, step paragraphs, runbooks with a payload, step tables and plain prose. Some are also provided as Word and PDF files, so import is tested on all three formats.

| Area | Document | Shape | Formats | Steps |
| --- | --- | --- | --- | --- |
| Source to pay | [AP-SOP-014 Vendor Invoice Exception Triage](source-to-pay/invoice-exception-triage.md) | Numbered SOP | md, docx, pdf | 8 |
| Acquire to dispose | [FA-SOP-007 Capital Asset Acquisition and Capitalization Review](acquire-to-dispose/fixed-asset-acquisition-approval.md) | Step paragraphs | md, docx | 9 |
| Order to cash | [AR-SOP-009 Sales Order Credit Hold Release](order-to-cash/credit-hold-release-review.md) | Numbered SOP | md, docx | 9 |
| Record to report | [GL-SOP-021 Month-End Reconciliation and Journal Review](record-to-report/period-close-journal-variance-review.md) | Numbered SOP | md, docx, pdf | 9 |
| Project to profit | [PRJ-SOP-006 Project Budget Overrun and Change Request Review](project-to-profit/project-budget-overrun-review.md) | Step paragraphs | md, pdf | 8 |
| Plan to produce | [QA-WI-012 Quality Hold Recovery](plan-to-produce/quality-hold-recovery.md) | Narrative prose | md, docx | 10 |
| Design to retire | [ENG-WI-004 Engineering Change Order Impact Review](design-to-retire/engineering-change-order-review.md) | Narrative prose | md, docx | 8 |
| Forecast to plan | [DP-CHK-008 Demand Forecast Variance Checklist](forecast-to-plan/demand-forecast-variance-review.md) | Checklist | md, pdf | 9 |
| Inventory to deliver | [WH-RB-003 Cycle Count Variance Reconciliation Runbook](inventory-to-deliver/cycle-count-variance-reconciliation.md) | Runbook with a payload | md, pdf | 8 |
| Concept to market | [PM-GATE-002 New Product Launch Pricing and Costing Readiness](concept-to-market/product-launch-readiness-gate.md) | Step table | md, docx, pdf | 8 |
| Case to resolution | [CS-SOP-017 Customer Billing and Return Dispute Triage](case-to-resolution/customer-return-dispute-triage.md) | Numbered SOP | md, pdf | 9 |
| Prospect to quote | [SL-GATE-005 Non-Standard Quote Margin and Discount Approval](prospect-to-quote/nonstandard-quote-margin-approval.md) | Step table | md, pdf | 8 |
| Service to deliver | [FS-WI-010 Critical Work Order Parts and SLA Dispatch](service-to-deliver/field-service-parts-dispatch-review.md) | Narrative prose | md, pdf | 8 |
| Rent to return | [RN-CHK-004 Rental Return Inspection Checklist](rent-to-return/equipment-rental-return-inspection.md) | Checklist | md, docx, pdf | 9 |
| Hire to retire | [HR-CHK-006 Employee Equipment Request Checklist](hire-to-retire/employee-equipment-request.md) | Checklist | md, docx | 9 |
| Administer to operate | [IT-RB-009 ERP Security Role Access Review Runbook](administer-to-operate/erp-security-role-access-review.md) | Runbook with a payload | md, docx | 8 |

## What is next to each document

- `<name>.expected.json` lists the steps a reader should find: the role, the system, whether it is a step, a decision or an approval, and the exact passage that supports it. The evaluation scores a generated blueprint against it.
- `<name>.case.json` is a ready-made trigger input (`caseDetails`) for testing the deployed workflow in Copilot Studio.
- `manifest.json` lists every file with its size and SHA-256, so a change to the data set is visible.

## Using them

1. Start the app, open the **Sources** drawer and upload any `.md`, `.docx` or `.pdf` file.
2. Generate a blueprint from it. The user guide describes the local parser and the Copilot-hosted generator.
3. Compare the result with the template of the same name in the catalog.

## Keeping the data set consistent

These files are generated. Do not edit them by hand. Change the specification in `app/server/sample-pack/specs/` and run:

```
npm run samples:build --prefix app
```

`npm run samples:build --prefix app -- --check` fails when a file on disk differs from what the specification produces, and the tests run the same check.
