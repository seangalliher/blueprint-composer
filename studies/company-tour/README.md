# Company tour study

This optional local experiment supports [#144](https://github.com/seangalliher/blueprint-composer/issues/144)
and [AD-0084](../../docs/architecture/decisions/AD-0084-company-view.md).
It stays outside the app and installer. Use the bundled synthetic examples only.

## Optional study counts (#166)

In the Explorer sidebar under **Optional study counts**, check **Test session**
for rehearsal or automation. Choose **Start local counts** to opt in. Anyone
can use all features with counts off. The live report is the only output.
**Stop and clear counts**, leaving the page or an invalid model link clears
the session. Nothing is queued, stored, exported or transmitted. A separate
privacy review is required before any transmission. The installed desktop
app has no collector.

Each row counts sessions reaching a milestone once, even after backtracking.
One session begins at consent, with no earlier history. Open means open at
consent. All denominators are consenting sessions except as follows.

- Build starts at layer one. Count a layer on forward departure in order,
  including timed progression. Count the last layer and full build only on
  **Explore case** after a continuous attempt. Skips and new attempts can
  coexist with completion. Count these against build starts. Omit a dash
  from that layer's denominator when a design has fewer than eight layers.
- Entering the twin means loading an operating view, moving into the case
  or selecting something in the operating view. Among those sessions, count
  independent exploration only for a manual selection outside the active
  invoice guide. Automatic highlighting never qualifies.
- Count guide steps on matched tasks. Completion requires seven in order.
  Early departure and replay use guide starts as their denominator.
  Muted playback uses story sessions. Technical fallback covers unavailable
  3D or story failures, without recording the error, text or object.
- For a facilitated study, read only the counts the participant chooses
  to show. Add numerators and eligible denominators separately, excluding
  test sessions. A zero denominator means no observation. Never infer
  unique people, comprehension, productivity or ROI. Use the independent
  task rubric in [#155](https://github.com/seangalliher/blueprint-composer/issues/155)
  for understanding, including whether someone can explain the payment hold.

## Guided stories (#165)

In **dist/Explorer.html**, dismiss the invoice invitation, choose Summit Pumps
or West Advisory and expand **Guided stories** beside the selected object.
Choose **Open example story**, then **Play story**. Use the
**Previous stop** and **Next stop** buttons to read at your own pace.
Playback starts muted. Clear **Mute narration** to hear a supplied recording
or, for stops with no recording specified, an available local voice matching
the language. Slower voices get up to 30 extra seconds to finish. Changing speed
restarts device speech for the current caption. All text works in the 2D plan.

For Summit Pumps, **Review this stop in Composer** pauses playback and
selects the object described by the caption. Check the revision and object
before downloading. In Composer, open **Blueprint library → Import JSON**,
choose the downloaded file, review the invoice collection and go back to
the company preview. No automatic import or deployment occurs. In the
original Explorer tab choose **Return to stop** to revisit the caption,
object and linked case moment. Resume when ready. The return control lasts
for the current story in this tab. West Advisory supports story playback only.

To write a story, choose **Save story JSON** and edit the downloaded copy.
See [Summit Pumps](summit.story.json) and [West Advisory](west.story.json).
Select your edited file with any recordings in the same file picker.
The original blueprint and the story travel separately. Saving the story
keeps credits, references and skipped stops, without bundling the recordings.

- Keep the `composer.story/v1` format, source, revision, process and digest
  (when present) matched to the preview. Set title, language (such as en-US),
  author and license. Use CC-BY-4.0 or CC0-1.0 for both story and recording credits.
- Supply 1–32 stops in order. Each needs an existing object ID, a plain text
  alternative (`text`), a `caption` and whole `seconds` from 3 to 90. Optional
  `camera` hints are `fit` for the spatial view and `plan` to switch to 2D.
  An optional whole `moment` (starting at 1) selects a simulated case
  moment alongside the object. Omit it to keep the existing timeline position.
  Unknown objects are listed and skipped. A wrong revision or no matching
  objects prevents playback. Limit prose fields to 500 characters each
  and the UTF-8 JSON file to 64 KiB.
- Optional `audio` needs `file` (for example `intro.wav`), `author`, `license`
  and `digest` (prefix `sha256:` followed by the lowercase SHA-256 of the file).
  Use a simple filename with letters, numbers, underscores or hyphens.
  Supply mono 16-bit PCM WAV, 8000–48000 Hz, standard 44-byte header without
  metadata, no longer than the stop, up to 32 MiB total. Missing or invalid
  recordings leave captions available. No external audio is fetched.
- Use only public synthetic examples. Check redistribution rights and review
  all speech and text yourself. Format validation cannot detect private
  information in a caption or recording.

## Trace the invoice (#163)

On a first visit to **dist/Explorer.html**, choose **Trace the invoice**
or dismiss the invitation. **Replay guide** starts it again. A single
local preference remembers that choice when storage is available.
Direct links, construction handoffs and other companies bypass the offer.

Each hint highlights an actual control. The gold button moves focus
to it. Use the control to advance. If you explore elsewhere, use the
same button to find your place again. **Return to my view** restores
the previous selection, moment, view, search and simulation settings.
**Keep exploring** leaves you with the AP owner selected.

### Independent first-use check

Run separately from the timed 2D and 3D comparison. Use a fresh browser
profile with the synthetic Summit Pumps revision 1 example and consent.
Record input method, device, study commit and whether the guide was used.
Ask without pointing at controls or providing the answer:

> Why did this invoice stop? Show what changed, who can decide what happens
> to the explanation and whether anyone here can release payment.

Record unaided, guided or incomplete for each answer. Record any facilitator
hint separately. A complete answer identifies ten billed against eight
recorded, the confirmed split delivery, the analyst's recommendation and
the AP owner's review of the draft. No payment release authority is shown.
Do not count an automated check as an independent result. Report only
anonymous findings under #155 and #163.

## Build the model (#161)

In **dist/Explorer.html**, choose **Build the model**. Start in the 2D plan
and step forward with **Next layer**, or select **Play build**. Inspect any
visible object to pause. Switching views also pauses and keeps your layer.
**Exit build** returns to your earlier case and selection. **Skip to case**
and **Explore case** keep your case moment and the object you picked.
If you chose nothing, you start at company scope. Use **Locate event**
to jump to the step shown on the timeline. Automatic layer highlights
never replace your selection.

Try it with Summit Pumps revision 1. Which records show whether all ten
billed pumps arrived? Who decides whether to retain a draft? Compare the
answer with the Connections panel when the workflow appears. Repeat with
West Advisory. Its shared manager reviews remote requests, and no core
record layer is supplied. The historical examples have their own revisions.

This study adapts the [site assembly](https://companycomposer.com/?build=1#model)
to the checked projection from [#151](https://github.com/seangalliher/blueprint-composer/issues/151).
Both renderers reuse the same floor order. Assembly only changes visibility,
never the downloadable model. It runs locally without narration or analytics.
Track the optional tour in [#143](https://github.com/seangalliher/blueprint-composer/issues/143),
the investigation in [#144](https://github.com/seangalliher/blueprint-composer/issues/144)
and the library preview in [#153](https://github.com/seangalliher/blueprint-composer/issues/153).
Independent comprehension and installed app checks remain open.

## From the model to operations (#162)

At the last layer, select the AP owner and choose **Explore case**.
Advance to moment five, the human review. Open **Propose improvement**
and see how checking receipts earlier could affect the queue. With
monthly volume 50% higher and the agent available, the example projects
60 waiting cases today and 15 under the proposed design. Both numbers
are estimates. The proposal preserves human review and the payment hold.
**Return to case** keeps the same time and selection. A download still
contains the original assumptions.

The operating link includes the return layer and its object. Reopening
that link goes directly to the case. **Return to build** goes back to
the saved layer. Company and revision changes reset the return path.
The comparison requires the exact source, revision, process and digest.
No connected environment, deployed changes or observed metrics are present.

## Follow the work (#164)

Choose **Split delivery**, **Unconfirmed receipt** or **Analyst offline**
on Summit Pumps revision 1. All three use synthetic invoice INV-S01. The
clock shows illustrative elapsed minutes. The slip and confirmation share
minute four and have different sequence numbers. A missing confirmation
leads to investigation. An unavailable agent routes work to a person.
Neither alternative borrows an approval from the completed example.

Use the two buttons above the evidence IDs to inspect the participant and
step independently. The timeline keeps both highlighted while you explore.
In 3D the blue dot marks the participant and the gold dot marks the step.
At angles where the trace would be clipped or covered, use the text pair
or **Fit model**. Pause, switch views or enable reduced motion to stop the
animated trace. The case clock alone advances the rehearsal.

The browser checks report median and maximum elapsed milliseconds between
a seek and the next animation frame over 14 seeks per view. This measures
response on the test machine, including frame scheduling and rendering work
in the event handler. It does not measure GPU completion or device FPS.

## Who wrote the explanation? (#141)

Open **Company history** in the Summit Pumps Explorer. Choose January
and **Trace the explanation**. Follow the AP specialist link, then select
the explanation again and switch to June. The specialist now verifies
a draft from the discrepancy analyst. The AP owner still decides. Open
the analyst in 3D and return to January. The selection moves to the
process because the January record has no analyst. Use the final case
moment to check the missing June duration.

Both snapshots are synthetic, scoped to the invoice team and keyed by
the independent `summit-history` source and revision. They describe two
designs, with no claim about when an agent was installed or what it saved.
A link restores the chosen period, object, view and case moment. Select
**Library example** to return to simulation and export. Neither historical
design is a release of the downloadable model.

## Sharing a selection

Use the URL from **Explorer.web.html** to share a selection on the same
host. For the offline build, send the fragment after the `#` along with
the same build. Local file paths can identify your computer. The library
example records the model digest alongside its source, revision, process
and object. Existing links to the original Summit Pumps revision 1 without
a digest still resolve to that exact model. History and West Advisory
use separate study identifiers and have no downloadable company package.

An unknown revision, missing object, conflicting digest or duplicate
parameter leaves the link intact and hides the model and download.
**Explore Summit Pumps from the beginning** opens the bundled example
as a separate choice. A working study link does not establish that a
public article route points to the same revision.

## Compare the same task across surfaces

Start with the [published sample](https://github.com/seangalliher/process-blueprints/blob/main/company-models/summit-pumps.blueprint.json).
Record the source digest, company revision and case date before comparing
results. Run the task again from the public article once it links to the
same source. A preview hosted on a test origin cannot establish that the
public link works.

| Reader task | Explorer | Composer |
| --- | --- | --- |
| Find the investigation | Search AG-104 in the hierarchy | Search the library and explore Summit Pumps |
| Check context | Read the selected object's path and connections | Verify Finance, Accounts payable and the invoice process |
| Check authority | Follow the recommendation to AP review | Find the AP owner and explain who can retain the note |
| Trace the reversal | Compare moments 6 and 7 and locate the earlier step | Keep the draft, reverse the receipt and compare snapshots |
| Return to the model | Use Back to model on small displays or switch views | Back out of collection review to the selected object |
| Decide what to adopt | Download for review with the object selected | Check the revision and review before adding a local copy |

Only Composer can save a local design. The selected company model, process
and object identify where to resume. A simulation, camera position or
comparison is never evidence that the company is operating.

Run **node explorer-layout.mjs** after building. It checks 44 CSS pixel
controls, label bounds after zoom and orbit, actual system theme colors,
touch input and keyboard return paths. It includes a 320 × 568 case with
all seven moments. Also test on physical phones and with a screen reader.
Record wrong turns, time, help and whether the person understood the
simulation using the [comparison plan](../../docs/implementation/spatial-company.md).
Keep 3D optional and outside Setup pending that review.

## Review a selection in Composer

Open **dist/Explorer.html** and choose **Review in Composer** on Summit Pumps.
**Download original** saves the published file byte for byte. Find **AG-104**
and choose **Download with selection** to open directly on the discrepancy
analyst. This copy gets a new file digest and retains the source revision.
In Composer, open the file in the Blueprint Library and check the selection
before deciding whether to customize anything. The file carries no workspace
or connection settings. West Advisory has no downloadable package.

At the last moment, open **Compare snapshots**. The draft relied on ten
recorded pumps. After a receipt reversal only eight count. Compare the
original hold with the reversal to see why identical gaps can require
different follow-up. **Locate earlier step** keeps both moments in view.
The URL preserves the pair and selection. Downloads carry the selected
object and source revision only.

Under **Simulate capacity**, increase volume by 50%. Compare today's process
with earlier checks, then turn off agent availability. The monthly queue
estimates are hypothetical and do not alter the saved blueprint.

## Trace one object in three views

Open **dist/Explorer.html** locally. The web build uses **Explorer.web.html**
and **Explorer.js** together. Both are read-only studies. No company data
is loaded from your workspace. The source is the validated
[Summit Pumps example](../../samples/company-models/README.md) plus the
existing West Advisory synthetic equipment process. The diagrams show
responsibility and shared dependencies. They do not represent physical
buildings or actual staffing.

1. Choose Summit Pumps. Play the case or move the slider forward one moment.
   At Receiving, follow the link to Finance. Find the AP decision and its owner.
2. Search AG-104. Use the evidence link to inspect the recommendation.
   Switch between **2D plan** and **3D model**. Orbit by dragging or choose a
   level by name. In 2D, numbers identify steps and arrows list their successors.
   The hierarchy and the connections panel work with the keyboard in both views.
3. Replay the reversal. Notice the receipt count changes and the original
   suggestion no longer holds. No event authorizes payment.
4. Try West Advisory. Which team independently reviews an equipment request?
   The same inspector works without WebGL. The fragment in the address stores
   company, revision, process, selected object, moment and view.

The projection accepts display fields only. Areas determine levels, rooms
group objects, shared services sit at the company level and relationships
supply edges. Props and positions are illustrative. The renderer receives
no app services or credentials. The offline study does not add Three.js to
the installer. Run `node explorer-smoke.mjs` after building to compare both
tasks in both renderers. Human comparison remains under #25 and #155.

## Explore the rendered site

Open `dist/Tour.html` on desktop after building. Choose **North Manufacturing**,
select **Close-up** and move between Receiving and Accounts payable. Use
**Fit model** to see the handoffs again. The cutaway, people and equipment
illustrate the case. They do not represent surveyed facilities or staffing.
The study uses local WebGL geometry with contact shading on devices supporting
four samples. The 2D view retains the same selection.

## Explore the enterprise

Choose **Enterprise** to see the three baseline designs. The line joins
North Manufacturing and West Advisory because they use a shared review
team. Choose **Visit shared review** to compare the two approval steps.
Peak Supply has no guided stops. **Trace all steps** opens its quality
process. Expand **Steps outside the tour** for either guided company or
**Find a step** for Peak Supply. Pick a step to jump straight to its place
in the full process. **Open blueprint** highlights the selected step in
the baseline revision. The same controls work without the 3D illustration.

The sample assigns one capability to each company process by company,
process and blueprint revision. These are fictional assignments. The
enterprise view always opens baseline designs, even from Design history.
Close it without choosing a process to keep the active design and step.

## Follow an operating case

In North Manufacturing choose **Follow a case**. Read the evidence at each
stop or select **Narrate from here**. Speech requires a local English browser
voice. Changing the date, moving to another step or leaving the page stops
speech. No voice or audio is bundled.

The six records and repeated receipt check come from Composer's synthetic
invoice trace and its reconciliation code. The connection states, company
and sandbox are illustrative. The example marks the January 2 case stale
after seven days. **Access revoked** simulates hiding evidence, with no
real permission check or service access. Never put real records into this
standalone HTML. It includes all of its sample data.

Select **Inspect case history** to see the seven entries in recorded order.
The two receipt entries share a timestamp. They might reflect duplicate logging.
The route matches after grouping consecutive repeats, yet the record is
marked incorrect. Route conformance alone cannot establish quality or ROI.
The timestamps indicate event order and cannot establish labor savings.

The process owner sees an incomplete sample and a missing reporting link.
Use **Trace to receipt checks** to inspect the repeated step. The second visit could be a necessary control. Test the idea before adopting it.

## Try a design change

1. In **Follow a case**, choose January 7 and Receiving. Expand **Try a design change** and download the proposed blueprint. The stale and revoked views hide this action.
2. In Composer choose **Blueprint library → Import JSON**. The modified draft correctly shows **Source unverified**. Review the changes and attribution. The underlying sample is the [invoice collection](../../samples/collections/vendor-invoice-exceptions.blueprint.json).
3. Enter the local owner role, acknowledge the preview and add the copy. Choose **Edit diagram** and select **Review prior lookup and refresh receipts**. Edit the description to match your review procedure. Save the revision and reopen it.
4. Compare review minutes and missed shortages with the original before considering a rollout. The proposal retains fresh reads and human approval. Its wording is design guidance. It does not implement a lookup cache, publish a workflow or claim a measured saving.

The transfer is manual. The download includes a modified synthetic collection with its source reference and change note. It excludes operating observations and workspace data. Previously downloaded copies remain on disk when you switch views.

After building the app and running `npm test` here, run `node proposal-smoke.mjs` to import both designs, edit the proposal and check both after a local server restart. On Windows, add `--installed` to use the installed runtime with a disposable workspace.

The same test takes a process from the AG-104 story selection without
WebGL or the referenced recording. It cancels once, then confirms the
process copy for a disposable company, excludes the optional Finance
connector and verifies the original selection and mappings after restart.

For an explicit public download check, add `--public-library`. This makes
anonymous HTTPS reads from companycomposer.com and raw.githubusercontent.com.
It compares the process and collection with the GitHub revision named in the
public catalog, checks the GitHub company sample against the bundled file,
and opens all twelve website selections through the local picker without
saving. The file for each code must reproduce the public sample with only
the selected ID and digest changed. Verify the AG-104 review and return
before testing the process and collection separately. Add --local-preview
to check the site build at http://127.0.0.1:49182/ against GitHub before
deployment. This checks the download targets. The website's browser test
exercises the buttons. Standard CI stays independent of these sites.

## Inspect a design over time

Choose **Design history** in North Manufacturing. Move the slider with the
arrow keys. The three dated drafts in revisions.json use the supplier invoice
sample as their common base. February adds a second receipt check. March
replaces it with a reversal check at a different point in the process. Select
a changed step to see its old and new dependencies. The signs + and Δ mark
new steps and changed links. The corresponding 2D buttons spell out the
changes. Open the blueprint to inspect that exact version.

Company scope lists edits to the selected process. Enterprise scope also
shows which sample companies existed at that date. The graph remains scoped
to North Manufacturing. Dates represent saved design examples only. This
offline study cannot access workspaces, environments or deployment history.

## Rehearse a decision

In North Manufacturing, choose **What if…**. Use the same invoice for Current
and Proposed. Change the receipt history to see the two extra cartons appear
or disappear. Compare who prepares the brief and try to skip straight to
Leadership. The rehearsal waits for an independent human choice even when
the quantity now matches. Retain the draft or send the brief back. Changing
the approach preserves your place and clears the decision. Changing the
receipt history resets the rehearsal to the warehouse.

Select **Roles + cost** to edit the January 2026 synthetic assumptions.
At 500 reviews, 12 manual minutes versus 7 assisted minutes at $48 per hour,
$500 monthly additional software and $0.50 usage per assisted review, the
example costs $9.60 versus $7.10 per review. At 100 reviews, the latter
becomes $11.10. All amounts are USD. These model first review only, without
rework, implementation, production telemetry or claims of realized savings.
Choose **Return to baseline** to resume exploring the actual sample blueprint.

The alternatives are in-memory illustrations for #145. They do not execute
a Studio workflow, rewrite the blueprint or represent saved company revisions.

## Run

Use Node 24 with the development dependencies installed in app. From
studies/company-tour run `npm ci --ignore-scripts`, then `npm run build`.
Open dist/Tour.html in Edge. This single file works offline.

The Company tour study workflow checks changes to this study and its invoice
sample independently of the Windows installer. It runs offline browser checks
after installing the pinned dependencies. Hosted tests use the pinned Playwright
Chromium headless shell with SwiftShader. Locally Edge is the default.

Run `npm test` for the headless Edge walkthrough. Set PBC_A11Y and
PBC_A11Y_MATRIX to 1 for accessibility checks across five layouts.

## Try both guided companies

Choose **Close-up** in North Manufacturing for a perspective camera at each
stop. Use Next or Play tour to move through the site. Fit model restores the
overhead view with its route and station labels. The rooms are illustrative.
The model does not capture a real facility or measure its performance.

1. In North Manufacturing, choose Matching. Compare eight received with
   ten billed. Open the blueprint and follow the rule to its decision.
   Escape returns to the tour. Approval retains a draft only.
2. Choose West Advisory. A remote employee requests a laptop. Follow the
   agent's clarification to the policy check and independent manager.
   What happens after rejection? Inspect the branches in the blueprint.
3. Select Shared review team in each company. The team has one identity.
   The process, role and decision stay specific to each company.
4. Switch views or play the tour. Reduced motion and small screens start
   in 2D. Tab and Enter reach each stop. Missing graphics support or
   context loss preserves the selected step in 2D.

## Trace every step

Choose **Trace all steps** from either guided company, or switch to Peak
Supply to open a generated map of the quality hold recovery process.
Select step 11, Quality and finance approval. Follow the rejection branch
to step 14. Go back and follow approval to a proposed transfer at step 12.
The number on each path identifies its destination. These links navigate
a blueprint. They cannot record a real approval or run an action.

The generated map visits each node once in a stable order, placing alternate
outcomes and unmapped steps on the same grid. Arrows follow actual edges.
The active step shows labeled paths. Back follows your navigation history.
Reordering input arrays preserves station identity and position. A topology
change can move steps or change their displayed numbers.

## Limits

The app's company assessment builds three synthetic adoptions from the
invoice collection, equipment seed and quality recovery seed. The projection keys each step by
company, process, blueprint and revision. Steps outside a guided tour remain
visible in the blueprint. The two guided layouts, shared team and story are authored
examples. Guided lines show tour order. Trace mode uses the full graph.
No case is executed and no operating metrics are asserted.

The experiment does not infer a physical floor plan or read a workspace.
Follow the [comparison plan](../../docs/implementation/spatial-company.md)
before making a shipping decision.
