# Invoice quality review for managed Windows installations

A reviewer confirms the correctness of individual invoice decisions from
an independent system of record. A workflow success signal, an operator's
own report, or a signed copy of the operator's figures is insufficient.
This optional integration requires an external reviewer. Composer does
not issue reviewer credentials or send records outside the workspace.

## Review a company target

In **Company model**, choose a company and a process linked to a key
result. Expand **Company targets** and **Review evidence for these
targets**. Each invoice sample belongs to that company and process.
The event dates show how old the evidence is. Compare the recorded
process, blueprint and published service revision with the current
design before using the sample. A link reflects the local register at
review time. It does not poll the tenant.

For example, six simulated exceptions give a useful rehearsal. Six
successful workflow runs alone say nothing about minutes saved. Even
a measured decline in clerk effort does not establish that suppliers
were paid sooner. Check the actual payment dates, period and population
against the key result with its owner. Use **View outcomes** for other
measures and **Compare** for invoice paths and reviewer checks.

The cost estimate includes recorded minutes at the saved labor rate
and credits at the saved unit price. Missing inputs leave cost unknown.
It excludes fixed costs. Opening a review leaves the company strategy,
the design and the shared library unchanged.

## Compare saved cases by scenario

In **Improvement history**, record the follow-up and open **Compare by
scenario**. Check how many invoices of each type appear in each sample.
For example, if short receipts take ten minutes and matched invoices take
one, more matched invoices can lower the average without either process
getting faster. Check each type separately and look for incorrect or
unrated cases before drawing a conclusion.

Averages include repeated visits. A missing reading leaves that measure
unknown for its scenario in that period. A missing scenario has no rate.
Matching proportions alone cannot establish savings or comparable quality.

## Administrator setup

Use a managed Windows installation with Windows in C:\Windows. Assign a
separate controls authority to the company. It holds an Ed25519 signing key
outside the Composer workspace. Verify custody and the public key through
an independent channel. Use 64-bit machine policy to set a REG_SZ value
named `Ed25519SPKI` containing the public key in standard Base64-encoded
DER SubjectPublicKeyInfo at the following key.

```text
HKLM\SOFTWARE\Policies\BlueprintComposer\InvoiceReview\<company-uuid>
```

Use the local company UUID from the reviewed scope. Operators must have
read-only access to this policy and no access to the private key. Avoid
self-administered devices for independent assurance. Verify company and
deployment mappings separately from the user's scope file. Removing or
replacing the key invalidates old reports on the next check. This is a
point-in-time check with no historical key store or automatic revocation.
Non-Windows systems and absent policy cannot corroborate a report.

## Controls team procedure

1. Receive the approved scope file through the organization's normal
   transfer channel. It contains pseudonymous operational information.
2. Confirm company, process and blueprint identities and revisions, the
   published workflow URL and service revision, population, cases, scenarios
   and step timestamps against independent records. Decline mismatched
   scopes. Do not echo a scope without reconciling it.
3. Determine the correctness of each case independently. Use true for a
   correct decision, false for a failure and null for missing evidence.
   Include exactly one verdict per supplied case.
4. Build the following object with the downloaded scope substituted for
   the empty object. Preserve its property and record order. The issue
   time is UTC, after the last event and no later than the current time.

```json
{
  "purpose": "composer.invoice-quality.v1",
  "issuedAt": "2026-03-05T12:00:00Z",
  "scope": {},
  "verdicts": [
    {"case": "case-001", "correct": true},
    {"case": "case-002", "correct": null}
  ]
}
```

5. Serialize with JavaScript JSON.stringify semantics, without indentation
   or trailing newline. Sign those exact UTF-8 bytes with Ed25519. Return
   a JSON file with only two fields. The string `message` holds the serialized
   text and `signature` holds the standard padded Base64 signature. The
   message limit is 300,000 characters. The file limit is 480,000 bytes.
   No key or key location belongs in the report.

A report covers only the stated historical verdicts. It does not certify
deployment safety, causal effects, cost, duration, sampling fairness or
the current state of the business. Composer does not persist the comparison.
Keep the signed evidence and the source review in the controls system.

## Automated coverage

On pushes to main, the GitHub-hosted Windows runner creates a temporary
company and simulates publication in a disposable SQLite workspace.
The test records a synthetic cohort shaped like an observed submission
through the owner review path. It checks the local HTTP API before key
installation, after installation, after rotation with both the previous
and current signatures, and after removal. Only a random test company’s
public key is installed. The test reopens the database to check that the
journal is unchanged. This exercise supplies no evidence about real
invoices or an organization's independent review system.

## Find a decision from the company target

In Company model, open the process, expand **Company targets** and choose
**Review evidence for these targets**. The first section lists the latest
decision for each sample against each current key result. Select a decision
to open its full review. Earlier decisions remain under the sample. A change
to company goals starts a fresh list, even when a metric keeps its name.

Choose **Previous review** to see why a decision changed. Composer lists
which review fields changed and marks earlier decisions **Superseded**.
These reviews describe the same invoice sample and target revision.
A revised decision alone provides no evidence of improved performance.

Read baseline and follow-up separately. Two samples can cover the same cases
or have different populations. Their readings are never added together.
Expand a sample and choose **Trace individual cases**. Select a case by
position and scenario to see recorded visits, repeat steps, effort, credits
and the first difference from replay. Step labels appear only for the
matching blueprint revision. Older records retain their step IDs.
On a current, linked revision, **Show on process map** selects the step
behind a visit. Finish any unsaved target review before leaving the page.
A repeated visit can follow the expected route. Missing readings stay unknown.

Check the source and revision before drawing conclusions. An operator report
by itself does not independently verify that the company met its target.

## Compare quality with a company target

Save a review using **Correct cases (%)** for an observed sample. Confirm
the measure, population and period with the objective owner. For a complete
review linked to the current design, open **Compare quality with signed
verdicts**. Download the scope and follow the independent review steps above.
Upload the signed report there to see how the confirmed percentage compares
with the target. For example, 93 correct cases out of 100 against a 95%
target gives a difference of −2 percentage points.

Composer checks the current local goal and deployment records again.
A changed revision, incomplete sample, open reporting period (UTC),
unresolved disagreement or missing verdict prevents a comparison. The
operator remains responsible for matching the sample to the goal. The
reviewer confirms only the individual verdicts. Closing the evidence view
clears the comparison. It never updates the goal or establishes savings.

## Rehearse a receipt check in another company

After reviewing a later sample and choosing **Keep current design**, preview
the reusable design and inspect the exact file before downloading. Composer
builds the general receipt check from the public starter. Company edits,
review comments, goals, deployment links and observations stay local.

In **Blueprint library**, import the downloaded file and review its source.
Add it to your library, open **Compare** and play **Short receipt**. Prevention
shows the imported routing. Assisted and Manual illustrate the public example.
Close Compare, then choose **Process details → Overview → Use in a company**.
Choose the destination and review local roles. If the workspace has no companies
yet, choose **Add company** on the overview. Open the new company draft and
repeat the comparison.

This read-only comparison is available for the supported pattern with unchanged
steps, routes and collection definitions. It cannot restore another company's
baseline or establish an operating result. Check local policy, evidence and
permissions before deciding how to use the design.

## Compare handling time and rework locally

In the invoice lab, expand **Optimize & Reuse → Improvement history**,
then **Compare handling time and rework**. Choose **Try example** or
download the JSON example and replace its figures with de-identified
totals. Open a local file up to 1 MB. Check the measurement rules and
expand each site to see its source, revision and corrections. Closing
the comparison or its history clears the preview.

This separate preview uses supplied totals. It does not read
the journal, verify the source, or update a company target. From `app`
with development dependencies installed, run

```sh
node --import tsx server/invoice-impact-cli.ts ../samples/invoice-impact.json
```

In the synthetic example, North handles 1,000 exceptions in each period.
Average human effort drops from 20 to 14 minutes. At the later volume that
frees an estimated 100 gross hours. Reopenings rise from 2% to 5%, above
the 3% ceiling. The result is **Mixed**. West stays on the original design
and improves by three minutes. North's additional three-minute reduction
is descriptive. Differences in staffing or demand could also explain it.

### Compare cash spending

Expand **Compare cash spending**. In the example North pays the same
payroll in both months. Credit charges rise by USD 75, licensing rises by
USD 25 and other operating costs fall by USD 100. Operating spend is
unchanged. After USD 500 of implementation costs the net change is
negative USD 500, a single-period return of −100%. The 100 hours freed
may still be useful for other work. The quality ceiling is still breached.

The optional `cash` object belongs to a specific period version. Use the
same population and currency for every participating site. Supply actual
paid amounts as nonnegative decimal strings with up to six decimal places.
Enter zero explicitly for no spending. Omit unknown amounts or use null.

| Field | Meaning |
| --- | --- |
| `currency` | Three uppercase letters for one reporting currency. No conversion is performed. |
| `source`, `allocation`, `basis` | De-identified source, unique period allocation ID and explanation of how the expense was assigned. |
| `reviewed` | Set to true only after checking coverage, allocation and double counting. |
| `labor` | Payroll and contractor payments attributed to this work. Never multiply freed time by an hourly rate here. |
| `credits`, `licenses`, `operations` | Paid usage charges, licensing and all other recurring costs. Exclude charges already counted in another category. |
| `implementation` | Zero in the earlier period. Assign incremental implementation costs once in the later period. |

Operating reduction equals earlier operating spend less later operating
spend. Deduct implementation spend once for net change. Divide net change
by positive implementation spend for the single-period percentage. This
does not annualize the result or identify the cause. Review staffing,
allocation changes and quality alongside the figures.

A correction must include its own cash record. A missing input, incomplete
operating comparison, change in site volume, repeated allocation ID,
unreviewed allocation or currency mismatch suppresses the cash comparison.
A zero investment leaves the net change visible and ROI unknown. The
reference site never contributes to the cash totals. These are supplied
figures with no independent verification.

### Compare companies

For companies with several sites, use **Compare company totals**.
Composer weights each period by case volume. If more work moves to a
slower site, the company average can worsen even when each site speeds
up. Check flagged companies alongside the enterprise and site results.
Use a distinct company identifier across environments. Missing or
incompatible site evidence prevents pooled comparisons.

Use one process, population, metric definition and set of thresholds per
file. Each company and site pair should occur once. Include manual and
failed cases. Count each reopened case once. Supply total human minutes,
never elapsed workflow duration. Allow the full rework window to finish
before reporting. Confirm comparable case mix and seasonality yourself.

**Check the comparison** flags changes in eligible volume, period length,
weekday counts and calendar month, quarter or year ends. For example, a
Saturday–Sunday baseline compared with Friday–Saturday includes one fewer
Sunday and one more Friday. Check the staffing schedule, holidays, seasonal
demand and actual fiscal close before interpreting a faster average.
These hints appear in site evidence and operating impact reviews. They do
not adjust the results or establish that two periods are comparable.
Mark overlapping changes and use null for unknown counts or minutes.
Append corrections in order with a later UTC timestamp and a reason.
Keep the original file privately for comparison. File history is not
independently verified.

Review each site's gaps, volume changes and regressions before using
the pooled report. Changes in site mix can affect pooled averages.
A negative capacity figure indicates more effort. A positive target
gap means slower than target. A zero baseline suppresses relative change.
The command returns 1 for invalid input or 2 for incomplete comparisons.
A complete report can still show a breach. Report output contains the
input observations and should stay private.

## Follow the same rollout over time

Expand **Compare handling time and rework** in the invoice journal and
choose **Try example**. Select a period to see its comparison with January.
In the example, March gains capacity but exceeds the reopening ceiling.
May and July improve on January without that breach. The figures do not
show what caused the change.

Download the example or use `samples/invoice-trend.json`. The original
two-period file remains valid. Add up to 24 ordered `followUps` after the
first comparison. Include each original company, site and environment once,
the same operating revision, a new `after` period and fresh comparability
and concurrent-change flags. Use non-overlapping periods of the baseline
length. Supply null readings where unknown. Use the period's versions for
corrections. The latest version determines its reading. Include an unchanged
reference only when measured for that period. Cash figures are per period,
never cumulative. The CLI returns later comparisons in `followUps` and exits
with 2 if any period has incomplete pooled or supplied reference evidence.

This preview does not save a performance baseline in the company model.
Keep the source file for later review.
