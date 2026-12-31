# Summit Pumps · invoice model

Start with [the model](summit-pumps.json) and its [pinned invoice collection](invoice-collection-r2.json).
This example shows how a shared design can point back to the same business
objects after being copied into different companies. The sample has one
process. It does not provision a company or post an invoice.

Open **2D company map** to follow links between business areas. For example,
choose the Dock supervisor to see where Finance needs receipt evidence.
Under **Customize and download**, select the area to place first and apply
the preview before downloading. This optional preference uses a v2 file.
Readers supporting only v1 need **Original order**. The preference changes
the map only. A download contains your fictional company name and assumptions,
so review them before sharing. It does not copy local workspace bindings.

In the Blueprint Library, walk through the invoice hold. After each action,
**Compare snapshots** shows earlier moments from that rehearsal. A slip
alone leaves the gap unchanged. Confirming delivery closes it. Reversing a
receipt after keeping the draft reopens it. Use **Locate earlier step** to
inspect responsibility without changing the current case. Restarting clears
the rehearsal history. The simulation records no payment or ERP approval.

From the repository root with the app dependencies installed, run

```sh
cd app
npm run model:check -- ../samples/company-models/summit-pumps.json ../samples/company-models/invoice-collection-r2.json
```

To see who reviews an agent recommendation, [trace AG-104 offline](../../docs/implementation/business-vocabulary.md#follow-an-agent-to-a-decision).
The optional scenario follows two receipts through review and reversal.

Expect 29 objects, 19 relationships and one disposable draft. Try replacing
the second path with the earlier bundled sample in `../samples/collections`.
The check should fail because its collection revision and digest differ.
No credentials, workspace, hosting service or Copilot credits are needed.

See [identity, compatibility and sample differences](../../docs/implementation/company-manifest.md).

## Take the example with you

Use **Help & tours → Start Summit Pumps tour** or save the
[complete reference file](summit-pumps.blueprint.json) and choose
**Blueprint library → Import JSON** in a build supporting
`composer.summit-example/v1`. This opens an offline preview. To test a
variant, locate AG-104 and expand **Customize and download this company
example**. Give the example a fictional name, change the monthly limits
and choose **Apply to preview**. Compare demand and an outage. Choose
**Download company example** before leaving. Import the download again to
return to that object with the same assumptions. A customized copy carries
the original credits and names the source. Treat the sender as unverified.

The original model, collection and rehearsal are pinned together. Only the
fictional name, exception volumes, review capacities and selected model
object travel with them. Do not enter private information in the name.
A re-export can change the digest even when only the selection changes.
Rehearsal decisions, owners, credentials and deployments are excluded.
A separate review can add the invoice process to the local library.
Opening a preview does not create a company in the workspace or provision ERP.

## Start a company or add selected work

Choose **Add to a company**. Pick the whole company, an area, a process
or a component. A workflow uses its process graph. Selecting a step starts
with that process. For a standalone agent or skill, Composer records
the design and prerequisites without creating a workflow.

1. Choose a new company name or an existing destination. Supply distinct
   local owner and reviewer roles. Finance access is an optional design
   reference. It never connects to Finance.
2. Review required objects, human decisions, rights, shared mappings and
   inputs you need to supply. Cancel to leave the workspace unchanged.
3. Choose **Confirm local copy**. Where the process is included, Composer
   saves a shared source and a separate editable company draft. No local
   role confers approval rights. The process is available in the company
   portfolio. Other objects are model references, not runnable resources.
4. In **Blueprint library → My library → Company copies**, inspect the
   mapping at adoption or download the full original example again. This
   export includes shareable scenario assumptions from the reviewed file.
   It omits later edits, private role assignments and destination IDs.
   Existing processes are never replaced on a subsequent import.

A stale preview, duplicate selection or failed write requires a fresh
review. See [AD-0116](../../docs/architecture/decisions/AD-0116-model-adoption.md).

From `app`, verify the file or reproduce it at a new path.

```sh
npm run model:example -- check ../samples/company-models/summit-pumps.blueprint.json
npm run model:example -- build ./build/summit-copy.json
```

The original unmodified file has SHA-256
`e3305a82eeb33c75562c3ebdbd08ee5364cb4bc4d86a91668ba30b984e3e6572`.
Compare the **File** line against an independently obtained digest.
The payload digest checks internal consistency. The model and collection
digests refer to the canonical source designs, independent of any variant.
A later source revision needs separate validation before support is added.

## Rehearse the hold

Open Blueprint library → Community → Summit Pumps → Walk through the invoice
hold. [The synthetic example](summit-scenario.json) is pinned to the exact
model digest and date. Ten pumps were ordered and billed. Eight were recorded.
Try leaving the two on the second slip unverified, then restart, confirm the
delivery and rerun the match. Locate the analyst in the model. The AP owner
can keep a draft or send the case back. Reverse the second receipt to reopen
the discrepancy even after retaining a draft. No decision releases payment.

Under “What if Receiving checked slips earlier?” vary monthly demand or
simulate an outage. At normal volume the two plans assume 240 and 210 cases
respectively. The assisted limit is 300. At 20 minutes per case and 40 staff
hours, manual review covers 120. The rest stay queued. These are illustrative
inputs aligned with the public Explorer. Neither dock effort nor observed
savings are known. No model call, ERP change or real approval occurs.
Leaving the preview resets the rehearsal. Only the invoice collection
continues to review.

## Attribution

Sean Galliher, [Vendor invoice exceptions, collection revision 2](https://github.com/seangalliher/process-blueprints/blob/0a79c875fe91d47d520af00551411522d4c38d8c/vendor-invoice-exceptions/collection.json),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The collection
is reproduced unchanged. The Summit Pumps example by Sean Galliher,
also under CC BY 4.0, adds the fictional company structure, public links,
shared responsibilities and pump scenario. The reader and tests retain
the repository's Apache 2.0 source license.
