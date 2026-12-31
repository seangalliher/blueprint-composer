# Company and enterprise history

Proposal [#141](https://github.com/seangalliher/blueprint-composer/issues/141). Extend the operating history and date selection in #124. Use [configuration capture](company-capture.md) as one source. Replay enterprise structure designs and manual work reported by owners in one company. Automatic deployment history and a unified timeline across all layers remain planned.

## Compare enterprise structures

Open **Company model → Company structure → History**. Save or discard
pending edits before switching views. The current company list is a
filter. A revision shows only the relationships that were saved with it.

* Set **Effective on** to the day you want to examine. Use **Compare with**
  to choose an earlier day. For example, compare the week before a planned
  acquisition with the day the buyer takes a 60% stake. Expand a relationship
  to see both sides. A new service assignment is separate from ownership.
* Use the revision slider, arrow keys or **Structure revisions** to visit
  individual saves. **Compare previous revision** can show a correction
  made to the same effective day. Date lookup uses the last eligible save
  for that day. Without an earlier design, the view says **Recorded**.
* Set **Recorded through (UTC)** to restrict the evidence to what had
  been saved through that day. Older installations did not record save
  dates. Those revisions remain available without a cutoff, with any
  fallback label marked as the current name.
* To reuse relationships, open History from the latest structure, leave
  the recording cutoff blank, move to an earlier revision and choose one
  company under **Company today**. Expand **Preview structure draft**.
  Check every proposed addition, change and removal against the latest
  version. The preview uses current names. It changes only that company's
  direct owners and the services and decisions assigned for it. Missing
  historical assignment data leaves current responsibilities in place.
  A restricted directory or circular ownership prevents reuse.
  **Start structure draft** opens an editable local proposal. Discard it
  or choose an effective date and **Save structure** to append a revision.
  History shows which revision you started from. No deployed system, access
  right, approval, process or workflow is restored.
* Expand **Workflow links** to see which owners share a Studio workflow
  across the selected companies. Compare saved revisions and check each
  side for missing links or conflicting Studio checks before planning a
  rollout. Link numbers apply only to this comparison.
  If two owners have conflicting records, expand the workflow and look
  under the later structure. For example, a parent’s invoice check can
  match its earlier record while a joint venture’s check differs. Follow
  up with both owners before assuming a rollout. Missing revision evidence
  or duplicate links prevent a reliable comparison for that process.
* Open **Strategy and capabilities** to compare what each participating
  company was aiming for at the time of each save. Expand a company and a
  changed key result to see both targets, periods, owners and capabilities.
  **Include unchanged goals** also shows the supporting process versions
  saved with the goals. Compare them with **Process designs** to check for
  later revisions. Earlier structure saves without goal history remain
  unknown. An explicit **No goals saved** means there was no saved company
  goal model at that point. These targets are plans, not measured results.
* Expand **Process designs** to compare local processes at the two saves.
  Use **Company today** to focus on one participant. Open a process to see
  the owner, outcome, measure, blueprint revision, agent step count and
  number of workflow links for that revision. Expand **Agents and approvals**
  to compare who handles each step even if the agent count stayed the same.
  Composer matches steps by identity within that process. It shows both roles
  when a lane changes. A step seen on one side may have changed type or been
  replaced. A lane describes the design and cannot establish access rights.
  Expand **Apps and skills** to check the saved collection revision, app
  owner, approval step, skill rule and business skill read step. A missing
  binding needs review. Older saves without this history stay unknown.
  These links describe the local design and cannot confirm installation.
  In **Workflow links**, check which company processes gained or lost a
  link even when the total stayed the same. Open a workflow to see the
  process owners. **Check links** means that a changed blueprint or
  incomplete history prevents confirming a difference. A local link
  change does not tell you whether a workflow is running.
  **Include unchanged processes**
  lets you check what stayed the same during an ownership change. These are
  designs at save time. Their presence does not establish when a company
  started operating or whether ownership affected its performance.
  Earlier versions of Composer did not record these links. A company outside
  a relationship, a missing revision or a link you can no longer access
  leaves a gap. See [AD-0120](../architecture/decisions/AD-0120-structure-process-history.md).
* Expand **Company names** for the separate journal of names and business
  unit labels. Renaming a company preserves its identity. The journal starts
  with changes saved in this build. A name change alone does not transfer
  ownership. Its save date does not establish its legal effective date.

**Back to structure** returns to the previous selection. Viewing history
does not save or restore anything. The local journal is part of workspace
backups and is excluded from portable blueprints. See
[AD-0101](../architecture/decisions/AD-0101-enterprise-history.md).

## Compare company goals

Open **Company model → Review history** after saving at least two versions
of company goals. Choose the earlier and later revisions. **Earlier** and
**Later** shift the pair together. **Include unchanged** shows the context
when, for example, a payment target changed while its supporting process
and agent stayed the same.

Choose **Trace supporting work and results** below a key result to see the processes,
owners, agent steps and workflow links behind each revision of the target.
For example, raising the on-time payment target from 98% to 99% can leave
the invoice process unchanged. Its design still appears in the trace.
Choose **Include unchanged**, then **Trace business targets** under the
process to see which objectives and owners depend on that capability.
Switching revisions closes the trace. The comparison counts changes to the
saved design only. The design alone cannot show whether invoices were paid faster.

Expand an **Operating review** in that trace to compare the baseline and
follow-up for one site. For example, handling time might fall from 20 to
14 minutes per case while too many invoices are reopened. The review stays
with the original goal even if the target changes. It shows the process
and blueprint versions for both periods and the date the owner recorded
the decision. Later corrections can invalidate coverage. In that case the
trace explains the gap and withholds the comparison. Unlinked reports
and samples from other sites are never pooled into a company result.

Each side shows the recorded strategy, objectives, owners, key results,
capabilities and process links. The process view uses the exact linked
process and blueprint revisions. It lists the owner, agent step labels
and lanes, and workflow names and status as recorded. Missing evidence
appears as unknown. An absent link describes the saved design only.
It does not establish that a workflow was deleted or stopped running.

Company labels and save dates are recorded with new goal revisions.
Older entries can lack this information. A target change is a design
decision. Assess actual performance separately with operational evidence.
See [AD-0102](../architecture/decisions/AD-0102-goal-history.md).

## Try the owner timeline

Open **Company model → Change plans → Operating history → Timeline**.
Select the day the work took place. Set **Reports recorded through** to
the last UTC day of evidence you want to consider. Both fields use whole
UTC days. The heading identifies the current company. Entries use the
process name, process version, blueprint revision, owner and controls from
the report. The timeline excludes current proposals and unreported work.

For example, an owner records a March 1–31 assignment on April 5. On
March 15, with the evidence cutoff set to March 31, coverage is unknown.
Set the cutoff to April 5 to see the March assignment. A later correction
for March 15 takes precedence only for that date and only once included
by the cutoff. The original report stays in the chronological list.

Drag **Browse operating days** or use the left and right arrow keys to
move one UTC day at a time. If today falls beyond the reporting period,
use **Go to last reported day** to focus the timeline. The bar covers days with at least one visible
assignment in this scope. It can include several overlapping sites and
does not imply full company coverage. Changing the reporting cutoff
rebuilds the bar. With no visible reports, the bar disappears.

Choose **Compare with next change** to keep the selected day as the
baseline and advance to the next report boundary. For example, compare
March 31 with April 1 to see which assignments lack April confirmation.

Use **Previous change** or **Next change** for period boundaries, or choose
a report in the list to jump to its first day. Compare with an earlier
day under the same evidence cutoff. Coverage ending means the next day is
unconfirmed unless another report covers it. It does not establish when
a team began or stopped work. **Return to today** resets both dates and
clears the comparison. Switching to As-is returns to all available reports
for the selected operating date.

This projection uses existing local records as described in
[AD-0086](../architecture/decisions/AD-0086-owner-timeline.md). It does
not establish ERP deployment, workflow execution or business impact.

## Try an earlier division of responsibilities

In Timeline, inspect a saved design, expand **Use earlier responsibilities**
and choose **Draft roles from** the day you want. Opening the timeline or
inspecting either day only reads saved information. The button saves an
editable local change plan in the same company. When a plan already exists
for that report, look for its name under **All plans**.

For example, accounts payable handled reviews in March and a regional
team took over in April. Choose March to compare those responsibilities
with the current process. Edit the proposed owner, save exceptions and
reopen the plan to continue. The source date and revisions stay with it.

The plan starts with the reported owner and reviewer and uses the saved
blueprint lanes for matching read, action and approval steps. Missing,
renamed and retyped steps are skipped. A lane is a design assignment,
not proof that someone performed the work. Agent ownership, company
settings and the process diagram still follow the current design.
The plan neither restores a workflow nor changes operating records.
If someone records a correction while you compare, reopen the timeline
and review the updated evidence before trying again.

## Inspect a reported design

In **Timeline**, choose **Inspect saved design** under a reported site.
The process owner, goal, measure, blueprint review status, step roles,
outgoing routes and linked workflow names come from the versions the
report references. The operating date describes the reported work. Save
dates show when Composer recorded the design. They may be later.

Choose an earlier operating day and **Inspect saved designs**. For two
revisions of one blueprint, the view starts with changes. Choose **Show
all steps** for the unchanged context. A renamed step keeps its identity.
A different workflow with the same name appears as one removed link and
one added link. Step details can change without exposing instructions.

If one day has no owner report, only the documented side appears. Two
different blueprints stay separate. A correction or missing revision can
require reopening history. Composer never substitutes the newest design.
Changing the date or evidence cutoff closes the detail view.

This is a comparison of saved designs, including draft links. It cannot
establish deployment, transaction history, approval authority, or impact.
See [AD-0092](../architecture/decisions/AD-0092-reported-designs.md).

## What changed since the acquisition?

A group leader chooses **History** on the existing enterprise map. The map stays in place. A date control opens below it. The leader picks the acquisition date and today. One company joined, two plants gained production scheduling and three companies moved to a new invoice review workflow. Select the acquired company to see what it inherited, what it changed and what remains unverified.

The model should answer both “How was the business operating then?” and “What evidence did we have at the time?”

## Interaction

- Default to the selected scope and latest known state. Offer a date picker, previous and next change, play, pause, compare and return to today. Support keyboard operation, reduced motion and a list with the same detail. Preserve date, filters and selection while drilling into a company, process or dependency.
- Use the organization hierarchy for enterprise changes, the process map for handoffs and the configuration tree for setup. Highlight added, changed, moved, retired and unknown items with labels and shapes. Keep unchanged context quiet. Group large changes by initiative, approval or rollout wave. Count a shared change once and list affected companies separately.
- Open a change to show before and after, reason, source, owner and approval where available, affected dependencies and related outcomes. Follow a process back to a capability, OKR and strategy or forward to the people, agents, workflows, apps and skills supporting it at that date. Display measured results separately from forecasts. Temporal proximity alone cannot establish business value.
- Show proposed changes on demand. Comparing the plan with rollout should distinguish configuration, deployment, activation and evidence of use. Offer **Create draft from this date** with fresh bindings and a current compatibility check. Never rewind ERP data, restore access, activate a workflow or revive a prior approval.

## Record history before building playback

1. Assign durable identities to objects and relationships. Track display names, ownership percentages, operating assignments, parent changes, legal entity bindings, environment, component versions and dependency edges over time. Retain predecessor links for mergers and splits. A rename keeps identity. Reusing a company code must not join unrelated companies.
2. For each revision record event ID, entity or edge ID, prior revision, action, source, scope, evidence reference, recorded UTC instant, effective interval, precision, reason, initiative and approver if available. Use start-inclusive and end-exclusive intervals. Record business dates with the relevant timezone. Distinguish design, approval, deployment, configuration observed, operation confirmed and retirement.
3. Preserve two dates. A scan on June 10 may first see a module. Record “First observed June 10”. If an approved record received June 15 establishes a May 20 activation, append a linked correction. Today's reconstruction of June 1 can show it active. A view limited to evidence recorded by June 1 must still show unknown. Never infer the day a module was enabled from its first record or the day an agent was created from its first listing.
4. Bootstrap existing workspaces at the earliest supported revision. Show earlier gaps. Store versioned changes with periodic checkpoints, deduplicate repeated imports using stable source identifiers and rebuild historical views from revisions valid at both selected dates. Do not silently apply today's hierarchy or shared blueprint to a historical company.
5. Enforce current access on historical rows, graph paths, counts and exports. Keep restricted evidence separate from portable designs. Respect deletion and retention requirements. Show unavailable evidence without exposing protected details. Limit comparisons to equivalent scopes. Losing permission cannot prove retirement.

## Acceptance walkthrough

| Milestone | Evidence required | Expected result |
| --- | --- | --- |
| Group acquires Plant B | Dated ownership change | B appears on the effective date. Its existing ERP setup is marked first observed when captured. |
| Production scheduling added | Capability design, configuration scan, separate owner confirmation | Users can see the gap between planned, configured and operating. |
| New agent and app support invoice review | Versioned process links and per-company deployment receipts | One shared design appears across sites. Only deployed targets show the new version. |
| Workflow upgraded while B retains a local exception | Version bindings, approval and expiry | Compare shows the local exception and the date drift review becomes necessary. |
| Company renamed, late correction received, access narrowed | Stable identity, correction event and access policy | No duplicate company, both historical questions reproducible, no hidden objects disclosed. |

### Plan a measurement before rollout

Open **Change plans → Operating history → Timeline**. Select the final
day of a completed baseline period, leave the earlier comparison day
blank and choose **Measure impact · Time and rework** for a reported
team. Record an expected improvement, owner, planned adoption and review
dates, reporting period length, handling target and reopening ceiling.
Use total labor minutes divided by measured cases and distinct reopened
cases divided by measured cases. Lower is better for both. Include all
eligible cases, including manual work and failures. Specify how long the
team counts reopenings. Let that observation window close before review.
Optional unit rates are assumptions. Unknown rates stay blank.

**Save performance baseline** fixes one plan per reported assignment and
baseline end day. A day already used in a retrospective baseline cannot
be converted into a pre-rollout plan. A linked company goal comes from
the baseline design. The plan stays in the local workspace.

After rollout, record the team's follow-up operating report. Choose the
last day of that period and enter the original baseline end day as the
earlier date. The matching plan supplies the baseline and rules. Confirm
actual adoption on the first reading. It must follow the day the plan was
saved and precede the full follow-up window. Exclude any further transition
days when selecting the period. Later readings use that same adoption date.
The source reports and the reported adoption do not prove deployment.
A superseding report can invalidate coverage. No system is provisioned,
no company targets change and no reminder is sent.

### Measure impact from the timeline

Open **Change plans → Operating history → Timeline**. Select a day and an earlier day
covered by reports for the same team and process. Expand **Measure impact · Time and rework**.
Each day ends a reporting window of equal length. Enter de-identified totals, the
population, reopening rule and sources. Preview the result before recording the
owner's decision and next review date. This is a retrospective assessment of reported
work. It cannot confirm a rollout or establish why the numbers changed.

To add a follow-up, retain the earlier day and select a later window under the same
two reports. The first saved review fixes the baseline and rules for this series.
Revisiting the same pair of days appends a correction. Older decisions stay visible.
A different pair of reports starts a separate series. The process and blueprint
versions are the versions linked when work was reported. A window spanning a gap
or superseding report cannot be saved. Historical cutoffs show only reviews saved
by then. Only today's cutoff permits a new review. Blank measurements are unknown.
Reviews stay in the local workspace. They do not update targets or shared designs.

### Relate a review to a company target

When starting a series, choose an optional company key result. For a
retrospective comparison, only targets linked through a capability to the
later report's exact process and blueprint versions appear. A prospective
plan uses the earlier report's design. A target chosen retrospectively does not establish when it
became effective. The first review fixes that target and its goals revision
for this series. Later goal edits leave the original comparison intact.

Choose **Context only** for a broader objective. For a lower-is-better metric,
choose minutes per case or reopening percentage and confirm that the population,
period and units match for each reading. With incomplete evidence or without
that confirmation, no gap is calculated against the company target. The local
handling target and rework ceiling remain independent. A good time result can
still breach a quality control. The proposal's evidence shows the original
objective, target and owner. This does not update the company's key result.

### Attach reported spending

Open a saved impact review and select **Reported cash spending → Add spending**.
Enter actual labor, credit, licensing and operating outlays for each period.
Record incremental implementation spending in the follow-up. Use distinct
allocation references and a common currency. Explain how the expenses were
assigned. Enter zero only for confirmed zeroes. A missing charge, unequal case
volumes or incomplete comparison prevents calculating the return. At zero
investment, the net spending change can still be shown without an ROI.

Preview and save. A correction supplies both statements again and keeps earlier
versions available. The reporting cutoff limits which statements appear.
A corrected operating review needs its own spending evidence. A linked plan
can read the original review's spending. Figures are local, self-reported and
limited to one comparison. Do not add returns across follow-ups or assume
that released hours reduced payroll.

### Propose a change from a review

Record **Keep** to leave the process in place. **Tune**, **Investigate**,
**Expand** and **Propose reversal** each allow a separate local proposal.
All five decisions require a future review date. Saving a decision alone
never creates a plan. A proposal keeps a reference to the original decision
and its next review date, even if the owner later records a correction.

Expand a saved impact review with today's reporting cutoff. Choose **Create
linked change plan** to compare a local change against the current process.
The plan starts with current fields even for a proposed reversal. Review the
dates, owner decision and **Evidence behind this plan** before editing.
Earlier corrections, interrupted coverage and decisions to keep the process
cannot start new proposals. Existing plans retain their original review and
show a warning if a later correction has replaced the reading.

Return to the same team in operating history and choose **Open linked change
plan** to resume work. Discarding a proposal leaves reviews intact. Editing
a plan never changes the reported work, sends a message or deploys anything.

### Studio check history

In Business Core, expand a process and choose **Studio check history** beside a verified workflow.
The history is local to the company, process, sandbox and workflow. Filter by the UTC date
of the check. Earlier links are labeled separately. A check records what Studio reported
at that instant, not when someone deployed the workflow or whether it ran. Missing access
can look like a missing workflow. Only the latest matching check informs readiness.
An older workspace can show its last saved check. Overwritten observations cannot be recovered.
The history stays in the local workspace and requires a current verified link to view.

Build in order. First replay saved process revisions, approved baselines and captures for one company. Then add enterprise ownership and shared dependencies. Finally add rollout playback and draft creation. Validate reload, out-of-order imports, identical timestamps, timezone boundaries, missing scans and comparison after a schema upgrade. Require the same results from replay and a checkpoint. Record the history storage and migration decision before implementation.

### Compare sites across companies

Open a saved impact review and select **Compare sites across companies**.
Composer reads local operating reviews through the selected UTC cutoff.
It matches the process ID or normalized process name, the exact population
description, baseline and follow-up end dates, and reporting length.
It excludes superseded readings and interrupted windows. Company names
come from the current directory. Review the site evidence before including
a match. An identical process name alone cannot establish equivalence.

Select **Include in totals** for each additional site with distinct cases.
A site can only appear once per company. The combined and company readings
divide total minutes and reopenings by actual case counts in each period.
Check local regressions and control breaches even when the combined result
improves. Incomplete readings remain visible but cannot enter the totals.

When work shifts between sites, open **What if each site kept its original
share of cases?** Compare reported minutes and reopening rates with an
estimate that holds site shares fixed. For example, if the faster site goes
from handling 80% to 20% of cases, the group can look slower even if each
site saves two minutes. Check which sites received different work before
crediting a rollout. The estimate leaves all reported measures intact.

Choose **Unchanged reference** for one site outside those totals. This
requires a single continuous owner report with no intervening revision
or declared rollout. Confirm comparable populations and that the reference
was unaffected. If time falls from 20 to 14 minutes here and from 20 to 17
at the reference site, the additional reduction is three minutes per case.
The comparison assumes similar underlying trends and cannot establish
causation. Site choices are temporary. Close and reopen to refresh.

### Read a rollout against its baseline

In **Measure impact · Time and rework**, **Rollout and results** starts
with the first eligible follow-up. Compare minutes per case and reopened
cases separately. The bars use a different scale for each measure. A
faster process can still exceed the reopening ceiling. A missing reading
leaves a gap. Choose **Open evidence** on a period to inspect its reports
and decision, then **Back to trend** to return to that period.
Each linked reading shows the goal saved at review time. Context-only
links and unconfirmed measures cannot establish progress against a target.

**Excluded reviews** explains which readings a newer review replaced or
a later operating report interrupted. They stay outside the chart even
when all follow-ups have been excluded. Open an excluded review to see
the original evidence and decision. The recording cutoff limits which
corrections were known at the time.

The diamond marks the transition between the baseline and follow-ups.
A plan shows planned and reported full adoption and how early or late
the change was. A retrospective review shows the reported rollout dates.
An unknown date stays unknown. Dates are owner reports, not proof of
deployment. The same dates appear in linked company goal history.

### Compare staggered rollouts

For a planned rollout, enter the actual adoption day on the first follow-up.
For a retrospective review, open **Compare staggered rollouts (optional)**
and supply the first rollout day, full adoption day and source. Leave all
three blank when unknown. The baseline must finish before rollout begins.
Follow-up must start after full adoption. The first save fixes the timing
for the series. These dates document the owner's report only.

In **Compare sites across companies** choose **Days since full adoption**.
For example, sites going live March 5 and March 12 can compare March 14–15
against March 21–22. Both cover days 9–10 after adoption. Baseline offsets,
population and window lengths must match too. Check seasonal differences
and confirm the same change was adopted. Changing modes resets site choices.
An unchanged reference has no adoption date and belongs in calendar mode.

Follow-ups against a planned baseline span changes of operating report.
The trend respects corrections and reporting cutoffs. Historical reviews
are retained even when later reports disqualify them from the trend.

### Compare rollout plans across the enterprise

Save a structure with participating companies, then open **History →
Rollout history**. Choose **Compare previous revision** to see both lists.
Each list uses the companies, processes and site plans recorded when that
structure was saved. **Company today** narrows both lists. Expand a site
to compare its planned adoption day with its reported day and see the
baseline, follow-up date and latest eligible result. A reported process
revision can differ from the design saved in the structure.

The effective day of a reorganization may differ from the recording day.
A new report or correction only appears in a subsequent structure save.
Earlier saves without rollout summaries show a gap. An empty summary means
no plans were recorded. Site results are owner reports, not proof of a
deployment, savings or causation. For source details, open the company’s
operating history and choose the same process, site and baseline.

### Check the rollout calendar

In **Measure impact · Time and rework**, open **Rollout calendar** to
compare sites for this process in the same company. The recording cutoff
applies to plans and reviews alike. Each planned date shows how many plans
have a reported adoption date. Expand a site for the owner, proposed change,
baseline source, timing, latest eligible reading and decision.

A missing follow-up means the first measurement date has passed without
an eligible report. A later correction can exclude an earlier reading.
Check the evidence before concluding that a site is late. Rollout dates
come from owner reports and cannot verify a deployment or explain a result.

### Revisit the original plan

Record one plan for each participating company and site before rollout.
Select the company key result to pin the strategic objective. Expand
**How results are calculated** to see the definitions for handling time,
reopening rate and case coverage. New plans keep the rules in force at
the time of planning. Changing a field clears confirmation.

In goal history, open a result's operating review and choose **What
changed?** to check for changes in revisions, responsibilities, controls
and supporting automation. Use the dated owner reports for details.
In site comparisons, check each site's calendar warnings and the unchanged
reference site's trend. Even similar movements across two dates cannot
establish what would have happened without the rollout.

### Check how current the source is

Use **Source current through** for the last UTC day covered by each
register. For a period ending March 15, a March 14 register leaves a
one-day gap even if someone uploads it on March 20. Composer will let you
record that follow-up but withholds impact estimates. Add a new review for
the same period when the complete counts arrive. The earlier version stays
in history. Wait for complete baseline data before fixing the baseline.

A blank date shows as unknown. Composer retains estimates from otherwise
comparable undated totals. Check the underlying source before relying on
them. The reported date alone does not establish completeness.

### Trace group results to a team

When recording manual work, use **Add agent or workflow version** to list
supporting automation documented in the team's source reference. Enter up
to 20 distinct components, with one version each for the reported dates.
Use separate reports when a version changes. These labels record what the
owner reported. They cannot verify execution or establish cause.

In **Compare sites across companies**, confirm the selection and expand
**Trace totals to site evidence**. Choose a site to inspect both periods,
including minutes, reopened cases, case counts and component versions.
An unchanged reference site stays outside the total.

Choose **View baseline totals** before a report arrives or **Compare period
totals** afterward. Check the case counts, effort, rework and policy limits.
For example, a fall from 20 to 14 minutes per case can still warrant tuning
when 5% reopen against a 3% ceiling. Look for the saved decision and review
date. Older summaries without totals stay incomplete.

### Explain an unfair comparison

If one team handled simpler cases this month, open **What could skew the
comparison?** and select **Case mix or complexity changed**. Select any
other concerns that apply. Preview the impact and save the review with
the owner's next action. The trend keeps the reasons and withholds an
estimate. These are reviewer observations. Composer cannot infer the
difficulty of individual cases from totals.

### Trace a structure draft

When starting from an earlier structure, optionally record why you changed it.
Keep sensitive details out of the local history. After saving, open History and
choose **Compare with source** to see what changed since that exact design.
**Compare previous revision** instead shows what changed in the last save.
The original company stays attached even if you edit a second company before
saving. Older revisions may identify only the source version.

### Check independent case records

[Compare staff time and rework against signed case records](operating-receipts.md) for a closed review. This optional check requires a separate organization-managed reviewer and leaves the original report unchanged.
