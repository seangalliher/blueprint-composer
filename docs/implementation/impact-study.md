# Does a layered view improve change reviews?

This is a local experiment for #25. It is excluded from the installer and
uses invented case volumes and costs. No company records are read. Results
live in the current tab until reset or reload. After both rounds you can
download a local CSV. Each row records sequence, round, task, assigned
and final views, fallback, seconds and four correctness flags (1 correct,
0 missed). It contains no names, timestamps or raw answers. Clearing
the tab leaves downloaded files intact.

1. From app, run `npm run dev:web` and open /study.html on that local server.
2. Use a desktop width of at least 960 CSS pixels for the comparison.
   Rotate participants through A, B, C and D. These balance task and view order.
3. Ask the participant to trace the proposed agent or app change through
   affected companies, goal, control and combined monthly cost. Let them work
   without coaching. Repeat for the second change.
4. Record the anonymous sequence, view, score out of four, seconds, support
   requested and any barriers. Check keyboard operation, reduced motion,
   narrow screens and use with a screen reader. Record a switch to flat
   separately. Never count that round as a completed layered trial.
5. Compare accuracy by task first and median completion time for correct
   answers second. Review control mistakes separately. Keep the default
   flat unless participants demonstrate better understanding with layers
   without added control errors or access barriers. Review inconclusive
   results with further participants.

The spatial condition uses CSS perspective and elevation on selection, with
no animation or graphics hardware requirement. Both views share the same
reading order and controls. The narrow layout automatically goes flat.
The switch remains available at desktop width.

For the separate 2D and 3D invoice tour, use the [tour trial](../../studies/company-tour/TRIAL.md). Keep its results separate from this study.

## Review a session locally

Keep the original CSVs outside the checkout. Use a single study version,
one file per participant and anonymous file names. From the repository root,
list each file explicitly. No result file is written.

```sh
node studies/impact-review.mjs /private/impact-A.csv /private/impact-B.csv /private/impact-C.csv /private/impact-D.csv
```

- Check `counts` and `balanced`. A through D must all have equal nonzero
  completed counts for a balanced comparison. Identical records stop the
  report for review. These anonymous files cannot establish unique people,
  a study version or whether someone received help.
- Read `completedByTask` by comparing the two assigned views for the same
  task. One switch excludes both rows from this paired group. Inspect
  `missed.control` and the other per-question misses before looking at
  median seconds. Only four-correct rounds contribute to the median.
  A null median means no fully correct rounds.
- Check `allByAssignment` alongside `switchedToFlat` to catch access problems
  that a completed-only comparison could hide. The former includes both
  rounds of every submitted pair, even when a participant switched.
  Review barriers, support and abandoned sessions separately. A balanced
  sample alone cannot demonstrate a benefit or establish accessibility.

Run `node --test studies/impact-review.test.mjs` for synthetic comparisons.
Use the separate [company tour trial](spatial-company.md) for 3D.

## Facilitator checks

The answer key is for the facilitator only. An agent change affects
Northwind and Lakeside, shorter reviews and AP owner sign-off, at $100
more per month. The app change affects Northwind and Summit, fewer
reopened cases and the hold on incomplete cases, at $120 more per month.

Run `node windows/study-smoke.mjs` from app with PBC_A11Y=1 for the
synthetic scoring, activation, reset, fallback and axe checks. Automated
times cannot measure how long people need to understand the design.
No participant results have been collected.
