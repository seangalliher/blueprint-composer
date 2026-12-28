# Summit Pumps · invoice model

Start with [the model](summit-pumps.json) and its [pinned invoice collection](invoice-collection-r2.json).
This example shows how a shared design can point back to the same business
objects after being copied into different companies. The sample has one
process. It does not provision a company or post an invoice.

From the repository root with the app dependencies installed, run

```sh
cd app
npm run model:check -- ../samples/company-models/summit-pumps.json ../samples/company-models/invoice-collection-r2.json
```

Expect 29 objects, 19 relationships and one disposable draft. Try replacing
the second path with the earlier bundled sample in `../samples/collections`.
The check should fail because its collection revision and digest differ.
No credentials, workspace, hosting service or Copilot credits are needed.

See [identity, compatibility and sample differences](../../docs/implementation/company-manifest.md).

## Attribution

Sean Galliher, [Vendor invoice exceptions, collection revision 2](https://github.com/seangalliher/process-blueprints/blob/0a79c875fe91d47d520af00551411522d4c38d8c/vendor-invoice-exceptions/collection.json),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The collection
is reproduced unchanged. The Summit Pumps example by Sean Galliher,
also under CC BY 4.0, adds the fictional company structure, public links,
shared responsibilities and pump scenario. The reader and tests retain
the repository's Apache 2.0 source license.
