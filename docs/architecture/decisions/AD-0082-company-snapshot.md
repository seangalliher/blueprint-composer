---
title: Separate private Finance observations from company design
status: Accepted
---

# AD-0082 · Review an existing company before reusing settings

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob f20078b5cb2585bc7b141dfc73bec6877bae92f9
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Four Finance values can be reused from a discovered company. This limit covers the first slice, not the direction in AD-0124. See #136 and #137.
- Delivery status: Proposed for #137, #138 and #139
- Dependencies: AD-0080 and AD-0081

## First Implementation Slice

Allow an owner to inspect two local Finance responses before drafting
any company proposal. Share the projection checks with the existing
comparison. A host and business key identify the claimed source. Do not
infer a tenant, environment ID, verified timestamp or live permission.
The source may intentionally differ from the target.

Offer an explicit private JSON download with the normalized source and
four configuration values. Its timestamp records import only. A strict
versioned schema limits reloads. No automatic persistence, Studio call,
workflow, template publication or deployment. Reopening a file cannot
establish authenticity. Compare same-source snapshots as observations,
never as approved baselines. Matching reference names cannot prove their
definitions are equivalent.

Transfer only selected values to the unsaved target draft. The existing
company revision flow owns persistence and confirmation. Exclude raw
files, ledger name, transport metadata, source binding and observation
time from the design. Do not infer financial dimensions, account
structures or configuration readiness. No workspace migration is needed.

## Validation

Exercise the paired projections, mismatched sources, duplicate keys,
unsupported and incomplete inputs, independent source and target,
private round trip, selected changes, comparison and discard. Keep
proposal comparisons and local-only behavior covered.

## Reported source coverage (#137)

Record optional operator-reported UTC read days and query scope for each
projection separately. Never substitute file modification or import time.
The original private format still opens with unknown coverage. Only the
second private format carries this report, with no query text or file names.
Reject additional filtering, future dates and incompatible profiles. A
requested read cutoff requires both dates and both displayed query scopes.
Apply the same cutoff to comparisons. A date or filter declaration is not
proof of origin or completeness. Clear declarations on file replacement,
source change or cancellation. Keep them outside drafts and variants.

## Explicit financial dimension references

A ledger or chart name does not establish a dimension assignment. Allow an
owner to record a bounded set of explicit dimension and account structure
reference pairs during paired capture. Record the date the owner checked
those links for this company. Never read dimension values, parse a company
model's free-text summary or infer a link from a global dimension list.
Clear the reference input when either export is replaced.

Only private snapshot v3 carries these reported pairs. Require the same
host, company and chart for a comparison. Compare exact paired names as
sets. Unlisted links remain unknown, even if the same dimension appears
under a different structure. Keep coverage for the original four values
separate. A reference match proves neither shared definitions nor valid
posting combinations. No draft copy, variant, change of readiness or external
action may result from these links.

## Read lifetime and disclosure checks

Use one cancellation signal for both file reads. Clear, replacement,
a different source or unmount invalidates the entire attempt. Stop pending
readers before decoding. A failure in either projection releases its peer.
Cancellation must never remove a newer result or show a parsing error.

Compare repeated captures without their local import timestamp. Check
synthetic markers across browser and server logs, outgoing requests,
local browser storage and the separately generated portable export.
The private download intentionally contains the selected source evidence.

## Local Data management package adapter

Use the [Finance package layout](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/data-entities-data-packages)
with a narrow CSV profile for synthetic qualification. Read the package
header, manifest and two named projections in memory. Validate the directory
and byte limits before decompression. Reject additional files, ambiguous
names, external XML declarations, transforms, filters, unknown columns,
conflicting mappings and more than one company per projection. Never extract
to disk. Abort pending reads on reset. No package content goes to the API.

The owner confirms the Finance host and export day separately. Both business
keys must match the selected company. Preserve that provenance as a private
snapshot with a separate profile. Never manufacture OData metadata. Do not
copy the package name, project, ledger name or raw files into the model.
Only the existing four-field draft and variant path is available. This does
not authorize a connected job or qualify any live export format.
