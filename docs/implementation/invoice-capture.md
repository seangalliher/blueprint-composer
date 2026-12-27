# Rehearse the invoice cost story

This is a local, silent editing study for [#130](https://github.com/seangalliher/blueprint-composer/issues/130).
Use the Windows Alpha 34 build, Node 24, Edge, app dependencies and FFmpeg with libx264.
From `app`, set `PBC_CATALOG_WORKBOOK` to the unmodified public November 2026
catalog workbook. Never substitute a customer workbook. Run these commands in order.

```powershell
node windows/invoice-capture.mjs --installed
node windows/invoice-cut.mjs
```

The first command launches the installed server in a disposable workspace, uses
an isolated Edge context and captures the local interface. The second makes a
40-second 1080 × 1350 review video and transcript under `build/cut130`.
Keep the build metadata in `capture.json` with the review copy. The visible
captions are already in the video. Check every crop after layout changes.

At 1,000 cases each month, compare today's 200 staff hours with 148 for AI
briefs. With no reduction in spending, the briefs cost an extra $5,064 in
the first year compared with today. At 25% conversion to savings, the best
non-AI option has changed to earlier checks. AI briefs lead that option by
$264. These numbers use different comparisons. Neither is a measured return.

On a phone, show only the muted opening for four seconds. Ask what the
52 hours represent. After the full clip, ask which assumption changed, who
approves the invoice and what a viewer can try. Record misunderstandings
before revising the cut. This exercise stops at workflow preview. The linked
collection is a separate starting point. Keep promotion on hold for the
reviewed sandbox demonstration, participant feedback and release decision.
