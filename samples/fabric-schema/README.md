# Review a company schema for Fabric IQ

This developer example extracts types from the public [Summit Pumps
model](../company-models/README.md). For example, a business role can
approve a process step. The file contains no role assignments, named agent,
invoice, receipt, workflow logic or authority to act.

**Offline verification only.** Microsoft documents [ontology file import
and export](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-import-export)
as a preview. The documentation reviewed on 2026-12-30 was dated 2026-11-09.
No Fabric version or tenant import has been tested. This example does not use
the [native item definition API](https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/ontology-definition).

## Review and export

From `app` with the project's dependencies installed, run

```sh
npm run --silent model:fabric -- review
```

Read the full mapping and omissions. Confirm the approved source revision,
the endpoint pairs, the intended disclosure and the license. To accept this
exact projection, replace REVIEW_DIGEST below with the printed value including
its sha256 prefix. Choose a new folder whose parent exists.

```sh
npm run --silent model:fabric -- export REVIEW_DIGEST ./build/reviewed-schema
```

The digest covers all three files. It confirms the reviewed bytes and is
not an identity check or an authorization to import into Fabric. Changes
require fresh review. The command reads only the repository's pinned
public model and collection. It refuses a different model or existing output
folder. Discard incomplete output after a disk error.

- [schema.ttl](schema.ttl) is UTF-8 Turtle. Its 15 classes each have a
  string property declaring a name, without property values. Each of 32
  object properties has a single source and target class. This includes
  15 parent-to-child containment pairs and 17 distinct business relationships.
- [mapping.json](mapping.json) lists stable identifiers under a versioned
  namespace. Append each ID to the namespace to obtain the full IRI.
  Containment differs from inheritance. Review direction carefully, including
  role to step, control to step and outcome to process. The projection is
  restricted to type pairs used in the example.
- [compatibility.json](compatibility.json) records expectations and losses.
  A relationship named Approves cannot enforce review, a measure cannot
  calculate an outcome, and a link to a workflow cannot run it.

## Check locally

The golden files in this directory are checked byte for byte by
`npx vitest run server/fabric-schema.test.ts` from `app`. For an independent
parse, use a separate Python environment with RDFLib 7.6.0. From the
repository root run

```sh
python samples/fabric-schema/verify.py
python samples/fabric-schema/verify.py app/build/reviewed-schema/schema.ttl
```

Expect 62 exact concepts, zero extra subjects and 218 triples. The verifier
uses only local Turtle input up to 2 MB. It flags missing or ambiguous names,
different identifiers, changed metadata, source or target types, and extra
subjects. It compares triples, so harmless whitespace or prefix changes pass.
It deliberately fails on changed identifiers even if labels match. Inspect
differences manually before accepting any transformation.

## Optional service trial requiring separate authorization

1. Obtain approval for a specific disposable workspace and an empty test
   ontology. Confirm Fabric capacity and tenant settings for creating items
   and ontologies. Recheck the Microsoft documentation for preview changes.
2. Independently verify the three reviewed files. In the empty item select
   **Import ontology** and upload only the reviewed Turtle file. Do not
   add data bindings or target an existing populated ontology.
3. Before closing the temporary summary, save its log privately. Record the
   date, visible preview build or “not exposed”, documentation revision,
   review digest and counts by type for preserved, automatically fixed and
   unsupported items. Keep identifiers and tenant details out of public issues.
4. Export the resulting ontology as Turtle. Run the verifier with the local
   exported file path. Compare each property range, relationship direction
   and label to the mapping. Record identifier changes, unexpected additions
   and dropped definitions individually, even if the summary reports success.
5. Record actual versus expected counts, unexplained differences and the
   reviewer's decision. Leave compatibility unconfirmed until the results
   are reconciled. An import is a schema trial only. No process is deployed.

## Attribution

Adapted from [Summit Pumps and its invoice collection](../company-models/README.md#attribution)
by Sean Galliher under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The projection generalizes public design objects to reusable schema types
and omits instances. Retain attribution with the files.
