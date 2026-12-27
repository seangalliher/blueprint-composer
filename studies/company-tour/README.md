# Company tour study

This optional local experiment supports [#144](https://github.com/seangalliher/blueprint-composer/issues/144)
and [AD-0084](../../docs/architecture/decisions/AD-0084-company-view.md).
It stays outside the app and installer. Use the bundled synthetic examples only.

## Run

Use Node 24 with the development dependencies installed in app. From
studies/company-tour run `npm ci --ignore-scripts`, then `npm run build`.
Open dist/Tour.html in Edge. This single file works offline.

Run `npm test` for the headless Edge walkthrough. Set PBC_A11Y and
PBC_A11Y_MATRIX to 1 for accessibility checks across five layouts.

## Try both companies

1. In North Manufacturing, choose Matching. Compare eight received with
   ten billed. Open the blueprint and follow the rule to its decision.
   Escape returns to the tour. Approval retains a draft only.
2. Choose West Advisory. A remote employee requests a laptop. Follow the
   agent's clarification to the policy check and independent manager.
   What happens after rejection? Inspect the branches in the blueprint.
3. Select Shared review team in each company. The team has one identity.
   The process, role and decision stay specific to each company.
4. Switch views or play the tour. Reduced motion and small screens start
   in 2D. Tab and Enter reach each stop. Missing graphics support or
   context loss preserves the selected step in 2D.

## Limits

The app's company assessment builds two synthetic adoptions from the
invoice collection and equipment seed. The projection keys each step by
company, process, blueprint and revision. Steps outside the tour remain
visible in the blueprint. The layouts, shared team and story are authored
examples. Lines show tour order. Inspect the blueprint for actual branches.
No case is executed and no operating metrics are asserted.

This prototype does not generate arbitrary layouts or read a workspace.
Follow the [comparison plan](../../docs/implementation/spatial-company.md)
before making a shipping decision.
