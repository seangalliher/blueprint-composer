# Your first blueprint

The warehouse received eight units. A supplier billed for ten. You want
an agent to explain the two-unit difference and a regional controller to
decide what happens next. How would you know if the new process helped?

Use this offline example to design the handoff and choose a measure.
[Set up Composer](alpha-preview.md#local-setup) first. The screenshots
show the Windows Alpha running in an isolated workspace with synthetic data.

## 1. Find a starting point

On the welcome screen, choose **Try the invoice example**. It opens all
seven designs together. You can explore the case without saving anything.

To find it again, open **Blueprint library → Community** and choose
**Vendor invoice exceptions**. Look for **Complete collection** to get
the workflow, app and supporting designs.

![Community library showing the vendor invoice collection and industry templates](images/community-starter.png)

Prefer to start on the [Blueprint Explorer website](https://composerblueprints.com/#explorer)?
Choose **Clear selection**, then **Invoice Exception Workbench**. The company
design comes along because the app needs a team to review the invoice.
Choose **Download for review in Composer**. In **Blueprint library → Import JSON**,
open `invoice-review.json`. Expand **App · Invoice Exception Workbench** under
**Selected in Blueprint Explorer**. Your choice sets the starting point for
review. Saving keeps all seven designs together.

If you chose **Download complete collection**, open `collection.json` instead.
Check the source and [review the file](alpha-preview.md#bringing-a-download-into-my-library).
If you see **Source unverified**, use the included starter for this exercise.

## 2. Tailor the review

Expand **Make it yours**. Enter these values and choose **Update preview**.

| Field | Example |
| --- | --- |
| Process name | Regional supplier review |
| Reviewer role | Regional controller |
| Measure to reduce | Minutes to decision |

The process owner will look after the design. The reviewer makes the
decision on a particular case. They can be different people.

## 3. Follow the two missing units

Select **Try a sample case** and **Short delivery**, then **Walk through
this case**. Advance through the checkpoints.

1. **Gather evidence.** Compare the purchase order, receipt and invoice.
2. **Compare quantities.** Ten billed minus eight received leaves two
   units to investigate. The arithmetic alone cannot tell you why.
3. **Agent advice.** Read the proposed explanation. Which facts would
   you want the agent to cite before you trusted it?
4. **Human review.** Check that the regional controller sees the proposal.
   Follow the path for rejection or timeout.

The walkthrough previews the design. It sends no approval request, runs
no workflow and cannot post or pay an invoice.

## 4. Save your version

Choose **Return to case → Go to save options**. Enter **Finance** as the
local owner role. Review the design, confirm it is safe to import and select
**Add to my library**. Reopen **Regional supplier review** from **Portfolio**
and choose **Open blueprint**. Look for the regional controller in the
human approval lane.

![Saved Regional supplier review with evidence checks, agent explanation and the controller’s decision paths](images/regional-review.png)

## 5. Decide what success would look like

Define **Minutes to decision** from the time an exception arrives to the
time the reviewer makes a decision. Compare similar cases before and after
the change. Check how often decisions need to be corrected, too. Saving a
target gives you a question to test. It cannot establish savings.

Next, [compare a proposed change](alpha-preview.md#find-out-where-a-change-could-help),
[try your own procedure](alpha-preview.md#from-a-procedure) or
[contribute a reusable improvement](https://github.com/seangalliher/process-blueprints#contribute).
Keep private process details and environment references out of shared files.

## Follow a late approval in the sample company

On Home, choose **Explore Summit Pumps**. In **Operate**, select **Dec 7**,
then **Follow a case**. The invoice is waiting for the AP manager. Choose
**Improve this step** to draft a backup rule for the Controller.

Compare four, eight and twelve hours. The replay uses 228 closed sample
cases. It assumes a four-hour response and three minutes of Controller
work per review. The seven open holds are separate. **Review proposal**
shows the tradeoff before **Try sample rollout** opens a different,
fictional four-week period on the same building.

Choose **Return to original case** and **Back to building** to revisit the
original week. The example stays in memory. It sends no messages and makes
no changes to saved designs, Finance or Copilot Studio.
