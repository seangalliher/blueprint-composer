---
title: Compare a saved review with independent case records
---

# Compare a saved review with independent case records

In **Company model → Change plans → Operating history → Timeline**, open
a saved impact review and choose **Check independent case records**.
Both periods must have ended before today in UTC. Use today's reporting
cutoff and the latest review with uninterrupted report coverage.

1. Preview the request. Check the site, eligibility rule, dates, workflow
   identifiers and blueprint steps. These may be sensitive. The file omits
   reported measurements, names of owners, free-form decision notes and costs.
2. Download only if the organization permits sharing these fields with its
   records reviewer. Transfer it through an approved channel.
3. The reviewer should independently query a closed case register for both
   periods, including manual and failed cases. Confirm the eligibility and
   reopening rules, mapped steps, revisions and completeness before signing.
4. Select the returned JSON file. Compare the counts, staff seconds and
   reopenings for each period. Expand the details to inspect step visits
   and workflow version counts. Resolve discrepancies with the source owner.
   Closing the check clears the result. Nothing is added to the review.

## Trust and limits

This is an optional Windows integration for organizations with their own
review service. It ships without an authority. A Windows administrator
must provision a dedicated public key for the company under the 64-bit
machine policy `HKLM\SOFTWARE\Policies\BlueprintComposer\OperatingReview\<company-uuid>`.
Use an `Ed25519SPKI` string value with the base64 DER SubjectPublicKeyInfo.
The organization controls and rotates this key. Keep the private key in
the independent service. The invoice verdict policy is separate. A missing
policy leaves the result unverified. Test keys do not establish independence.

A signature authenticates the reviewer's report. Composer cannot establish
source completeness, deployment reality, correct case handling, staffing
savings or causation on its own. Unsigned data never earns a match.
Execution aliases are attestations by the reviewer. They do not trigger
live queries. Only pinned, published, service-verified workflow links with
known revisions and no contradictory linked Studio check are eligible.

## Format for the reviewer

Return a JSON object with exactly two properties. `message` is the compact
JSON.stringify serialization of the statement below. `signature` is the
standard padded base64 Ed25519 signature over the UTF-8 message bytes.
Use the downloaded scope object unchanged, preserving property order.
The following illustrates the shape only. Replace the empty scope with
the request and use eligible dates and indices from that request.

```json
{
  "purpose": "composer.operating-results.v1",
  "issuedAt": "2026-02-01T11:00:00Z",
  "scope": {},
  "before": {
    "source": "register-A",
    "complete": true,
    "cases": [
      {"id":"c1","day":"2026-01-01","staffSeconds":120,"reopened":false,"steps":[0,1],"execution":null}
    ]
  },
  "after": {
    "source": "register-B",
    "complete": true,
    "cases": [
      {"id":"c2","day":"2026-01-15","staffSeconds":90,"reopened":true,"steps":[0,1,1],"execution":{"link":0,"run":"r1"}}
    ]
  }
}
```

Issue after both periods close and the review is recorded. Use UTC dates
and distinct opaque aliases across both periods for cases and runs.
Source, case and run aliases use 1–48 ASCII letters, digits, underscores
or hyphens. Never include customer names or underlying case documents.
Each period supports 1–2,000 cases subject to 350,000 message characters
and a 500,000-byte file limit. Do not truncate a cohort to fit. Each case
records up to 100 visits in order using zero-based indices in that period's
steps array. Repeat indices for repeated visits. Use null for no attested
execution or one zero-based index into that period's links and a unique
run alias. Use whole staff seconds per case, independent of run duration.
Exact totals must match both eligible and measured case counts, reported
minutes converted from total seconds and reopened case counts. Missing
values remain unknown. A stale scope requires a fresh request.
