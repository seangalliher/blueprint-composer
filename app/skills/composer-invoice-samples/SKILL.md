---
name: "composer-invoice-samples"
description: "Generate a reproducible synthetic supplier invoice pack for a live demo or offline rehearsal in Blueprint Composer’s invoice design lab. Use for sample records and expected review routes."
license: "Apache-2.0"
---

# Prepare invoice examples

Use Node.js 24 with the included local generator. Use only the preset arguments.
No customer data, sign-in, network, ERP connection or installation is needed.

Choose a supported pair matching the audience.

- Manufacturing (discrete) with Automotive or Electronics
- Process manufacturing with Food and beverage or Personal care
- Wholesale distribution with Industrial supplies or Consumer goods
- Construction with Commercial or Residential
- Retail with Apparel or Grocery

Choose US, Canada or UK for the currency label. Small, Medium and Large
use 10, 100 and 1,000 units respectively. Use a whole seed from 1 through
999999. Report the chosen settings. Run one command. Use the first example by default.

```sh
node scripts/generate.mjs Manufacturing Automotive US Small 1 invoice-samples.json
node scripts/generate.mjs "Process manufacturing" "Food and beverage" US Small 1 batch.json
node scripts/generate.mjs "Wholesale distribution" "Industrial supplies" US Small 1 wholesale.json
```

Run from the skill folder with a new output path in the requested workspace.
The script refuses to overwrite existing files. Leave the generated JSON
unchanged. Composer checks each record against the same generator.

Give the presenter the file and a short rehearsal. In Compare, expand
Sample records → Make or open a sample pack → Open sample pack.
Select Short receipt and compare the invoice total to the received quantity
times unit price. With the defaults, ten billed and eight received leave USD 50
for investigation. Compare Assisted and Prevention, then try Duplicate to
demonstrate the control against a second note. Keep results labeled synthetic.
