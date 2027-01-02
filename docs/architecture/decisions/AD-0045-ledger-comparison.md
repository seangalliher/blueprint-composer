---
title: Compare owner-supplied ledger results with the company design
status: Accepted
---

# AD-0045 · Compare owner-supplied ledger results with the company design

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 49cc93a13ab0d180c7d6897aaf9107e103e1ba24
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Composer sends no request in the pasted comparison. AD-0049, AD-0055 and AD-0123 cover connected checks.
- Delivery status: Local comparison only. Authenticated service reconciliation remains open.
- Dependencies: [AD-0044](AD-0044-step-requirements.md) and [#122](https://github.com/seangalliher/blueprint-composer/issues/122).

## First Implementation Slice

For an existing legal entity, generate a bounded [OData](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/odata)
read of the Ledgers collection. The owner confirms the Finance host belongs to the
selected environment in Power Platform admin center and uses their own browser session.
Composer handles no credentials. Only support public cloud operations.dynamics.com
hosts and simple entity codes in this first version.

Check the response context, projection and single exact legal entity. Reject
pagination, malformed or extra fields, empty results and duplicates. Discard the
response and ETag. Keep the five selected fields, host, environment and import time
in the local company revision. An import timestamp does not establish freshness.
Pasted content cannot authenticate the environment or prove deployment readiness.

## Validation

Test host and company mismatch, ambiguous responses, independent manual evidence,
conflict handling, new companies and scope changes. A pasted match cannot mark
an extension ready or authorize a write. No remote requests from Composer.
