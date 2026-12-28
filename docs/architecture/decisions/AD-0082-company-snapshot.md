---
title: Separate private Finance observations from company design
status: Proposed
---

# AD-0082 · Review an existing company before reusing settings

- Human decision owner: Project maintainer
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
