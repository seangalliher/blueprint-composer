---
title: Company model identities and compatible files
---

# Company model identities and compatible files

[AD-0109](../architecture/decisions/AD-0109-summit-pumps.md) and
[AD-0114](../architecture/decisions/AD-0114-company-model-identity.md)
govern the [offline example](../../samples/company-models/README.md).
In Blueprint Library, open Community and explore Summit Pumps. Search for
AG-104 to follow the analyst to the human decision. Review carries the
selected code into the invoice preview. It does not install a company or
persist a company mapping. [AD-0115](../architecture/decisions/AD-0115-company-example.md)
specifies the single-file example used in Help & tours. It carries the
same sources and selected object into the library preview. The developer
command validates a design and imports copies into memory.
This is the shared data contract for #150. [Scoped local adoption](../architecture/decisions/AD-0116-model-adoption.md)
is available through **Add to a company**. The active company is selected
when you enter from Home. Change the destination or choose **Create a company**
to start separately. The scope shows whether the copy includes an editable
invoice process or design references only. The optional Finance reference
contains no credentials. Changing what you copy clears that option. Check the
destination and the proposed changes before confirming. The [public preview](https://companycomposer.com/#summit-pumps)
offers a download for each mapped object. It carries the reviewed invoice
model and selected identity. The public tour illustrates additional processes
which are outside this file. Website session state and what-if values stay
in the browser.

In **Walk through the invoice hold**, expand **Inspect case documents**.
The sample receiving SOP, order, invoice and first slip describe the initial
discrepancy. Slip R2 appears only after Receiving finds it. Confirming the
second delivery updates the count. Reversing it invalidates the advice.
Leave the documents open and choose **Compare snapshots** to inspect the
selected document at two moments, including when it was unavailable.
Use **Locate in model** to inspect the responsible object. After reviewing
the invoice collection, choose **Back to company preview** and **Return to
walkthrough**. The open example retains the selected document and moment.
Leaving the example clears this rehearsal. Downloads exclude decisions.

Choose **3D Explorer** inside the walkthrough to follow the case across
three floors. Each room represents one process. Operations checks the
delivery, Finance resolves the invoice exception and Leadership reviews
the evidence needed to measure the effect. Selecting any floor or room
lets you inspect its blueprint steps without acting on the case. **Follow
current step** returns to the active room. The text and drawing work
without WebGL.

The Finance room uses the invoice blueprint in the pinned collection.
The other two rooms use versioned illustrative designs defined in
[summit-tour.ts](../../app/src/domain/summit-tour.ts). These reference
the original dock supervisor and review metric. They are excluded from
adoption and exported files. The original RM codes still identify the
functional groups. The walkthrough never infers recorded results or
authorizes a payment.

See the [offline business vocabulary](business-vocabulary.md) for the meaning of each object, valid links and revision checks.

## Which file means what

| Input | Reader and boundary |
| --- | --- |
| `composer.model/v1` | `openManifest` reads the object graph and checks all declared references against supplied designs. It makes no requests. Only dated illustrative evidence is allowed. |
| `composer.company-template/v1` | `readCompanyFile` checks required designs, template layers and rights. `modelInputs` extracts the validated packs only. Keep the original for adoption. Required flags, Finance defaults and setup mappings are not inferred from the model. |
| `composer.finance.v1` and `composer.requirements.v1` | The existing company reader validates these nested documents. Core nodes name prerequisites. They never grant access to configure the target. |
| `pbc.process-pack/v1` | Use the existing bounded reader. One public standalone process and blueprint per dependency. A bare process pack can still open in the normal library. A model needs its full collection. |
| `x-pbc-collection-v1` | The seven asset slots and required edges must agree with the collection. Match node IDs against the source graph. Preserve the app review, human approval, agent, rule and business skill bindings. |
| Local company, process and blueprint revisions | `draftModel` uses the normal pack importer and retains a private `composer.private.model-instance/v1` map. Bind process, workflow blueprint and steps at import. Other shared objects have their own local identities. |
| Owner reports, impact reviews and signed receipts | `traceOperatingStep` resolves a local step only for the matching workspace, company, process version and blueprint revision. These are identity checks. Owner reports remain assertions and [independent records](operating-receipts.md) remain separate. |
| `composer.private.finance.v1`, live bindings, local approval decisions and private evidence | No public adapter. The model rejects these fields. Use the existing local review surfaces. |

The manifest uses bounded JSON, strict fields, unique object and route IDs,
a single company root, typed containment and directed relationships.
Required and optional dependencies must be acyclic. Repeated use of an agent
points to one asset. Approval edges must start at a role and terminate at
a real approval step. Step order and branches remain in the pinned graph.
Unsupported versions, missing pins, duplicates, bad types or failed rights
checks stop the read before any draft is created. Never execute imported
instructions. The model needs attributed CC BY 4.0 content with read, reuse
and redistribution rights. A digest checks integrity against a selected
source. It cannot establish authorship, safety, currentness or consent to
publish. Review all free text and license grants before sharing.

## Following a link

Pin source, model revision, canonical SHA-256 digest and object ID. Each
collection pin also fixes pack ID and revision, collection ID and revision,
and digest of the canonical pack. Compare adjacent revisions with
`checkSuccessor`. Keep old versions immutable. A retired public code stays
in the route list with a null destination. When multiple candidates claim
one revision, show ambiguity. With no match, report missing. Never select
a similarly named object. Do not guess a revision for an unversioned URL.
The website pins the reviewed release and supports the 12 codes in its
manifest. CO-101 identifies the company. FL-101 through FL-103 are the three
areas. RM-102 and RM-104 are Receiving and Accounts payable locations.
PR-104 is the invoice process. HU-102, HU-104, AG-104, SK-104 and CN-104
identify the dock supervisor, AP specialist, analyst, matching skill and
Finance and Operations reference. The wider website scene uses departmental
room labels. The desktop cutaway projects processes into rooms. A department
code does not become a deployable process.

Private keys use workspace, local company, local model revision and local
object ID. A source lookup within a selected snapshot uses the source
object ID to find that local ID. Renaming an object changes its label only.
Two copies of Summit Pumps can have the same display name. Only an exact
revision can take a reported step back to the original source. These mappings
are for traceability. They do not imply that a workflow ran.

## Baseline inventory for Summit Pumps

| Source | Business meaning and differences |
| --- | --- |
| Explorer at website revision `af9e86f` | CO-101 Summit Pumps, FL-102 Finance, RM-104 Accounts payable, PR-104 Resolve invoice exceptions and AG-104 Discrepancy analyst. The dock supervisor confirms receiving. The AP specialist investigates. Only a person decides. 240 cases per month and 300 capacity are illustrative. |
| Public invoice collection at `0a79c87` | Pack 2, collection 2. Invoice investigator explains a shortage. AP owner reviews a proposed draft. No posting or payment. The public listing uses chairs. The model applies the quantities to pumps. |
| Bundled vendor invoice sample | Pack 2, collection 1. The change note and collection revision differ. The model deliberately refuses substitution even though node labels and quantities agree. |
| Existing Northwind and industry examples | Independent onboarding and test companies with local roles and policy variants. Never attach their results to Summit or infer lineage from similar process names. |

AG-104 supports the explanation and preparation of review context. The
latter is a model assignment and does not add an agent call to the workflow.
The public supplier invoice route spans several processes. The sample
intentionally maps just the exception process and its review workflow.
A second receipt is a hypothesis until a person checks it. The packaged scenario includes reversals. The public company file and
selected-object downloads use revision 1. The public tour has distinct
sample document numbers. Only the selected model identity is portable,
never the tour's simulated operating state.

### Guided invoice playback

Keep one building per company, one floor per business area and one room per business process. Follow the invoice between rooms without creating a room for an agent, document or decision. Play the illustrative path only as far as AP review. Replay a visitor’s own choices separately, including missing or reversed receipts. A temporary cursor drives both the drawing and 3D view, evidence and counts. Returning restores the original case. Playback cannot approve a note, release payment, affect exports or call a service.

### Large company cutaways

The cutaway is a selection of floors and process rooms, never an alternate hierarchy. Keep original floor and room numbers even when omitting intervening spaces. Show up to three floors and six rooms per floor. Give the selected process and its visible handoff partners priority, then other search matches. Use the room picker or the full list to reach the rest. Report the visible count when cropping. The picker works with the drawing when WebGL is unavailable.

### Reading a crowded handoff

A route is a proposed transfer between two processes. A shared agent alone cannot create one. Use the room addresses and process names as the text equivalent of direction, even when anchors overlap or the viewer is using the drawing. Only show endpoints in the current company and search scope. Isolating a handoff changes the cutaway priority, never the recorded route or the rehearsal. If marker positions conflict, prefer the selected room and retain the full room list.
