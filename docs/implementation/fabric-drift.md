# Compare a private ontology export with an approved baseline

## Decision for the preview

As of December 30, 2026, retain manual file exchange only. A local comparison
does not justify granting write access. Composer makes no request to Fabric.
Keep all private inputs and output outside the repository, support bundles,
public packs, telemetry, model prompts and CI. Run only on an approved local
device, using files you already have permission to read.

- [Get Ontology Definition](https://learn.microsoft.com/en-us/rest/api/fabric/ontology/items/get-ontology-definition)
  requires both read and write access. Delegated access uses `Item.ReadWrite.All`.
  Other supported identities do not justify a permissions workaround. A
  returned definition omits its sensitivity label. Encrypted labels can
  require removal rights to retrieve the definition. Preserve the source
  classification separately. Never remove a label to run this review.
- The [new native format](https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/ontology-definition)
  uses TMDL parts and platform metadata. The [older item format](https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/ontology-old-definition)
  uses JSON. Neither is the [Turtle exchange file](https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-import-export).
  This checker accepts only that Turtle subset. No native payloads, bindings,
  data sources, expressions or connection strings are needed.
- A future connected proposal must recheck permissions and format versions.
  The documented limits are 200 requests per minute for the API and 500
  across the unified platform quota. For HTTP 429 respect Retry-After.
  A 202 response means [work remains pending](https://learn.microsoft.com/en-us/rest/api/fabric/articles/long-running-operation).
  Retain the operation ID privately, honor Retry-After, verify the polling
  destination and obtain the final result before comparing. Incomplete,
  unauthorized and failed reads cannot prove removal. No polling client
  or remote write is part of this decision.

## Local input contract

This is an optional Python developer tool. The [schema reference](../../samples/fabric-schema/README.md)
defines the allowed public concept names. You can compare a subset. Only
explicitly mapped identifiers participate. The checker never guesses a
binding from names. A reviewer must confirm the correct export, access,
sensitivity rules, capture dates, key definitions and units. The attestations
and file hashes cannot establish provenance or present-day access on their own.

Use a dedicated private directory. Keep the approved baseline and review
record under your organization's change controls. Prepare these five files.

1. **baseline.ttl** and **current.ttl** are complete, authorized manual
   snapshots of the same ontology. Use UTF-8, at most 2 MB each, no data rows.
2. **baseline.json** and **current.json** are separate owner attestations.
   Record the actual capture date and lower-case SHA-256 of the exact bytes
   of the corresponding Turtle file. Use lower-case UUIDs for all four scope
   identifiers and the positive company model revision number. Declare an
   unordered list of key names per mapped class. An empty list means no key.
   For every mapped data property supply its case-sensitive unit, or null
   for explicitly unitless. Never include key values. Units and keys come
   from authorized metadata review, not from an inferred display label.
3. **review.json** pins the approved baseline JSON by SHA-256, the same
   scope, an age limit of 1–365 days and the reviewed mapping. Only set
   approved after checking the exact identifier pairs with the owner. The
   example below uses placeholders. Replace them locally. Use the same scope
   object in all three files.

```json
{
  "scope": {"tenant":"TENANT","workspace":"WORKSPACE","ontology":"ONTOLOGY","company":"COMPANY","revision":2},
  "access":"readable","complete":true,"reviewAllowed":true,
  "captured":"2026-12-29","fileHash":"SHA256_OF_TTL",
  "details":{"BusinessRole":{"keys":["RoleCode"]},"ProcessStep":{"keys":["StepCode"]},"ProcessStepName":{"unit":null}}
}
```

```json
{
  "scope": {"tenant":"TENANT","workspace":"WORKSPACE","ontology":"ONTOLOGY","company":"COMPANY","revision":2},
  "approved":true,"maxAgeDays":7,"baselineHash":"SHA256_OF_BASELINE_JSON",
  "bindings":{
    "BusinessRole":"urn:example:role","ProcessStep":"urn:example:step",
    "ProcessStepName":"urn:example:title","BusinessRoleApprovesProcessStep":"urn:example:approves"
  }
}
```

Never mark inaccessible or partial data complete. On loss of access, stop
using the files. A new company revision or changed mapping needs a separately
approved baseline. The current date must follow the baseline capture day
and be within the approved age window. Same-day ordering is unsupported.

## Run the review

From the repository root with Python 3.11 or later, create an isolated
virtual environment and use its Python executable in the following commands.
Only the first command downloads packages. Verification runs offline.

```sh
python -m pip install --require-hashes --only-binary=:all: -r app/scripts/fabric-requirements.txt
python -I -B app/scripts/test-fabric-drift.py
python -I -B app/scripts/fabric-drift.py PRIVATE_FOLDER
```

The checker compares mapped declarations, normalized labels, property types,
units, key membership and directed endpoints. It ignores triple ordering,
comments and unmapped concepts. Unknown RDF constructs or incomplete
metadata prevent a positive match. Missing declarations mean absent in
this export, never confirmed deletion. Empty differences cover only the
mapped subset. Check the source before proposing a response.

After human review, pass the exact printed review digest to request a
proposal. The digest binds the plan, both snapshots through their file
hashes and the differences. It detects changes since review. It is not an
electronic signature or access control.

```sh
python -I -B app/scripts/fabric-drift.py PRIVATE_FOLDER --propose REVIEW_DIGEST
```

The proposal lists public concept names and suggested review actions. Keep
even this limited output private. Associate it manually with the baseline
and change history if permitted. The tool writes no files and changes no
bindings. Publishing, refreshing, deploying or reconciling the model would
each need a separate future decision. The tests use synthetic files only.
