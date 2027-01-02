# Which company setup steps can proceed together?

[Company foundation #122](https://github.com/seangalliher/blueprint-composer/issues/122) · [Alpha proof #168](https://github.com/seangalliher/blueprint-composer/issues/168) · [Core Finance walkthrough](core-finance-alpha.md)

This proposal covers implementation in a new Dynamics 365 Finance company. A functional owner can design Source to pay first. Before implementing it, the owner should see **Waiting for General ledger** and be able to inspect the required Record to report settings. Offer to include missing prerequisites in the plan. Preserve the owner's choices until they confirm. For an existing implementation, inspect and reuse verified settings where appropriate.

## What Composer does today

The [Finance checklist](../../app/src/domain/finance-contract.ts) defines 13 settings. [Setup planning](../../app/src/domain/setup-plan.ts) traces dependencies and suggests checks. A recorded purchase policy can show **Review for reuse** when the operating unit and account structures match even if the company ledger has no observation. Payables waits for the ledger. A manual comparison cannot authorize deployment.

The [invoice readiness check](../../app/src/domain/invoice-readiness.ts) separately requires confirmed entity and ledger receipts and a recent comparison of country, currency, calendar and chart. Those checks alone cannot verify all posting prerequisites. A shared chart of accounts and the company's configured ledger are separate objects.

## Proposed implementation order

Use the existing graph for design review. For new company implementation also require the verified company ledger before procurement. This is a Composer rollout policy. It does not imply that Finance requires every Record to report process, such as closing a period, to finish before purchasing can be configured.

| Earliest group | Checks that could be ready together | Why a later check might have to wait |
| --- | --- | --- |
| 1 | Legal entity code, country, fiscal calendar, shared chart of accounts | Check proposed identity and reusable references before making changes. |
| 2 | Operating unit, accounting currency, financial dimensions | The operating unit depends on entity and country. Currency needs country. Dimensions need the chart in the current checklist. |
| 3 | Account structures | Confirm the chart and required dimensions. |
| 4 | Company ledger | Verify the entity, currency, calendar, chart and intended account structure associations. |
| 5 | Purchase order policy and payables controls | Both require the verified ledger. The purchase policy also needs the operating unit. |
| 6 | Invoice matching | Requires both purchase policy and payables controls. |
| 7 | Invoice tolerance | Requires matching. |

**Example.** The ledger is verified but the operating unit is missing. Continue checking payables while the owner resolves the operating unit. Hold procurement and invoice matching. If the chart changes, invalidate affected checks, including ledger and downstream policy evidence. Unrelated checks can stand. These groups describe the earliest possible order from an empty model. They do not impose a wait for every step in the preceding group.

The initial ledger can require separate creation and assignment operations. Keep a partially configured ledger visible until its required associations have been verified. Check number sequences, localization, applicable accounts, invoice records and permissions separately. The 13 settings cover only part of the Alpha proof. The Order to cash branch needs its own customer setup rules before it can claim equivalent coverage.

## What counts as independent work

- Separate design work and approved read-only checks can proceed together when resources permit. For example, compare two companies using separate sessions without changing the shared chart.
- Two tasks can be ready and still conflict over one form session, record, shared configuration or environment setting. Queue writes to the same company for Alpha. Keep environment-wide changes exclusive. Require explicit evidence of isolation before enabling simultaneous writes.
- Bind evidence to the company, environment, model revision and actual dependencies. After an uncertain result, inspect the target before considering another submission. Never use a matching name, another company's receipt or a previous revision to release a step.
- Reconcile each branch separately, then verify cross-module references. Verify the workflow and its test data in the same company. Only the installed release walkthrough can establish that this worked end to end.

## Deriving rules from the catalog

Use the Business Process Catalog to find the process, configuration descriptions and prerequisites. Process sequence IDs are useful for navigation. Sorting them numerically puts Source to pay (75) ahead of Record to report (90), which would give the wrong build order for this example.

The November 2026 catalog entries 90.10.040.100.100 and 90.10.040.700.320 are starting points for ledger and dimension review. Keep the source edition, item ID, dependency, scope, rationale and verification method with each proposed rule. Distinguish an implementation policy from a product requirement. Review suggested dependencies before including them in a versioned blueprint. Flag unknown references and cycles for review.

See [Microsoft's process implementation guidance](https://learn.microsoft.com/en-us/dynamics365/guidance/implementation-guide/process-focused-solution-implementation-lifecycle) and [Configure ledgers](https://learn.microsoft.com/en-us/dynamics365/finance/general-ledger/configure-ledger).

## Reproduce the design check

From the app directory run `npx vitest run src/domain/company-order.test.ts --silent=false`. The first test exercises the real planner with synthetic entries. The remaining tests apply a proposed procurement prerequisite in test code only, grouping eligible checks and exercising 8,192 possible subsets of the current 13 settings. A downstream flag cannot stand in for a missing ancestor. No server, credentials, tenant records or deployment calls are involved.

Before implementing the policy, also test cross-company evidence, stale target mappings, permission loss, shared-resource conflicts, interrupted submissions and selective recovery in the actual execution path. Preserve the existing checklist contract for previously exported blueprints.
