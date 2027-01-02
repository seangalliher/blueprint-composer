# First-use check for the Windows Alpha

Use this guide with three people who know the work, ideally an AP clerk,
an operations manager and a process designer. Test each person separately.
Record only anonymous observations with their consent. Use the same installer
and invented cases throughout. Leave the walkthrough closed until the end.

## Prepare the facilitator's copy

After the Windows rehearsal, use the same verified installer for all three
sessions. With PowerShell 7.4 or later, GitHub CLI, Git and npm, run the
following from the repo root. Supply the extracted artifact's build folder, original CI run number,
independently recorded installer SHA-256 and a new output folder when prompted.

```powershell
./app/windows/first-use.ps1
```

The script checks the installer against the successful CI build and audits
the production npm dependencies of that exact source commit, including the
Studio bridge. On Windows x64 the check also downloads a digest-pinned
OSV-Scanner and checks the same commit's Cargo.lock. Package names and
versions go to the advisory services. These checks need network access.
The check reads Setup without executing it and compares every bundled
Node file with the reviewed Windows x64 distribution, including npm. This
verifies the packaged bytes. It does not check Node advisories, WebView2
or the origin of an unsigned installer.

Before each session, repeat the check online with the same three inputs.
This command leaves the previously generated materials and records intact.

```powershell
./app/windows/first-use.ps1 -CheckOnly
```

If the check fails, stop before running Setup. Resolve access problems or
select a patched build and repeat the release rehearsal. When changing builds,
start a new study and keep earlier results separate. A matching file hash
cannot reveal advisories published after the original rehearsal.

Keep the original verified installer and generated study folder together
outside the participant workspace. After the online check, the recorder
can run offline. The check still needs the CI run metadata, the source
commit and access to the npm registry, even if you kept a local copy of
the installer. A new release rehearsal requires an unexpired artifact.

Open **Session.html** in Edge on the facilitator's machine. Under **Confirm
the installer**, expand **Expected SHA-256**. Match the run, attempt and
checksum to both the latest `-CheckOnly` output and the independent study
record. Stop if any differ. Select the exact Setup file you will use. The timer stays disabled
until the local bytes match. The tool does not copy, upload or run Setup.
This checks the selected file only. After timing, open **Settings** in
the same running copy, expand **Version** and use **Copy build details**.
Paste those details into **Check the running copy** in the recorder and
select **Check running build**. A different Start menu installation can
have the same version. The check compares the full commit, run and attempt
and clears the pasted text. It cannot authenticate a modified installation.
If the copy cannot be checked, select **Unable to confirm**. Preserve the
attempt for diagnosis and repeat with a verified copy and a fresh participant. Use the release review
only for preparation. Keep the guide, answers and timer off the participant's
screen. Give them Returns.txt only during the follow-up.

Download each anonymous record before reloading. Review A, B and C together
on the same page to save the report. It rejects mixed installers and duplicate
participants. Only sessions with matching build details count toward totals.
Older forms, unavailable details and mismatches remain visible for diagnosis. Missing participants stay outside the totals. An unrecorded
observation means the facilitator still needs evidence. An incomplete task
means the participant tried it and could not finish. Use the first obstacle
counts to prioritize fixes, then inspect individual records for context.
Record installation and display details separately. The tool
cannot verify participant identity or replace observation.

To check the recorder with synthetic cases, run
`node app/windows/first-use-smoke.mjs <path-to-Session.html> <path-to-installer>` after installing
the app's test dependencies. Keep composer.build.json beside the installer. This contributes zero participant sessions.

## Starting conditions

Use a disposable Windows profile with no Composer data. Note the version,
installer checksum, Windows build, screen size and assistive technology.
Time installation separately. Start the ten-minute timer when the first
Composer window appears. No sign-in, connected services or live data are needed.

## Read this to the participant

> Your company received eight units and was billed for ten. Find an example
> that would help your team review this invoice. Make a copy your team can use.
> The regional controller should review exceptions. Decide what the agent
> should do and what you want a person to decide. Show me where you would
> check whether this change helped. Close the app and show me your work again.

Wait for the participant to ask for help. Note the exact point of confusion
before offering a hint. Stop the independent clock at the first hint or at
ten minutes. Finish the remaining tasks with assistance and label them separately.

## Record one row per person

| Participant | Version | First useful design (min) | Independent or assisted | Reopened | First blocker | Changes to test |
| --- | --- | --- | --- | --- | --- | --- |
| A | | | | | | |
| B | | | | | | |
| C | | | | | | |

A useful design is a saved local copy with the named reviewer, a correct
explanation of the two-unit discrepancy and a human decision point.
Record whether the participant identified the process measure. A demo-only
edit that vanishes on exit does not count as a saved copy. Count and report
individual completions, including incomplete attempts. Avoid averaging away a
failed session.

## Follow-up checks

After timing, ask the participant to compare their copy with the original,
show what a download would include and explain whether anything has gone live.
Ask where they would go to change a company goal. Record expectations before
showing the intended route. Check whether they mistake a preview for a live app.

The automated Windows screen reader check exercises the bundled invoice
collection, including **Make it yours**, the reviewer field, the local owner
and returning to the same design. Treat the announcements as a regression
check. Only the participant can explain what the labels meant to them.

For the accessibility review, repeat the guided sample, catalog, Decision Lab
and scorecard with keyboard only, Narrator or NVDA, 200% zoom and Windows
high contrast. Record the screen reader version, focus order, announced names,
any clipping and lost focus. Report reproducible findings under #3. Keep the
[optional impact comparison](impact-study.md) separate from first-use timing.

## From a new company to its first workflow

Use **New company and first workflow · offline** after the timed exercise. Start in
a fresh workspace. Read only the two scenario paragraphs from the recorder.
Keep this guide off the participant's screen. If the installed version lacks
Core Finance, skip the exercise. Do not connect a sandbox, sign in or deploy.

Observe whether the participant can do the following without hints.

1. Choose the Core Finance blueprint, use the proposed SC01 company code and
   save a US model with the controller as owner.
2. Include Record to report and Source to pay. Leave Order to cash out.
3. Find the Group chart in the saved model and confirm USD and Fiscal.
4. Explain that a planned floor does not configure purchasing, invoice matching
   or a workflow. Ask what still needs setup before showing the scope review.
5. Add the supplier invoice exception blueprint under Source to pay for SC01.
6. Close and reopen Composer, return to SC01 and find the workflow diagram.
7. Explain that the design is local, which Finance settings need verification
   and why a separate Studio review and deployment are required.

Record each observation independently. Mark the first wrong company or
deployment assumption even if the participant corrects it. Neither an
assisted step nor an unknown answer counts toward an independent walkthrough.
The report separates this exercise from the ten-minute result and from the
[connected release test](core-finance-alpha.md). It records no company names,
record IDs, accounts or customer data. Retest observed blockers with fresh
participants after correcting the relevant screen.

## Company context across two copies

After timing, expand **Two companies** in the recorder. Keep this exercise
independent of the procedure, catalog and sandbox tasks. Use a fresh local
workspace with no ERP or Studio connection. Read the two prompts without
suggesting controls. Repeat in another fresh workspace with keyboard alone
at 200% zoom. Keep the two attempts separate. The second is a repeat,
so do not count it as another first-time participant.

1. Ask the participant to create North Manufacturing and give it a local
   version of the invoice review. Ask who owns it, how they would measure
   success and where an agent helps.
2. Starting from the library, ask them to consider West Advisory. Have them
   cancel once and verify that no copy was added. Then have them use a
   different reviewer at West and check that North kept its own reviewer.
3. Ask them to open the diagram, return to the same process and explain the
   current company, deployment status and next step.

Record the first action, first detour and hints. Rate each task independently.
For **Wrong company**, record Yes if they choose or change the wrong
destination. For **Thought the draft was live**, record Yes if they mistake
a local copy for a deployment. Keep Yes even after recovery. Either error
blocks promotion pending a fix and retest. Use Unclear for ambiguous answers
and Untested for skipped checks. A fully recorded attempt can still fail.
Older exports without these observations provide no company evidence.
The report separates coverage from independent completion. An independent
attempt requires every company task completed independently, no hints,
both risks answered No and all observations recorded. Review **Company
tasks to revisit** in the saved Markdown for incomplete or assisted steps,
hints and missing evidence, grouped by control mode. If an excluded session
reports a company or deployment mistake, investigate it separately before
repeating the exercise on the correct build. A fully skipped mode remains
untested. Never infer that the person failed a task they did not try.

After each fix, repeat the task with a fresh participant in the affected
mode. Keep the original report and compare against a separate report after
fixes. Do not combine records from different builds or count follow-up
tasks toward the timed invoice score.

## Separate sandbox readiness exercise

Keep this exercise outside the local ten-minute task. Only use an explicitly
authorized test account and sandbox with permission for read-only checks.
Skip it otherwise. With the Studio connector installed, give a first-time
participant the sandbox name and this task. Keep the setup guide closed.

> Find out whether you can connect to this sandbox. Show how you know which
> account and environment you are using. Explain what you can verify about
> capacity and access. Stop before creating or running anything.

Record the first place the participant needs help. Check the **Readiness**
summary and each line against what the participant says. Record the outcome
as ready without help, ready with help, blocked or untested. A missing
permission or unavailable service is a separate finding from a confusing
control. A workflow list read alone cannot prove authoring rights.

In the recorder, complete the sandbox observations only for an authorized
attempt. Mark whether the setup guide stayed closed, whether the participant
confirmed the work account and sandbox, and whether they explained capacity
and access limits. Record the first unresolved check separately from the
first obstacle. Use **None** only when explicitly observed. A participant
who needed a hint is assisted even if the check later succeeded.

The report separates the local task, sandbox attempt and profile recovery.
Independent readiness requires the unaided result, both explanations without
help, a closed guide and no obstacle or unresolved check. An earlier form
from the same build and installer remains readable. Missing details cannot
establish independent readiness. Review each finding before deciding whether
it reflects the interface, missing permissions or a service problem.

After the independent attempt, test profile recovery with the same authorized
work account. Start with a different Edge profile in front. If the browser
opens the wrong profile, move the sign-in tab before authenticating or cancel
and retry from the correct profile. Never authenticate the personal account.
Verify the installed Tauri window returns to the intended work identity and
sandbox. Recheck readiness after reconnecting. Do not retain account names,
tenant identifiers, sign-in URLs, inventory or screenshots of tenant data.

Record the anonymous first-attempt outcome, any hint, the failed or unknown
check and profile recovery result under #5. Record the tested build and
release decision under #21. These checks grant no tenant access or permission
to create, publish, activate or run anything.

## Check whether people can find both starting points

After the timed study, offer these optional tasks in separate disposable
workspaces. Alternate the order across participants. Keep the first-use
result separate. Supply the November 2026 catalog workbook locally and a
plain text file named Returns.txt containing the following two sentences.

> The clerk checks evidence. A manager must approve the return.

Ask the participant to turn that file into a design. Have them identify
the source for the manager decision, add an advisory agent before the
decision, and explain what would happen if the manager said no. Ask them
to reopen the design and show the approval is still there.

For the other task, ask them to find the Finance scenario for recording
supplier invoices in the Microsoft catalog, set the regional controller
as owner and add a check of the regional invoice reference. Have them
show which part came from Microsoft and which part they added.

For each task record whether the participant found the right starting
point without a hint, reopened the expected design and could explain one
manual step. Stop before signing in or deploying. Record which labels
caused confusion and whether the participant thought saving a design had
already changed a business system. These are observations about usability.
At Confirm responsibilities, ask who must approve the return and where a
rejection goes. Can the participant find both paths and explain whether the
standard draft waits for the manager before they connect?

In **Procedure and catalog follow-up**, count each route separately. A route
is independent only when every check for that route was independent. If any
step was incomplete, the route is incomplete. If no step was attempted, it
is untested. Other gaps, including missing checks in earlier forms, appear
under **Missing observations**. A completed route with a hint is assisted.
Record whether saving stays local separately. These results do not change
the ten-minute invoice score or the sandbox readiness assessment.

Only a verified service run can establish what a workflow executed.

## Optional process redesign study

Run this after the timed tasks and source exercises. Keep these observations
separate from the first-use score. Use the synthetic Returns design with
a manager approval. Give everyone the same starting revision and ask them
to think aloud.

> The manager spends 30 minutes reviewing a return. A case waits eight
> hours for that review. The other two tasks take 30 minutes each with no
> waiting. Your team wants to finish cases sooner without losing approval.
> Compare two ideas. Route the case to the manager in half the time or
> have AI prepare one of the other tasks. Every brief takes four minutes
> to check and 85% are usable. Which idea would you try first and why?
> What evidence would you want before paying for it?

Record whether they find the route, distinguish elapsed time from work,
keep approval and identify a way to check their prediction in practice.
Do not read the answer key aloud. With those assumptions, routing saves
240 minutes and the brief saves 21.5 minutes on average. Neither number
establishes cash savings. Ask what would happen if no brief were usable.

> Now save a monthly estimate for the finance team. Close Composer and
> show me what you can recover. Where would you look to tell whether
> these results actually happened?

Note if they expected case timings to persist with the monthly estimate,
mistook assumptions for operational evidence or believed the simulation
changed the deployed process. Record the first confusing label, propose a
specific change and repeat that task with a fresh participant after the fix.

## Automated Returns check

Run the Windows screen reader workflow for NVDA, or build the app and the
[Company Explorer study](../../studies/company-tour/README.md) and run
`node tools/screen-reader/check.mjs --rehearse` from the repository root
with Edge and the dependencies in tools/screen-reader installed. The Returns
exercise uses the same two sentences as the independent task. It follows the
actual Tab order through source review, manager approval and advisory agent
selection, then reloads the portfolio and checks that both branches survived.
The harness supplies the file and reopens the page directly. The keyboard
rehearsal repeats the final navigation in forced colors at 640 × 425.
On each reload the keyboard check tabs from **Skip to processes** to the
navigation toggle (Home on narrow screens) and back. NVDA can start on
the link itself, so the speech check allows one reverse Tab from that
same control and verifies the announcement.
The speech run repeats individual Tab events to capture announcements.
Counts cover forward navigation only and exclude speech capture repeats.
Keep the automated result separate from participant observations.

The same job opens the offline Explorer with reduced motion. Check the
timeline for the AP owner decision, the continuing payment hold and the
reversed receipt. The quantity alone cannot identify the decision. At the
last moment the disabled forward arrow must return focus to the slider.
This verifies the sample in Edge. Independent users still need to compare
the published article link, library preview and installed app.
