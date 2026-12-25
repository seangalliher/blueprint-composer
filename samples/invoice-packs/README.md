# Rehearse an invoice with sample records

In the invoice lab, expand **Sample records**, then **Make or open a sample pack**. Use **Open sample pack**
with one JSON file below. Choose the indicated case. Each pack also covers
five other paths including duplicate handling and a missing receipt.
Opening a pack replaces the lab examples only. These fictional exercises
do not provision a sandbox, approve an invoice or change inventory.

| Pack | Case and owner | Check before and after one decision |
| --- | --- | --- |
| [Warehouse shortage](warehouse-shortage.json) · US | Short receipt · Receiving | Ten bearing cases billed, eight received. Receive the missing two into inspection. Quantity now matches but two commitments remain uncovered until release. |
| [Ingredient hold](ingredient-hold.json) · UK | Matched · Quality | Two of ten flour sacks are blocked. A batch needs nine. Release the hold and verify the one-sack shortage disappears. |
| [Assembly reservation](assembly-reservation.json) · Canada | Matched · Planner | Six circuit boards on hand, two reserved. Request one more for production. Four remain available and the shortage stays open until supply arrives. |

All three extend Source to pay into inventory or production. Compare the
business decision with the invoice route. A quantity match alone never
confirms availability or authorizes payment.

## Propose another example

1. Choose an unused seed, a supported industry and specialty, region and
   scale from the [generator](../../app/skills/composer-invoice-samples/scripts/examples.ts).
   Use original, fictional inputs only. Keep real documents, names, private
   prompts, environment identifiers, credentials and run history out of the PR.
2. Run Node 24 from the repository root. For example, regenerate the
   warehouse pack into an unused file outside this directory, then compare
   it to the committed example.

   ```sh
   node app/skills/composer-invoice-samples/scripts/generate.mjs "Wholesale distribution" "Industrial supplies" US Small 4101 check.json
   git diff --no-index samples/invoice-packs/warehouse-shortage.json check.json
   ```

3. For a new scenario, generate directly to a new lowercase, hyphenated
   JSON filename here. Leave the generated contents intact. Add a row above
   with the process, owner, starting condition, action and expected result.
   Explain the distinction from existing examples and credit any public
   inspiration in the PR. Include a test of the business decision.
4. After installing app dependencies, run
   `npm test --prefix app -- community-invoice-packs`. Open the pack in
   Composer, check the expected route and repeat with the same seed.
   Submit a signed commit under the [contribution terms](../../CONTRIBUTING.md).
   Ask a reviewer to reproduce the output and check the process assumptions.

These Composer fixtures use `composer-invoice-examples/1` and Apache-2.0.
Credit stays in the pack and Git history. The separate shared library has
its own terms. New generator formats need compatibility tests for these
existing files. Only data belongs here. No scripts or automatic imports.
