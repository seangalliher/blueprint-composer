# Company Composer Windows Alpha

**Release requirement still in progress.** [The Alpha launch test](https://github.com/seangalliher/blueprint-composer/issues/168) starts with a Core Finance company blueprint and ends with a working Copilot Studio workflow in that newly configured company. The local design and independent workflow examples below do not demonstrate that complete deployment.

### Review a Finance foundation locally

For initial ledger setup, Composer verifies the company on Finance form responses, checks that the four lookups are editable and uses only rows in the requested lookup grid. If Finance returns a locked form or a different session, stop and inspect the attempt before taking any further action.

On desktop, use **Collapse navigation** beside the Company Composer name to make room for your model. **Expand navigation** restores the labels. This preference lasts until you reload the app.

With no saved company, Home opens the blueprint picker directly. Expand the navigation rail for full labels. After your first save, Home shows your companies and recent work. Choose **Explore blueprints** and **Company blueprints and shared processes** there to reopen the picker. Optionally describe your activities to get a local keyword suggestion. For example, assembling parts suggests discrete manufacturing, while reselling finished products suggests wholesale distribution. Pick a card to override the suggestion. **Reset selection** follows the description again. The three industry examples preview local process templates and do not configure Finance. You can also create a company without a template.

For the company setup walkthrough, choose **Core Finance → Start with Core Finance**. Name the company, enter its proposed code and owner, then tailor the scope and ledger references.

Choose **Review saved sandbox** to inspect the local Finance mapping. Check the hostname and Power Platform environment ID. Tick **Use** to save the environment ID with the first model revision. The existing company is only a lookup context. Choose a different code for the new company. Refreshing the mapping clears the selection. If you have no mapping yet, you can still save the model and choose a target later in Core setup. This step does not sign in, verify access or apply settings.

Before offering legal entity creation, Composer checks the Finance key, field types, length limits and permission to set each field on creation. It checks them again before submitting. A link to a Finance record cannot confirm creation. Composer requires a single acknowledged creation and an independent matching read.

Each floor previews a planned business area. Select the floor, its label or the corresponding catalog checkbox to change the draft. Wireframe areas are available and solid areas are included. Use **Show list** for a keyboard-friendly alternative. The furniture and people are illustrative. Only the selected paths and form values go into the design. **Save company model** saves both the profile and a first design revision locally. The saved building opens with your chosen areas. Select Record to report to inspect the chart of accounts or Source to pay for payables controls. Order to cash opens the configuration review because customer posting profiles still require separate setup. Use **Edit scope** to change the included areas. Choose **Finance configuration** to review the planned settings. Select a setting to inspect it, or use **Check progress** for implementation evidence. After you add a process, the 3D Explorer and Hierarchy keep the other planned areas in view. In the 3D Explorer, use **Separate floors** to inspect rooms and **Assemble floors** to bring them back together. The same process stays selected. If rooms span multiple rows the floors separate automatically to show the back row. Every included floor stays solid when you add a process. Floors without rooms say **No processes yet**. Even before adding the first process, select a business area in the tree and choose **Review planned settings** in its details. The **Business areas and processes** heading groups the floor headings for screen readers in the hierarchy and the 2D drawing. Use **Finance configuration** in the model tree for the full review.

The model tree controls the canvas. **Strategy** shows your direction and the objectives it supports. **Objectives and OKRs** shows owners, baselines, targets and periods. Choose **Set company goals** or **Edit company goals** to open the editor. **Business processes** opens the process map. Select an empty area to see its own floor. **Business capabilities** highlights areas with current process links. **Core business systems** and **Dynamics 365 Finance** highlight the areas in the saved Finance design. These links describe the model and do not verify deployment.

**Performance and outcomes** groups process rooms by business area. It compares operator-reported case reviews to linked key results for the current revisions. A higher target than the baseline means higher is better, and a lower target means lower is better. If baseline and target are equal, an unequal reading has no inferred direction. In **Operate**, a **Sample** label shows the number of simulated cases for the current company and process revision. Simulated cases are excluded from goal reviews and incomplete evidence stays unscored. **No results yet** means there is no matching review to show.

For a company you created without a blueprint, choose **Use Core Finance**. Review Record to report, Source to pay and Order to cash. Alternatively, **Choose paths** starts with no paths selected. Enter the design owner, country, currency, fiscal calendar and chart of accounts, then choose **Review** and **Save local draft**. Expand **Core business systems** and select **Dynamics 365 Finance**. Choose **GL · Chart of accounts** in the details panel to open the draft. A planned path shows scope. It does not add processes or change Finance.


**Before creating an invoice workflow**, review the [sandbox example and expected result](invoice-sandbox-example.md) and arrange an authorized test invoice and order in the new company. Company and ledger setup alone supplies neither. Enter their identifiers on the invoice process under Deploy. The optional **Check invoice and order in Finance** uses a separate sandbox sign-in. Review the company and account, then choose **Check records**. Composer checks for one draft USD invoice, pending processing error and one purchase order line. An empty response can also mean limited visibility. Changing the identifiers discards the result.

This experimental lookup has simulated coverage only. The basic check skips account fields. **Check records and identity** additionally verifies that a header reference is present and the draft and status have the same nonempty invoice account. Composer compares these fields in memory and returns only the outcome. Neither option reads notes, creates transactions or guarantees that the Studio connection sees the same records. Confirm the expected note outcome independently before running the workflow. If no qualifying test record exists, prepare one separately in that same sandbox company before proceeding.

For the [missing receipt example](invoice-sandbox-example.md), the optional **Check records and test note** adds a separate Finance metadata lookup. Verify receipt visibility separately. **Also test missing receipt routing** adds a read-only Studio branch that recommends a human review. This experimental branch has synthetic coverage only. It never sends a request, runs an agent or writes to Finance.

After a sandbox invoice check, open **Finance configuration → Refresh local history → Previous Studio checks**. The saved draft and test results appear alongside Finance build history. Check the design and target match separately from the expected outcome and shutdown confirmation. A matching design can still have an unexpected result. A draft alone proves neither test completion nor shutdown. Open Studio to check current status.

**First visit?** [Set up Composer](#local-setup), then [walk through a
short delivery](first-blueprint.md). The included example lets you change
a real decision in the design using fictional records. It needs no sign-in.

| What do you have? | Where to start |
| --- | --- |
| A procedure or SOP | [Turn the Returns example into a blueprint](#from-a-procedure) |
| A Dynamics 365 process | [Find supplier invoices in the Microsoft catalog](#from-the-catalog) |
| A blueprint file | [Review and import a collection](#bringing-a-download-into-my-library) |
| An existing Studio workflow | [Map existing work](#generate-a-blueprint-from-existing-work) |
| Several companies | [Use a shared template](#reuse-processes-across-companies) and [review ownership](#review-company-ownership-and-responsibilities) |

Ready for a sandbox? [Check the target](#before-any-connected-test) before
[rehearsing a decision in Teams](#try-one-teams-rehearsal-in-the-desktop-app).
[Finance registration](#finance-sandbox-registration) is optional and only
applies to the company lookup.

## What the Alpha can do

The Alpha goal is to turn either a standard operating procedure (SOP) document
or a Microsoft Business Process Catalog process into an editable blueprint
and deploy that blueprint as a working Copilot Studio workflow.

After saving a procedure in the portfolio, choose **Open saved blueprint**.
Even if another import has the same name, Composer opens the saved process by ID.
Review the steps, then choose **Process details → Create workflow**.
Opening the design makes no changes in Studio.

[Two installed examples passed in a live sandbox](https://github.com/seangalliher/blueprint-composer/issues/125).
Start with [Returns](#from-a-procedure) or [Supplier invoices](#from-the-catalog).
The examples show how a person can approve or reject a synthetic case through
Teams. Neither example connects to Finance or changes business records.
The general Studio compiler supports review workflows. Proposed connectors,
approvals and business actions can remain unconfigured. Check what will
actually run before deploying. A missing required action is a gap.

## Two starting points

- **Bring an SOP document.** Import a file, check the extracted steps against
  the source, correct the responsibilities and conditions, then save the blueprint.
- **Choose a catalog process.** In **Process catalog**, choose **Load Microsoft
  catalog**. Select a process and scenario, supply company-specific details
  and select **Create workflow blueprint**. Keep the catalog reference.

Review the resulting map, choose **Create workflow** and inspect the
target environment and implementation coverage. See the
[Studio guide](user-guide.md#process-catalog-and-copilot-studio-drafts).

If your SOP has no review agent, **Create workflow → Confirm responsibilities**
offers **Add a review agent**. Choose the preceding step and the agent's
task. Check the order and number of processes sharing this design. **Save
revision with agent** updates the local blueprint. Review any existing links
and assignments against the new revision before continuing.

In the Community library, search for **short receipt** or **invoice mismatch**
to find the complete example. **Process only** identifies the standalone
designs without the companion assets.

When you preview a design, Composer moves focus to its title. **Back to
library** returns to the starter, saved blueprint or file picker you used.
Open **Make it yours** to edit the process name, reviewer and measure.

For an imported invoice collection, reopen the blueprint and choose
**Process details → Create workflow → Continue**. Expand **Work outside
the draft** to see which evidence to supply and which business actions
remain separate. Check the named reviewer under the manual approval.
The standard review agent can explain the short receipt using supplied
facts. It cannot retrieve the receipt, request approval or save a note
to Finance. Continuing to **Connect and validate** does not create a workflow.

Open **Try a collection case in Studio** on the same screen to prepare
a test. Select Short delivery, Complete delivery or Overbilling. Only the
quantities and a fixed synthetic description go into **Copy case details**.
For a separately approved sandbox test of the standard manual draft, check
the version and paste that text into **Case details** in Studio. A run
can use credits. Return here and paste the agent's synthetic structured
output to check its format and advisory flags. Compare the brief with the
quantities yourself. The local check cannot confirm a run, an approval or
a correct conclusion. The answer clears when you close the section or
switch examples.

### Try either path locally

Use a test workspace. These steps save local designs. Stop at **Connect and
validate** to finish without sending a definition to Studio.

#### From a procedure

1. From the welcome screen, choose **Start with a procedure → Try a short returns procedure**.
   If you already have processes, open **Blueprint library** to find the same option.
   To practice file import instead, choose **Use my own procedure** and open
   [Returns.txt](../samples/walkthroughs/Returns.txt). Both paths start with the same text.

   > The clerk checks evidence. A manager must approve the return.

   Compare **Original procedure** with **Process steps** side by side in a
   wide window. In a narrow window, scroll below the source to find the steps.

2. Optionally open **Portfolio details**. Choose an existing business area
   or enter a new one, set the owner role, and define the intended outcome.
   For example, use **Order to cash**, **Returns lead** and a goal to
   increase the percentage of returns resolved on first review. This sets
   a goal, without recording a measured result or assigning approval rights.
   Review the two suggested steps. Assign **Clerk** to
   the first and **Manager** to the second. Classify the second as **Approval**.
   If any steps are incomplete, use the shortcut above the first step to
   reach the missing action or role. A role of **Unassigned** still needs
   an owner. Moving a step keeps keyboard focus on its action. Check the
   revised order again before saving.
   If **Check approval wording** appears, inspect passages mentioning
   approval, authorization or sign-off. Select a missing excerpt or jump to
   the linked step’s classification. Repeated phrases can remain flagged.
   This English keyword check can miss conditions or flag a prohibition.
   **Check restrictions** highlights possible prohibitions and exceptions,
   even before you add the first step. Check excluded passages and passive
   wording such as “Payment is not permitted.” Select an excerpt
   and add it, or review the linked step. Choose **Rule** if appropriate
   and assign a responsible role. This records a limit in the design.
   Enforcement requires separate implementation and testing. A passage
   may mention both a restriction and an approval. Review the entire
   source before confirming.
   Review **Human approvals**. Approval continues to process owner review.
   Every case reaching a modeled approval goes through it. The guide flags
   possible conditions in English actions and excerpts, even if the edited
   action drops a threshold. Review scope manually. These cues can miss
   conditions or flag ordinary wording. The standard Studio draft cannot
   apply those approval rules.
   Rejection or timeout ends at **Revision required**. Choose **Preview
   blueprint** to follow each route before saving. Select a step and choose
   **Edit step** to return to that action. Previewing makes no changes.
   Confirm the order,
   roles and controls, then save the process.
3. On **Process saved**, choose **Open saved blueprint**. You can also reopen
   Returns from **Portfolio**. Choose **Process details → Create workflow** and continue.
   Under **Review after**, select the clerk's check. Set **Agent task** to
   **Explain declared exception paths** and save the revision with the agent.
4. Reopen Returns. Check that the agent sits between the check and the
   manager's approval. Follow both branches on the map. The process owner
   reviews the design separately from the manager's business decision. The
   ordinary review draft leaves that approval to a person. The separate
   [Teams rehearsal](#try-one-teams-rehearsal-in-the-desktop-app) can test
   just the manager decision.

#### From the catalog

To review an update, open **Blueprint library → Compare a local workbook**
after loading the verified November 2026 catalog. Select an authorized
.xlsx extract up to 5 MiB. Use one sheet with Process Sequence ID, Title
and Catalog status columns in the first row. Include Parent ID and parent
rows to compare available group and area names. Only process IDs in the
form 75.50.020.000 are compared. The larger pinned workbook uses its own
verified loader.

The preview shows title and hierarchy differences and counts saved designs
linked to the pinned release. Missing rows may be outside the extract.
Review duplicate IDs and parent conflicts before mapping. Matching titles
do not establish that scenarios, products, steps or controls are unchanged.
The preview never replaces the pinned catalog, updates a design or
transfers deployment evidence. **Clear comparison** discards it.

1. In **Process catalog**, load the November 2026 Microsoft catalog and
   search for `75.50.020.000`. If you use another release, check its process
   ID and scenario before following the example.
2. Select **Record supplier invoices in Dynamics 365 Finance**. Set
   **Owner role** to *Regional controller*.
   Add *Check regional invoice reference* as a new line after the existing
   steps. Choose **Create workflow blueprint**.
3. Reopen the process from **Portfolio**. Check the new step on the map,
   the catalog release and ID in the source reference, and the owner in
   **Create workflow**. The added step describes a requirement. You still
   need to decide how to verify the reference.

### Find out where a change could help

On either saved blueprint, open **What if?**. Compare the cost of earlier
checks with the cost of AI assistance. All starting numbers are examples.
Open **What can we afford per AI attempt?** and move the released-time slider.
The estimates compare each design with the better of today's process and
earlier checks. The budget includes rejected attempts and the full first-year
setup cost. With no reduction in spending, extra capacity alone cannot pay
for those costs.

For Returns, choose **Trace a case** and follow the rejection route after
adding the agent. Try 30 minutes of work at each of the three steps, 480
minutes waiting for the manager and zero waiting elsewhere. Select the
investigation for an AI brief. With the example acceptance and review times,
the brief reduces expected time by 21.5 minutes. Cutting the manager's wait
in half saves 240 minutes without removing the approval.

Use **Save or compare scenarios** to keep named monthly estimates locally.
Closing discards unsaved changes and individual case times. See
[how the comparison works](implementation/process-comparison.md).

### Review the draft in Studio

After MCP validation, open **What will run in Studio**. The list describes
the generated review workflow step by step. For example, a generic decision
may test whether case details contain text or whether a reviewer reported
missing facts. Its label can still describe a price threshold. Such a check
does not enforce that threshold or direct the remaining agents. Review every
missing control before using a draft. **Approvals outside this draft** lists
the roles and decisions the review workflow skips. If the step list, agent
handoffs, branches or omitted controls disagree with the saved design,
Composer withholds confirmation. Reload the process and validate again.
Treat an incomplete process as a rehearsal.

For a reviewed SOP with a single review agent immediately before the last
human approval, try **Check Teams approval** after validating in a sandbox.
You need one connected Teams connection that you own. This checks a separate
test definition with you as the reviewer. The card uses fixed sample text.
Only an approval from your account leads to pending owner review. A rejection
leads to revision. A timeout cannot advance the process. Studio receives a
validation request only. No card is sent, and creating the ordinary review
draft still leaves the approval unconfigured.

### Try one Teams rehearsal in the desktop app

Use only synthetic source material and a sandbox where you have permission to
create and run workflows. Review the information that will be saved in Studio.
This path checks a human decision after one advisory agent. It cannot collect
the clerk's evidence, pay a refund or complete the process owner's review.

1. After the read-only check, confirm the sandbox and select **Create Teams
   draft**. Composer reads back the definition before linking the unpublished
   workflow. If the result is uncertain, inspect Studio before proceeding.
2. Reopen the process, validate the draft again and check Teams approval.
   The saved source version should precede the version that added the link.
   A changed definition or a different account blocks the test.
3. With a remembered sign-in, review the account and revision. Confirm
   activation and cleanup, then separately confirm a single card to yourself.
   Choose **Run one Teams test**. It can use Copilot credits.
4. Respond to the private test card in Teams. Approval should lead to pending
   owner review. Rejection should lead to revision. Confirm the workflow is
   off and compare the result with Studio run history.
5. If the workflow turns off while a response is pending, the existing run
   can still finish. Match the newest Teams card to the title and local
   request time in Composer. After responding, choose **Refresh existing
   test (read-only)**, then **Check history and turn off**. After a restart,
   reopen the same process, validate and check approval routes again.
   Checking history never submits another test. If deactivation is unconfirmed, check the workflow in Studio and
   disable it there. Keep the same workspace until the result is reconciled.

### Review a control before saving

In the diagram editor, change the owner of an approval or insert a task on
one of its routes. Expand **Review changes** in the inspector to compare the
saved revision with your draft. Select **Edit** beside a control to go back
to it. Undo and redo update the comparison. This review covers approvals,
rules and decisions. It does not grant access or update a running workflow.

### Supplier invoice comparison

Use the November 2026 **75.50.020.000** example above, choose **Record
supplier invoices in Dynamics 365 Finance** and keep a single review agent.
Check the manual steps and the controller's approval. A saved catalog design
with another scenario, a separate intake agent or an extra decision is
outside this rehearsal.

The rehearsal accepts only the built-in test case. Changing the invoice or
using another company requires a different workflow. The supplied case
has one unit received, a $100 order, a $101.50 invoice
and a 1% price tolerance. Studio checks the synthetic quantities, duplicate
flag, receipt and regional reference, then compares prices in cents. The
$1.50 difference exceeds $1. The controller can accept the brief or return
it for revision. Check the price branch and decision separately in the run
history. The source activities describe work a person would do in Finance.
This rehearsal has no Finance connection and cannot post or pay an invoice.

### Ordinary review drafts

When you reopen a saved draft, Composer checks the local plan for that
workflow and revision before showing the publish confirmation. Missing or
mismatched steps block that confirmation. Verify the draft again if the
revision changed in Studio. Publishing here enables only a manual advisory
workflow. The confirmation does not authorize a run or a business transaction.

## Return to company models

Home shows current ownership within the companies you can see in the selected scope and search. Groups filter companies independently of ownership. A jointly owned company appears once and lists its visible owners. Switch between **Hierarchy** and **List**, or search by name, entity code, group, process or owner. The same company opens from either view. Home remembers the search and view when you return in that session.

**Resume model** reopens the last company even before it has a process. A recent process remains available when it belongs to the selected scope. **Forget** clears both shortcuts. The workspace saves identifiers only. Search text is kept in memory. Scope filters the view and grants no permissions.

## Review related processes

Select a process with steps and choose **Workflow** to see the proposed design alongside the company tree and inspector. Switch between swimlanes and flow, or use **Expand** to inspect a larger diagram. Press Escape to return. The selected step stays with the process while you switch views. **View implementation** opens the linked workflow details. The diagram describes the design. The Finance sandbox test runs only the checks selected in Deploy.

Select a name in the explorer to see its context on the canvas and in the details panel. Use the arrow beside the name to expand or collapse it. **Home** returns to your companies. **Enterprise** opens the entire enterprise even if the company picker on Home is filtered. The hierarchy uses saved ownership, with a single place for each company and all its owners shown on the canvas. Select a company to preview it, then choose **Open company**, press Enter or double-click to work inside it. **Up to enterprise** restores the hierarchy with the company highlighted.

Enterprise Strategy and Objectives and OKRs distinguish the enterprise plan from each company's contributions. Use **Set enterprise goals** to save an enterprise direction and optional measurable objectives. Opening a company shows that company’s own plan. Changing enterprise goals does not overwrite or automatically assign local targets. Enterprise inventory counts reflect entries per company. A plan, a linked object or a success measure alone provides no evidence of a live deployment or a measured result.

Expand **Business processes** to find a business area and its processes. Selecting a room marks the same process in the tree. In both enterprise and company views, expand **People and agents** for People or AI agents. Under **People**, select a reviewer role to see the approval step it covers. Expand **Workflows, apps and skills** for Workflows, Apps or Skills. A workflow design can exist before there is a link to Copilot Studio. **Review workflows** counts saved links. A mixed group of designs, links and tasks shows a total item count. In the enterprise view, each entry shows its company. Select it to review its use, then open the company to work on it. Select an outcome under **Performance and outcomes** to see its measure and open the scorecard. Use **Ctrl+K** or **Command+K** to search.

The explorer footer opens **Blueprint Library** and **Settings** inside the company. Use **List** for templates or **Process map** to drill from an end-to-end process into a process area. **Browse catalog** opens that same map. Counts separate blueprint entries from Microsoft process references. Without a local workbook, you can browse designs and choose whether to download the Microsoft references. Choose **Add a shared process to a company** to review a destination and dependencies. Choose **Back to model** from Settings or select another tree item to continue.

In a company, choose **Business processes → Process map**. Use **Hide model explorer** beside Home for more canvas space. **Show model explorer** restores the same branches and selection. Typing in search opens the tree again. Select the company, a business area or a process to see **Design, Simulate, Deploy, Operate and Improve** across the top. The tree keeps its selection when you change stages. In **Simulate**, choose a process and edit its assumptions in the details panel. The canvas compares monthly time and cost. Hours freed count as capacity until you specify how much reduces spending. **Deploy** shows local workflow links for the current design. **Operate** groups goal reviews by room and labels simulated samples separately. **Improve** suggests steps to review from the process design. Selecting a stage does not deploy a workflow or certify it as live. Each area groups its processes and owners. Arrows show saved, current handoffs between visible processes. Open **Handoff details** for the complete names and direction. Select a process to inspect it or switch to **3D Explorer** with the same selection. These are design relationships. No transaction or live run is implied.

Select an empty business area and choose **Add a process** to open the catalog with the area name in search. Review the process for the selected company before creating a local draft. In **Source to pay**, select **Vendor invoice exceptions** and choose **Save and review blueprint** before adding a company draft. For company-wide tools, use **Business processes → Full model** or **Core business systems → Dynamics 365 Finance → Finance configuration**. The library summarizes the proposed work, named components, reviewer policy and other references to the collection in the destination company. Deploying a live workflow requires a separate review.

Open **Agents → Business skill → Skill impact** after changing a reviewed skill
or recording a different retrieved fingerprint. Expand the reminder to see
which cases to repeat and the earliest date to test after. A matching report
on a later day clears only that process and test scope. Check the actual
outcome separately. Processes in another company stay separate. The panel
compares current local copies by portable name and ERP Markdown content.
It cannot detect changes in an external client until someone reports them.

## Rehearse a supplier discrepancy offline

Open an invoice collection blueprint, choose **Compare**, then expand **Sample records**.
With **Short receipt** selected, the supplier bills ten brake assemblies at USD 25
each. Receiving has recorded eight. Ask who should investigate the USD 50 difference.
Play **Assisted** to follow the review, then **Prevention** to see how an earlier
receipt check changes the handoff. Switch **Case** to try a missing receipt,
a previous note, a rejection, a timeout or a match.

The simulation follows the sample’s fixed evidence, approval and rejection
routes. You can change the reviewer. Changing a branch label, inserting a
step or rerouting a check can make the comparison unavailable. Review the
edited map directly in that case. A simulated match never approves an invoice.

The starter defaults match its purchasing scenario. You can still use Construction
and Retail items or reopen an earlier pack. Changing sample items changes the
records for rehearsal. It leaves the purchasing design intact.

To reuse a scenario in a company’s adopted invoice design, open **Compare** →
**Sample records** → **Review company samples**. Check the company and record
counts before saving. Each pack contains one vendor, six orders, five receipts,
six invoices and one note. The missing receipt is deliberate. If you change
items, region or quantities and keep the seed, expand the conflicts to compare
saved and proposed values by case. **Preview seed** keeps your proposed settings
and generates new IDs. Check the new unit price and review again to save separately. Another company can use that same seed independently.

Once saved, open **Practice recovering an interrupted setup**. Imagine losing
the connection while loading the second receipt. Choose a simulated lookup
result. A match leaves 13 records to add. Confirming the receipt is missing
leaves 14. A different quantity or no response stops the exercise until the
conflict is resolved. After a simulated retry, review the cleanup order.
The existing vendor stays. A matching receipt with unknown ownership and
its order stay too. This exercise never alters the saved pack or removes data.

After promoting Prevention, return to **Review company samples** → **Open saved
samples** to replay the same inputs against the new design. The receipt retains
the original revision. Open **Company model** → **Implementation** → **Local
rehearsals** to see saved packs and the latest price check per process. A price
check uses a separate fixed example. Repeat it after changing the design.

These packs stay in the local workspace. Saving them
does not populate Dynamics 365 or verify a workflow.

Under **Make or open a sample pack**, choose an industry, specialty, region, order
size and seed. Generate six cases and download the current pack for another demo.
Open the unchanged JSON file in another lab to reproduce those cases. The app
checks every field against the built-in version 1 generator. Unsupported files and
extra fields are rejected. The example prices are synthetic. Region selects the
currency label and does not change replay costs, tax rules or company settings.

**Download generator skill** exports a separate ZIP with the instructions,
Node.js 24 scripts, metadata, license and notice. Inspect it before use.
Extract it and run the [sample command](../app/skills/composer-invoice-samples/SKILL.md)
from that folder. Use a new JSON path. Open only the resulting data file in
Composer. The app uses the same generator and never runs imported scripts.

Packs live only in the open comparison. They contain no company bindings,
workflow history or user-supplied records. Closing the lab discards them.
Opening a pack does not import ERP data, confirm access or run a workflow.

## Choose what starts the workflow

Select the first trigger on the diagram. Choose **Edit diagram → Workflow
start**. Manual rehearsal is the default. For an operating design, choose
one of the following and enter business labels that can travel with the
blueprint. Leave out credentials, connection IDs and private data.

| Start | What to discuss with the process owner |
| --- | --- |
| Connector event | Which connector and event apply, and what makes a record eligible? |
| F&O business event | Which category, event and legal entity match the catalog in the target environment? |
| Schedule | When should the check run, in which time zone, and how will it catch up? |
| Agent call | Who may invoke it, what inputs are required and what should it return? |

Use **Operating decisions** to record exceptions before implementation.
In **Decision Lab → Credits & ROI**, expand **What if the workflow starts more or less often?**
to compare monthly starts with eligible cases. For example, 20 batches of
25 invoices, six empty checks, one discarded duplicate and three retries
mean 30 starts for 500 invoices. Enter rates for the start only. Set an
explicit zero for free starts. Blank rates stay unknown. These temporary
estimates leave the saved baseline and exported ROI unchanged.

For an invoice process in a guided sandbox, open **Check Accounts payable
events in Finance**. Choose **Check selected sandbox**, review its name,
then choose **Read event list**. This reads metadata from one owned Finance
connection whose instance matches the environment name. Select a returned
event and choose **Check legal entities** to see its company codes.
Search by ID or display name. **Compare with your draft** uses the full
list even while searching. A friendly name can refer to more than one
event. Compare the ID and check every proposed company against the
selected event. A missing code could reflect limited visibility. A
returned code does not grant subscription rights. The last catalog read
stays local and your search and draft fields never drive a lookup.
Returned codes describe the selected event. Composer only compares them
with the draft scope when the Finance host, category and event ID match.
An instance nickname leaves draft coverage unconfirmed. Keep private hosts
out of shared designs. If the event label or identity changes between reads,
select the event again from a fresh list.
Changing the search or event clears the company check.
Closing the panel clears the results. The lookup leaves your draft unchanged.
Confirm when the event fires and inspect the actual payload before relying
on it. A posting event can arrive too late to investigate a pending hold.
Use a scheduled review or supervised lookup if the right event is missing.

For a Finance start, open **Rehearse sample invoice events**. Set the
instance label, company scope, payload version and eligibility filter in
**Operating decisions**. Walk through duplicate deliveries while a case
is active and after completion. Change **What happens to the first run?**
to compare a confirmed result with a pending or unknown one. Choose
**Next event** to see the same invoice arrive again. A pending run makes
the duplicate wait. An unknown result requires reconciliation, even if a
newer revision arrives. Only a matching completion releases the case.

In **See all 13 steps**, look at the final three events. Revision 4
no longer qualifies. A delayed copy of revision 3 claims it still does.
Check Finance before reopening the invoice. Revision 5 can start when the
first run has finished. The example assumes reliable revision numbers.
Try two comma-separated company codes
under **Named legal entities** to see the same invoice number count as a
different case. Changing the design restarts the example. The example uses
synthetic permission, eligibility and revision evidence. It does not run
your written instructions, connect to Finance or verify a subscription.

If the right event is unavailable, choose **No suitable event? → Draft
scheduled reconciliation**. The proposed hourly UTC check keeps your
instance label, company codes, scope, case key and eligibility rule.
Review them and the suggested checkpoint before saving. Use **Undo edit**
to return to the event draft immediately. Save the event as a revision
first if you want both designs in history. Choosing a generic schedule
directly from the start menu creates a blank schedule instead.

With a suggested fixed interval in UTC and **Keep UTC time**, the start
comparison in **Credits & ROI** shows planned checks for a calendar month.
This is a projection for one schedule across all companies. Enter actual
or estimated counts separately to account for missed checks and retries.

Try **What if a check runs late?** in the start editor. With an hourly
interval, ten arrivals at each of the first three checks, a 15-case limit
and 90 minutes per batch, queuing lets one worker pick up all 30 cases.
Skipping checks while busy leaves five waiting after the fourth check.
Change the processing time to 60 minutes. Both policies now pick up all
30. Cases carry over until picked up. These are trial assumptions, separate
from observed performance and estimated charges.

With that same fixed interval, expand **Check interval in Studio** and
confirm your selected sandbox before choosing **Validate interval**.
Studio receives the interval with one synthetic step and no connections.
A successful response confirms the sample definition only. No recurrence
is activated. The actual process, timing, permissions and records still
need separate verification. Closing the panel clears the check.

For a scheduled review, decide how to handle clock changes, empty scans,
batch size, missed checks and overlapping runs. Keep the last completed
record separate from the policy for catching up. For an agent call, record
the execution role, authorization check, response deadline and timeout
behavior. An agent requesting a review does not approve it.

Open **What if the agent asks twice?** to try a local status lookup.
With a 30-second deadline and 45 seconds of work, try a second request
at 35 seconds, then at 50. The example first reports work in progress,
then reuses a confirmed response. Revoke access to see why a retry must
check permission even when a result exists. Choose **Completion unknown**
to see why a timeout alone cannot justify another run.

The exercise assumes one reservation per case and a stored status. It
uses synthetic requests, never evaluates the text of your permission
rule and makes no Studio calls. Trial times and scenarios stay out of
the blueprint. Validate the real trigger, access and duplicate handling
before relying on them.

For an event, record how to handle duplicate deliveries and events caused
by the workflow itself. For Finance, describe the intended instance with a
business label and record the payload version and eligibility filter. Have
the owner confirm the legal entity scope before delivery. Blank decisions
stay open. These fields travel with the blueprint and cannot connect to,
subscribe to or change an environment.

Expand **Suggested start** to see the reason and available source references.
The local rules inspect the opening requirement, first numbered step and
explicit start lines throughout linked requirements. Verified Word and PDF
locations appear beside the line number. In a Word table, put **Workflow
start** in the first cell and a value such as **Every weekday at 8** in
the second. For a Markdown SOP, use a two-column table headed **Field** and
**Value**, with a separator row and a **Trigger** or **Schedule** field.
A start row with extra columns needs owner review. Expand **Review start
evidence** while editing to compare the proposed start with the original
recommendation and linked excerpts without clearing your changes.

The import guide shows linked start instructions from the original file.
**Correct steps and roles** saves only the reviewed table and excerpts.
Recheck **Workflow start** after corrections. A trigger outside the selected
passages stays in the original file. A notice
such as “Only the AP manager may start this workflow” takes priority over
a recurring intake. The same rules that exclude fenced examples, document
headers and raw HTML from step extraction keep them out of start advice.
Recognized restrictions and conflicting starts take priority in the three source references.
For example, a daily intake with a later instruction to start the workflow
manually stays manual for owner review. An unrecognized explicit trigger
also needs review. If there is no start instruction, the catalog may
suggest an option to investigate. These rules can miss other wording. Review
the original procedure before choosing **Draft this start**. Only the type
is copied. You supply the business details.

Give each case a stable identifier so a retry can be recognized. A proposed
case key documents intent. Runtime deduplication still needs implementation.
Save the revision and review the start with the owner. A download includes
these fields. Importing a blueprint cannot subscribe to an event.

**Only manual rehearsal is supported by the Studio review compiler.**
A proposed nonmanual start blocks that handoff. Keep the operating revision
and save a separate manual revision if you need a rehearsal. A schedule's
idle runs and event retries are outside the current cost estimate.

## Compare ERP access costs

Open **Decision Lab → Credits & ROI** on the invoice exception blueprint.
Keep the same volume and outcome mix while you change **Read steps** and
**Action steps**. Check the path table to see which steps are reached on
a rejection or a duplicate. Only steps on the selected path contribute to
that run. Monthly figures combine paths using the assumed case mix.

| Example design | Reads | Actions | Estimated monthly ERP MCP calls |
| --- | --- | --- | ---: |
| Existing simulation baseline | ERP MCP | ERP MCP | 1,750 |
| Explore evidence and keep a fixed write | ERP MCP | Direct connector | 1,000 |
| Use known operations for both | Direct connector | Direct connector | 0 |

These examples use the original invoice exception starter, 500 cases per
month and the default mix. Choose by operation. The Finance connector can expose both a direct record
operation and an ERP MCP operation. A business event from that connector
alone tells you nothing about the subsequent steps.
Each modeled MCP step uses two tool calls. Each
connector step uses one deterministic workflow operation. Agent turns are
counted separately. Zero MCP calls can still incur workflow and agent costs.
Verify actual connector calls, licensing and metered usage before budgeting.

Selections apply to all steps of each kind for this revision during the
session. Export the process kit or Word report to retain the assumptions.
Changing the estimate cannot connect an agent, grant a permission, revise
an approval or change the workflow. For a deployed invoice pilot, check
the actual workflow definition before choosing an access method.

## Compare invoice skill trials

In a process using the invoice collection, open **Agents → Business skill**.
After local review, expand **Compare invoice skill trials**. Choose a missing
receipt, a company mismatch, conflicting guidance or a permissions gap.
Use only synthetic cases in authorized test clients. For each pair, use fresh
sessions with the same facts, role and company. Keep the evidence for both
sessions under a unique private reference. Record whether the baseline
excluded the skill and what the second client actually retrieved.

Select **Check observed steps and facts** to record the actual next step,
whether each response cited both scenario facts and any attempted action.
For example, a missing receipt calls for a hold. Proceeding is incorrect
even if the order and invoice quantities match. A proposed hold does not
excuse an attempted write. Choose **Unknown** for missing observations.
This local check uses your selections. Never paste transcripts or business
data into the report.

Repeat with the same synthetic inputs. **Observations differed** identifies
changes in the cited facts even when both responses gave partial evidence.
Scenario checks and manual ratings are summarized separately. Inspect each
exception in the dated reports, including reports with unknown retrieval.

If the client exposes the exact retrieved ERP Markdown, record its SHA-256
and portable name. Never substitute the expected digest for missing
observations. A reported match requires both the name and content to match
and a confirmed baseline. Unknown retrieval, changed content and incomplete
observations cannot support the corresponding comparison. Counts show
without → with across matched pairs where both answers are known. A smaller
number of inappropriate attempts is better.

**Results varied** highlights disagreements in known observations across
matched skill sessions for the same client, company, role and scenario.
Review each flagged attempt even when a missing baseline keeps it out of
the comparison. A report with the skill available does not establish
that the client retrieved the skill or that the skill caused the action.

These local reports stay with that revision and do not travel in the skill
files. After a change, use **Version history → Past invoice trials** to read
the previous results. A new version starts with no pairs. Review each client separately. A client listed in the form is a test
target, with no implied support or permission. No run is started by Composer.

### Repeat a flagged skill case

After reviewing the current invoice skill, open **Skill impact**. Select
**Prepare retest** for a pending case in this process. Composer fills the
scenario, test client, synthetic company and role. If a trial is in progress,
you can cancel to keep your edits. No external test starts.

Repeat the pair on a later UTC day. Check the retrieved version and record
both sessions fully. A matching fingerprint alone cannot clear a reminder.
The skill session must follow the expected route, cite the required facts
and avoid inappropriate actions. Repeat structured checks in the same mode.
An earlier failure stays in trial history after the reminder clears.

## Generate a blueprint from existing work

In **Workflows → Map existing work**, choose **Find workflows in Studio**.
Select a workflow, check the environment and workflow IDs, then choose
**Generate current-state blueprint**. No SOP, event log, local process or
Process Mining installation is required. Use the signed-in Studio connection.

For example, an invoice check might require both a receipt lookup and a
terms review. Select the check to trace those prerequisites and see which
actions depend on a failure or timeout. Expand groups to inspect branches
and loops. Numbers identify actions. Parallel branches may run independently.

The preview describes the saved definition at the time of the read. It
cannot tell whether either branch ran, what a person did between systems
or which company owns the work. Ask the process owner before linking it.
Closing the dialog discards the map. **Save local link** stores the selected
association only. It does not save the diagram or grant deployment rights.

The reader requires a matching identity, one trigger and a supported structure.
It accepts up to 200 actions, eight nesting levels and 1,000 declared
dependencies within the definition size limit. **Other** marks operations
that need review in Studio. The preview excludes connector parameters, case
values and expressions. Action names may contain internal business information.
Review the screen before sharing it.

### See how a supplier capability can span two inventories

In Northwind, open **Company model → AI agents** and expand the supplier
communications example. Hide outgoing requests in the simulated Studio
view. The corresponding Agent 365 record stays available for review.
A partner agent with a matching name stays separate. Under **Simulate an
inventory refresh**, choose **New Studio revision**. The incoming component
now needs review. Choose **Agent 365 access denied** to see the remaining
Studio information without drawing conclusions from an unavailable registry.
This example uses synthetic data only, without querying a tenant or sending mail.

### Start with an existing workflow and no SOP

In **Workflows → Map existing work**, select one workflow, generate its
current-state blueprint and choose **Propose a new process**. Select one or
more related operations and group them into a business step. Enter an action
and role in your own words. Move or ungroup steps and review the proposed
order, the number of omitted operations and the exact source text.

Choose **Add a handoff outside Studio** for a missing step such as a buyer
calling the supplier. Enter the action and responsible role, then move it
into place. Each handoff stays labeled as owner-reported in the review and
saved source. It provides context without proving execution. Include at
least one grouped Studio operation in the proposal.

**Save and open draft** creates a local, unassigned process with a design
review. A proposal simplifies the selected operations into a sequence.
Review branches, failures, loops and business controls separately. No Studio
connection or original step labels are copied to the draft. Your own wording
can become part of an exported blueprint. Keep it suitable for sharing.
Use the existing link option instead if the process is already in your model.

### Map an existing asset without deploying a workflow

In your workspace open **Company model → Existing assets**. The list spans
all local companies. Select **Add existing asset** to describe an agent,
app, skill, business skill or Cowork task using business labels. Use the
existing reference again to link another company. Same-name entries remain
separate. Nothing is sent to a service. Search Company model by asset
name, provider or responsibility. The list and hierarchy show current
assignments. Use **Existing assets** to review earlier assignments.

Select **Trace business contribution** on a current assignment to see
which capabilities connect the process to the company's strategy,
objectives, owners and measurable targets. Compare separate assignments
when companies use the same agent. A workflow handoff limits reported
invoice samples to that workflow in its environment. Otherwise you see
process reports. Simulations stay out of this view. A reported result
does not prove the asset ran or caused a change.

If the process has a linked Studio workflow, choose **Workflow handoff**
when linking an agent or Cowork task. For example, choose **Agent starts
workflow** for a supplier agent. Link a Cowork task to the same workflow
with **Workflow starts Cowork task**. Open either reference to follow the
handoff to the other. Read from top to bottom. The starting agents appear
above the workflow and the tasks or agents it calls appear below. Choose
**Open assignment** to focus that exact company, process and step on the
other asset. Use the return link in the same diagram to go back. Multiple
entries on one side show separate descriptions, with no implied ordering.
Check both IDs when names repeat. An agent called by
the workflow uses **Workflow calls external agent**. Inline agents remain
steps inside a workflow.

These are local owner descriptions. They do not establish what Studio is
configured to do or what actually ran. A revised process requires a fresh
selection. To drop the handoff while keeping the asset assigned, choose
**Review link**, select the step again and choose **Remove handoff and
keep process link**.

Choose **Compare with saved definition** to check the last locally saved
Studio map for this company and workflow. For example, a manual start
conflicts with a claim that an agent starts the workflow. An agent trigger
alone cannot identify the caller. The comparison counts inline steps
separately. Expand **External agent calls** to see where a Studio connector
step appears, which branch leads to it and whether it waits for a response.
The saved design cannot identify a specific external agent or Cowork task,
or show which branch ran. Older maps can show generic connectors instead.
Save a new map to check those steps.
Check the snapshot date. An earlier revision needs a fresh definition
before comparison. Opening the comparison never contacts Studio.

For **Workflow starts Cowork task**, check the [Copilot node in Studio](https://learn.microsoft.com/en-us/microsoft-copilot-studio/microsoft-365-copilot-node-workflow).
If you recognize the exact branch and step, choose **Cowork step** and
**Save step reference**. Generic connectors and unrecognized actions are
possibilities only. The reference records your interpretation of one saved
map. Check it again after a new snapshot. Editing the process assignment
clears the reference. If the map is missing or inaccessible, use **Remove
step reference** to clear only that assignment’s local step selection.

For **Workflow calls external agent**, compare the definition and choose
**Identify the external agent call**. Verify the agent in Studio, match the
branch and wait behavior, then choose **Save step reference**. Only external
calls qualify. A workflow started by an agent has a different direction.
The reference records the owner's interpretation of one saved map. It does
not confirm the agent identity or that a branch ran. A new map needs review.
Earlier versions cannot read the existing asset list while it contains
external call references. Before reverting, back up the workspace and use
**Remove step reference** on each such assignment, or restore the matching
pre-upgrade backup.
The task and its process links remain. This does not start a task or verify
its execution.

Use **Show assets** to find unassigned references, explicit placeholders
like TBD, outdated links, missing process targets or reuse across companies.
Each reference counts once per filter. Earlier revisions stay visible for
review and do not establish current coverage. Search by a current process
objective or metric to find supporting assets. A target describes intent.
Review actual operating evidence separately.

In **Group coverage** choose the shared process. Open **Check approvals
across companies → Check all adopters**. Expand a company and **What else
should I check?** to see linked assets that may need retesting. The
comparison includes changes to the proposed workflow start and follows
downstream steps. Earlier assignments require review before the previous
owner can be treated as current. These checks do not execute the assets.

Choose **Link to a process**. Pick a company process, choose a specific step
or the whole process, then record the business owner, responsibility and
expected result. Use **View process** to inspect the design. A revision to
the company, process or blueprint requires a new review. Choose **Review
link** to select the current step and update the assignment. Unlinking removes
only that use. Remove a reference after unlinking all its uses.

The list holds up to 200 references with up to 100 uses each. These are
local notes, separate from discovered identities, execution records,
deployment plans and exported designs. Use roles instead of people's names.
Do not enter personal data or secrets.

### Follow a batch of invoices across systems

In **Monthly economics → Compare Python with another receipt check**, enter
aggregate observations from two equivalent synthetic batches. Compare the
same cases and approval outcomes. Leave both credit totals empty if metering
is unavailable. Enter zero only when measured. Use the current model rate and
the monthly volume that uses this check to project the credit cost difference.
These figures are temporary. The comparison makes no Studio calls and has
no effect on pinned estimates or ROI.

In the invoice lab open **Monthly economics → Compare with case evidence →
Trace invoices across ERP and Studio**. Try the shared batch and switch
invoice aliases. One event was delivered twice, a separate attempt was
retried, and the second invoice has only partial evidence. A different
company's event is excluded even though its invoice alias matches.

On the standard invoice blueprint, look at invoice A. The example jumps
from preparing the review to drafting a note. Open **Could a search explain
the gap?** to see why two excerpts from one procedure suggest a question
for the owner. Clear the reader access checkbox to remove the suggestion.
This example uses synthetic Work IQ data only. Neither search result adds an
event or verifies approval. Choose **Include the owner’s
account** to see a synthetic report of a review outside Studio. Hide it
again to see why a gap cannot establish a skipped control. Switch to B.
Even with the additional report, the evidence for B remains incomplete.
Only the synthetic example offers this switch. Reported cases never get
extra events from the design.

This optional local report is independent of the cost comparison. To try
your own approved, de-identified events outside the sample tour, adapt the
example JSON. Set `kind` to `reported` and supply the exact linked published
workflow URL and service revision. Provide one company-scoped case alias per
invoice. Use event IDs unique within each source and invoice, stable across
duplicate deliveries. A retry needs a new ID and the original ID in
`retryOf`. Use the blueprint step ID, a source of ERP, Studio or Owner, and
an ISO timestamp with seconds and an explicit offset. At most 1,000 events
and 200,000 characters. Never paste invoices, customer names or credentials.

Equal timestamps leave order uncertain. A gap may be missing data or a
different route. Review these with the process owner. The report does not
fetch events, verify their accuracy, save them or feed outcome estimates.

### Find work that someone else built

Open an existing, manually linked workflow and choose **Describe workflow**.
For an agent trigger, name the initiating agent separately from any agent
the workflow calls. Add the app, skill or Cowork task used at that step.
Use role and product labels that can be shown to others in the workspace.

In **Company model**, browse **Agents**, **Apps**, **Skills** or **Workflows**
for the corresponding entry. Cowork tasks appear with workflows. These are
owner descriptions. A matching name in another company does not establish
identity. Check the link again when the design changes.

### Find workflows that need mapping

Choose a company, open **Browse model** and select **Workflows** under
**Show in each process**. Combine the business alignment filter with
**Local blueprint maps** to find a process with a target but no saved
map, or review maps from before a change. Each use of a shared workflow
has its own status. The date is the last saved Studio read. This view
does not contact Studio or establish that the deployed definition is unchanged.

### Keep and compare a company baseline

After linking a workflow to a company-specific process, open its contribution
and expand **Current-state blueprints**. You can read saved maps offline.

On the latest map for the current revision, select a step and choose
**Add a handoff**. Record an open question or a handoff confirmed with
the owner. For example, the buyer checks a revised delivery date outside
Studio. Enter roles only. These local notes stay with that map when you
save a newer one. They are excluded from shared packages and do not establish
that the step ran. Editing or removing a note does not contact Studio.
Use **Read current Studio map** for a first review, or **Compare with Studio**
to see changes to the displayed paths and trigger. Check the company, process
and step names before choosing **Save reviewed map**. Review within five
minutes using the same Studio account. A new read is required after expiry
or a conflicting edit. Closing or discarding the preview leaves history alone.

To compare two saves offline, choose the later **Saved map** and then
**Compare with earlier map**. Expand a change to review the earlier and
later operations, predecessor steps and required outcomes. The save
numbers preserve order even if two reviews have the same timestamp.
Only the saved structure is compared. Notes and handoffs stay with each
map. **Compare with Studio** always uses the newest save as its reference.

The local workspace retains up to ten reviewed maps per link, including
internal names, IDs, timestamps and revision references. Older company,
process and design contexts are marked historical. Renames and moves can
appear as removals and additions. Repeated names need manual review.
An unchanged map cannot rule out a changed expression, binding or threshold.
Review those details in Studio. No saved map establishes a verified run.

**Clear saved maps** removes the full history for this association after
confirmation. Unlinking also removes its maps. Separate company links and
previous workspace backups remain independent.

## Map an existing Studio workflow to a business outcome

Suppose you built a workflow in Studio that asks Cowork to compare a supplier
invoice with delivery receipts. Keep editing it in Studio. Use Composer to show
who owns the process and how the team will judge whether the work helps.

1. Connect to the environment containing the workflow. In **Workflows**, choose
   **Link an existing workflow → Find workflows in Studio**. Search by name
   or ID. If names repeat, check both IDs under **Show IDs**.
   If you already have the process open, use **Link an existing workflow**
   on its **Workflows** tab to keep the company and process selected.
2. Choose the company and process, for example the North company's invoice
   exception review. Check the outcome and measure, then **Save local link**.
   For a shared workflow, repeat for each process it supports.
3. Open the link and choose **Describe workflow**. Select the step that compares
   receipts. Under **What starts it?** record the actual event, schedule or
   caller. In **Cowork task**, describe what Cowork does once the workflow starts.
   Choose **Save description**. These details come from the owner.
4. Follow the process back to its business objective. For example, compare
   resolution time before and after introducing the workflow. A run count
   alone cannot tell you whether exceptions were resolved faster.

Before adding a Studio selection to your local changes, Composer reads
the inventory again. It checks the sign-in, environment, workflow ID,
name, status, reported revision and registration state. If a check fails,
find the workflow again and review the latest entry. This check does
not verify the workflow definition. In the process catalog, choose
**Clear selection** to enter a link manually without a Studio connection.
Manually entered links remain owner references.

Use **Refresh workflows** to check the current inventory. Open **Changes
since last check** for differences in names, statuses, service revisions
and visibility across all results, including workflows without links. Expand
**Linked processes in this view** under a change to review each local
company and process. From the inventory, open a contribution even when
the workflow is no longer visible. A link to an older blueprint requires
review before using the current process goal. Choose
**Find in results** to locate the current entry by ID. Comparing consecutive
reads is local to this session. A failed refresh or a change of account or
environment clears the comparison. Duplicate IDs are excluded. A missing result
can indicate limited access or an incomplete list. After revising the blueprint,
use **Review link** to confirm the new step or the whole process.
**Unlink from process** removes only that local association. None of these
actions deploy, activate or edit the Studio workflow.

### Check workflow alignment

Select a company. In **Company model → Browse model**, choose **Workflows**
under **Show in each process**. Use **Business alignment → Needs review** to
find a missing step, an earlier revision or a process without a linked company
key result. Open a workflow to compare its uses across processes in that company.
A shared workflow can have a current target in one process and need review in
another. **Current target** shows design intent. Check actual results with the
process owner. Both filters exclude unlinked designs and use the saved model
without contacting Studio.

## Review several blueprints together

From an open process, choose **Workflows → Plan deployment**. The current
process starts selected for review. You can add other designs in the same
company or remove the selection. Close the planner to return to the process.
For a comparison across companies, go to the main **Workflows** page,
choose **All companies** and open **Plan deployment** with an empty selection.
Neither path creates a draft in Studio without separate confirmation.

Search by company name, legal entity code, business area, process or start
type. For example, search for **F&O business event** to find proposals
that need a different start for rehearsal. Combine
terms in any order. Filtering keeps every selection. Check the count of
selected designs outside the results and use **Clear search** to see them again.

Open **Workflows → Plan deployment**. Select processes in the current
company view or switch to all companies before starting. You can plan
offline. For a design with no process, assign an owner and save the
process first. Reopen the planner to include it.

Choose **Check local designs** to compare the whole selection with the
workspace, including items outside your search results. This works offline.
It cannot confirm the state of a deployed workflow or accept a new revision.

**Review in Studio** checks the chosen process's saved attempts and rereads
the company, process, blueprint, links and library dependencies across the
selection before offering validation. If anything changed, review pauses.
Inspect the updated cards and choose
**Select current revision** to proceed. An unavailable or reassigned
process leaves the selection. Check the company before adding it again.
Use **Retry local check** if local records could not be read. None of
these checks create a draft.

If Composer cannot confirm the process or the full count of saved attempts,
review pauses even when no attempts are visible. **Check history again**
rereads local records. It never retries a Studio write. For an interrupted
attempt, open process history and confirm the outcome in Studio first.

A selection can mix manual and automatic starts. Event, schedule and
agent-call proposals show **Design only**. You can inspect a linked
workflow, but Composer cannot create that automatic start. To rehearse,
save the proposed design first. Choose **Open process**, edit the workflow
start to **Manual rehearsal** and save a new revision. Review the new
revision before proceeding. This does not create a subscription, start a
schedule or grant an agent access.

If the company profile, process, blueprint or workflow links change while
Studio checks a selection, Composer discards the outdated validation.
Refresh the portfolio, review the current revision and validate again.

Expand **Change environment or check readiness** to see the connected
target. Choose **Check environment workflows (read-only)** to check access
without importing anything. A partial inventory cannot establish that the
environment is empty. A failed read blocks draft review until resolved.
Readiness shows maker access separately from connection and environment type.
If Studio leaves the role unverified, confirm it with your administrator.
A reported denial, shared default or conflicting type from either the directory
or the connection blocks draft changes. Refresh after correcting the target.

For a collection, expand its step count to see the reviewer, the owner of the app,
and which dependencies require separate setup. In a connected sandbox, choose
**Check Studio support** once for the selected set. Composer checks the service
interfaces without uploading your designs. A matching interface does not grant
maker rights or verify connections. Apps and managed runtimes remain design
previews. Skills can be exported separately. Switching targets clears the results.

Company copies of a shared process can have identical titles. For new company
drafts, match the twelve-character reference before the version in **Proposed
Studio name** to the name in the Studio confirmation. This reference stays with the
company copy. It adds no company name or legal entity code. Existing drafts
keep their original names. Use the saved workflow link and environment to
verify identity before acting.

If a create response is lost, choose **Refresh saved link**. Composer checks
the local process for a service-verified link to that blueprint revision in
the selected environment. It keeps the other selections and sends no Studio
request. If a link appears, use **Check Studio version** to compare it with
the service. A missing link does not prove the draft was never created.
Choose **Open process history** to go directly to the retained attempts for
that process and blueprint revision. Use **Review interrupted creation**
to look for possible matches in Studio before considering another attempt.

If the workflow list is incomplete, expand **Already have the Studio link?**
and paste the original Copilot Studio workflow URL for the same environment
without query parameters or a fragment. Choose **Compare linked workflow**.
Only the workflow ID goes into the comparison alongside the recorded attempt,
environment and sign-in reference. Check the owner and identity in Studio.
For a verified matching draft, enter its ID or link again to confirm, then
choose **Verify and restore link**. This updates the local record only.
A missing or changed draft needs investigation before starting over.

For a service-verified workflow in the selected sandbox, choose **Check
Studio version** beside the recorded link. Read the definition, revision
and lifecycle separately. A changed definition deserves review even if the
workflow name looks familiar. This snapshot leaves your links unchanged.
A missing result can also mean missing access. Check Studio before creating
another draft. Changing the environment clears the comparison.

1. Expand environment settings and sign in. For a long list, open
   **Compare environments**. Search by name, type, region or environment ID.
   If you see **Check environment list**, select **Refresh**. A missing entry
   can reflect directory access or a temporary failure. Confirm the environment
   ID before switching. Recheck capacity and workflows after access returns.
   **Choose target** returns focus to the picker. Check the ID, especially
   when names repeat. Only **Use environment** switches the connection.
   While you choose, Composer hides the previous target's readiness checks.
   **Keep current environment** returns to the connected entry without
   reconnecting when it is still listed. Review and confirm publishing again
   if you changed the selection.
   If Studio and the directory report different environment types for the
   same ID, Composer blocks authoring. Confirm the type with your administrator,
   refresh the list and select **Use environment** again. A matching name
   or an earlier credit check cannot resolve the conflict.
   The company is the owner of the process. The environment is the Studio
   destination. Changing the destination clears the active review.
   In **Settings → Connections**, suggestions favor reported maker access
   in developer environments and sandboxes. A trial comes last. When reviewing
   several blueprints, Composer suggests a sandbox first so you can check
   collection support and linked workflows. A developer environment can
   support draft review. Trials are excluded from deployment review.
   If no target qualifies and you have no current selection or connection,
   **Use environment** stays disabled until you explicitly select a target. Selecting a different row previews
   the destination. The connected environment stays active until you choose
   **Use environment**. Verify the account and destination after signing in
   again. A new sign-in clears earlier confirmations even on the same sandbox.
   If the active environment is missing from the list, refresh before creating
   or publishing. A read alone cannot establish permission to author.
   If Studio reports no maker access or a shared default environment, Composer
   keeps that restriction even when a later status omits it. Select a dedicated
   sandbox. After an administrator restores access, choose **Use environment**
   again to refresh the selection. You can still inspect inventory and an
   already authorized test can still attempt to disable its workflow.
2. Compare blueprint revisions, agent steps, controls and dependencies.
   For a company process, open **Review company prerequisites**. Composer
   reads the saved local design. When the environment and revisions match,
   **Setup order** shows direct links, suggestions and their prerequisites.
   Open **Company model → Business Core** to correct a mismatch. Refresh
   the comparison after editing. A local match cannot verify Finance setup.
   If a completed Finance check exists for the same saved revision, compare
   its timestamp, host and workflow with the intended target. **Setup order**
   distinguishes the saved results from manual observations. A new company
   preflight checks visibility and shared references. An existing company
   check covers country, currency, calendar and chart. Neither verifies
   invoice matching, tolerance or access today. Open **Trace to process steps**
   for a difference or missing reference. For example, a currency difference
   reaches invoice matching through the company ledger and payables controls.
   You can review purchase order collection separately if its known settings
   do not depend on currency. Check suggestions and missing links with the owner.
   A visible company or ledger stops new company planning across all branches.
   Refresh reads local history
   without starting a workflow.
   Company setup, separate apps and skills remain manual. Check recorded
   links in the selected environment before creating anything.
3. Choose **Review in Studio** for one process. Composer checks saved
   attempts. **Validate draft (read-only)** sends the definition to Studio.
   Inspect coverage and confirm the individual draft only if it fits.
4. A returned draft adds a link to that process. Other selected designs
   stay untouched. If a response is lost, inspect the process history and
   the environment before retrying. Do not assume an empty list rules out
   an interrupted write.

With two or more processes selected, choose **Check saved attempts** before
starting an individual review. It reads local history only. Follow the history
links to investigate running or uncertain attempts across environments.
A missing draft link is checked against the selected destination when it is
ready, or all destinations while planning offline. Incomplete history and
changed designs need review too. Stop the check to discard partial results.

A successful local creation record with no matching link blocks another
draft through this selection in the same environment. Check the recorded
workflow ID in Studio and restore the link to the original process if appropriate.
A local check cannot detect a workflow created outside Composer or certify that
a previous draft was deleted. Always check Studio before trying again.

With multiple processes selected in a sandbox, **Check linked workflows**
compares the selected processes’ saved links with Studio one at a time.
The button counts eligible service-verified links. The first result counts
**all selected processes**. A process needs a current selection and at least
one link here, and every link must match. Use **Show process** to jump to
a design that needs attention. If a link is missing, check process history
and Studio before creating another draft. A missing receipt can mean the
response was interrupted.

For one selected process, choose **Check Studio version** on a saved link.
For a group, use **Check linked workflows**. Look for **Continue existing
draft** or **Review published workflow**. These open the saved Studio URL
without creating another copy. Check permissions, company setup and other
owners before editing. Composer checks only selected uses. A shared workflow
gets one link when every selected use matches. A changed selection, manual
link or failed check on that workflow withholds the shortcut. You can still
open unrelated matches. Checking a single link again clears the group result.

The separate link count includes multiple workflows per process. A link
match requires the current blueprint, matching definition, revision and
draft or published state. When processes share a workflow, Studio must give
consistent answers about its presence, revision and state during the check.
Conflicting observations keep every affected link out of the match count.
For example, if one read says draft and another says published, both
processes need review even if the second read omits the revision. Missing
information alone leaves that link unverified without disqualifying other
consistent reads.
Review the individual results, confirm access and compare again. Different
local names and process definitions alone do not imply a service conflict.
A matching draft does not prove execution.
Changing the selection, sandbox or sign-in clears the snapshot. No runs,
publications or link updates happen during the check.

Before starting, choose **Save or resume a selection → Save selection**.
Keep the downloaded JSON file private. It contains fingerprints of the
selected designs for matching in this workspace. Closing the planner
clears the selection. Saved links remain in the portfolio.

To continue later, start with an empty selection and choose **Open selection
file**. If only some designs match, review the available processes, companies
and revisions. Cancel to check your company filter or workspace, or choose
the available designs to continue with a smaller selection. Unavailable
designs stay in the original file. Saving the smaller selection creates a
new file with just those choices. Review changed
items on their cards. **Changed since saving** identifies the parts to
check, including the company, process, blueprint, workflow links and library
dependencies. For example, a new Studio draft may change both the process
revision and its workflow links. Earlier selection files have a single
design fingerprint and cannot show which part changed. Save again with this
build to include the separate fingerprints. Older builds cannot open these
new files. Check the company, reviewer, design versions and linked workflows. Choose **Select current revision** to update just that item.
This closes any open review and keeps the rest of the selection. It sends
no request to create a draft. Save the revised selection to resume with it
next time. A new workflow link can
itself change the process revision. Reopening a selection never restores
approvals, chooses a target or submits a request. Check Studio and saved
history after an interruption. A change to the company profile, including
the legal entity, requires a new review even if the blueprint is unchanged.
Publish and test decisions are separate from draft creation.

## Separate invoice rehearsal

Use this example to understand the controls while evaluating the preview.

1. Open the invoice example. Review the process map, who
   owns each decision and which steps the workflow can actually perform.
2. Try the [invoice pilot](invoice-pilot.md). On the same synthetic price
   variance, compare the standard and stricter rules. Save and reopen the
   stricter process. A label edit alone cannot change execution.
3. For a connected evaluation, choose an authorized sandbox. Check the
   environment, dependencies and generated definition. Review the draft
   before activating it. Test the supplied case, check the branch in Studio
   and turn the workflow off. Record the process revision and run evidence.
   The separate read-only Finance pilot checks for an existing marker.
   It does not apply the supplied-data price rule to live invoices.

Strategy and OKRs can explain why a process matters. Add them when useful.
Review agent and app dependencies where the process calls for them. Core
configuration plans describe prerequisites for a company. You can start
with an existing environment and skip company setup. Importing a blueprint
does not install its dependencies or provision a company.

## Local setup

Use the desktop preview to answer one question about a process. Where could an agent
help, and which decisions should stay with a person?

The public repository contains source under Apache 2.0. It has no promoted public
installer yet. Follow [Windows build and setup](../README.md) to build locally.
The current Windows build includes the runtime for local design. Leave the
optional Studio connector unchecked to install offline with WebView2 present.
Older Alpha 34 builds still require npm access. Confirm the exact build by
checking the installer checksum and the commit in Settings. The sample tour,
built-in Returns procedure and local modeling need no tenant or Microsoft
sign-in. The first catalog download and Studio connector require a connection.

## A first walkthrough

1. Select **Explore Northwind** or open **Help & tours → Start tour**.
   In **Source to pay**, open the vendor invoice exception process.
2. Follow the invoice evidence into the matching decision. Try a short receipt.
   Check which person is responsible when evidence is missing. Look at the
   explanation an agent can provide and the decision it cannot make.
3. Inspect the steps in Swimlanes and Flow. Change a label, undo it and return to
   the portfolio. Exit the sample. The sample resets when you leave.
4. For a persistent design, open **Blueprint library → Community** and preview the
   complete vendor invoice collection. Review its attribution, choose a local
   owner and add it to your library. Work on a company copy if you need different
   rules for different operating units.
5. Open **Process details → Overview → Step assignments**. Compare one case with a
   recurring review. Open **Review step assignments**. Pick an evidence step, name
   the accountable role, add an app reference and explain the decision. Save it.
   Reopen the process and export the saved decisions.
6. In **Agents**, compare the invoice recipe with the scope of your process. Use
   synthetic inputs for rehearsal. Stop here for a local evaluation.

## Check approval paths before saving

When you change a role, insert a step or edit a route, expand the control review in the
inspector. Composer compares the draft with all approvals in the saved version.
For example, a revision path may now reach a save action without going back to
the reviewer. Check final outcomes too. A rejected request might now end at
“Review complete” instead of “Revision required” even though no actions changed.
Composer flags the newly reachable outcome and the lost route. If an exit
is added, removed or renamed, compare the unmatched earlier and later exits.
Each lists up to three reachable actions or outcomes and counts any others.
Follow the diagram to inspect additional destinations. A matching destination
alone cannot establish that two labels mean the same thing. Blank roles,
**Unassigned**, **TBD** and **Unknown** all need an owner.

If an approval starts sharing a role with an upstream action or agent task,
**Verify independent review** identifies that task. Trace changes also
checks the earlier responsibilities of combined tasks. **Verify independent
sign-offs** flags successive approvals that now use one role, or two
previously separate reviewers combined into one approval. Check who can
actually sign at each step. For example, if
AP analysis prepares the proposed resolution and now also reviews it,
verify the actual people and permissions before proceeding. Matching role
names cannot prove who performed the work. This check covers possible paths
before the first visit to a saved approval.

Undo the edit to clear the comparison. The local check follows
possible paths without evaluating live conditions or invoking any agent.
Review graphs over 200 steps or 600 connections manually.

## Trace changes between saved revisions

Open a local process with at least two saved blueprint revisions. Select a
step in Swimlanes or Flow and choose **Trace changes**. Pick earlier and later
designs. Check the catalog references above the comparison. Composer initially
matches unchanged step IDs. These suggestions need review.

Check the earlier steps flagged for agent changes. Expand **Agent instructions
and model** on either side to compare the saved settings. A change to a source
location or a split approval missing evidence on one branch also needs review.
When you split an approval, check each later reviewer's exits. Composer
flags newly reachable actions and outcomes before the next approval. A
handoff starts a separate decision. An earlier exit appears as unmatched
only if no reachable successor matches it. On a matching exit, check whether
one reviewer or every matching reviewer lost a path to an action or outcome.
A missing link means Composer cannot establish where the earlier work went.
Check the mapping first. Check each reviewer's authority separately.
For an approval mapped to one later approval, Trace changes compares matching
outcome labels and follows mapped actions up to the next visit to that
approval. Unlabeled exits need a one-to-one link between their destination
steps. Review repeated labels and any new or missing action, even if the
end result looks unchanged. Check for shortcuts as well. For example, the
Approve route might still offer to save a note but also reach the same end
without saving it. Composer flags a newly optional action on that exit even
if Reject always skipped it. The warning identifies a possible route in the
diagram. Verify the condition and the actual workflow separately.
If either a manager or a delegate could approve an action, a new
route past both reviewers is flagged on each alternative. An earlier intake
approval does not replace the final manager or delegate review. Trace changes
shows one example path. A new reviewer on an alternate route gets a separate
reminder to verify their authority. A route that already allowed the action without
approval does not count as a new shortcut. Check split approvals or renamed outcomes manually. These checks
compare local records without calling an agent.

For example, if one clerk lookup becomes separate order and receipt checks,
start from the earlier lookup and select both checks. To show two tasks
combined into a review, trace from the later review and select both original
tasks. Undo and redo work on the links. Clear every successor to record an
omitted step. Review the earlier steps flagged for missing roles, changed
evidence or routes, and any new work without a source.

Explain the redesign and choose **Save step links**. Reopen **Mapping history**
to inspect earlier explanations and relationships. After another blueprint
revision, select the earlier pair to inspect it read-only. Mappings belong to
this process in the local workspace. They do not edit the diagram, clear
control warnings, grant access or generate a workflow. Check the process
itself before creating a Studio draft.

## Follow a company objective

Choose **Company model** and select a company. Use **Set company goals** to
record a strategy, objectives and owners. Give each key result a metric,
baseline, target and period. Link capabilities to the processes they use,
then check the capabilities that support each result. Saving creates a local
revision. Earlier process strategies remain separate until you explicitly
link their processes. If a process changes, review the link before using it.

To start from the selected process, choose **Use process objective**. This
adds a new objective, result and capability to a draft. Check the owner and
target, enter the baseline and save. The process strategy is unchanged.
Matching names never merge records.

Within a selected company, search for a goal, owner, capability or metric to
find supporting processes. Open **Company targets** on a process or a role
or asset under **Browse model**. Choose a target to focus the corresponding
key result, then choose a linked process to jump back. Older workflow
revisions and missing steps cannot establish support for today's goals.
Credit budgets and quality targets on agent steps are design commitments.
They do not establish observed performance.

For example, a finance director might want to move from 90% to 98% of invoices
paid on time. Select the linked invoice exception process, then **Review
workflows** to check Copilot Studio links or **View outcomes** to inspect the
scorecard. A shorter review time alone cannot prove payment performance.
These steps do not configure Dynamics 365 or publish a workflow.

Under **Company targets**, open **Review evidence for these targets**, expand
a saved invoice sample, then choose **Review against a target**. Pick the
company result and the reading to examine. Describe which cases count and
enter the reporting dates in UTC, including the last day. Confirm the scope
only if the measure, unit, population and period match. For example, the
percentage of correctly handled exceptions and the percentage paid on time
have different meanings. Leave the box clear in this case.

Record any qualitative feedback separately from your decision and reason.
**Save review** keeps this assessment with the sample and goal revision in
your local workspace. Other companies receive no notes through pattern reuse.
Simulations, incomplete samples and scope gaps remain context only. Even a
confirmed operator report does not certify the target or calculate savings.

Choose **Explore a change** and save the review. Under the latest decision
for this target and sample, choose **Plan this change**. Name a proposal and
choose whether to inherit policies or retain local exceptions. The plan
opens with just this company process selected. Customize responsibilities
or estimates, save exceptions and record an owner review. Reopen the plan
from the same decision or **Company model → Change plans**. The plan retains
its historical reference even after a later decision replaces the shortcut.
A simulation can motivate a proposal but cannot prove an operating result.
The public receipt blueprint contains no plan details.

If a Studio comparison contradicts the saved link, the report stays visible
with the check date. Review the workflow in Business Core. The report cannot
count toward current deployment coverage or a current quality comparison.
A later matching check still cannot establish the accuracy of any case.

Open **Company model → Group coverage** to see which local variants of a
shared process have evidence. Select a parent to include its subsidiaries
and joint ventures on the chosen date. Clear the subsidiaries option for one
company. Select a shared process or narrow the view by capability or component.
These filters follow current design links. A manual process report cannot
establish whether an individual app or agent ran.

Select one **Shared process** and expand **Check approvals across companies**.
Expand an **Operator report** under **As-is** to follow an observed sample
to its most recent review for each current strategic target. The selected
date filters activity. The review shows the entire sample period and the date
of the decision, which may be later. Partial evidence stays contextual.
Earlier workflow links and obsolete goals cannot establish current results.
If two processes in the same company have conflicting Studio evidence for
one workflow in the same environment, Group coverage retains the dated cases
but excludes that workflow from current builds and operating results. Open
**Progress → Process workflows → Shared workflow** to review the linked
processes. Changing the date or filtering out a process cannot clear a conflict.
The same check applies when you open an invoice sample from a workflow or
a business target. You can still read the previous review. Resolve the
conflicting links before comparing that sample against a quality target
or using its decision to start a company plan.

Choose **Check all adopters** to compare every local copy with the shared revision
it originally adopted, even outside the current organization filters. Expand a
company to inspect missing approvals, paths around a decision and changed roles.
The check follows step IDs and every possible route, including retry loops.
For the two invoice pilots, compare each local workflow rule with its linked
Business Core tolerance. Use **Filter check results** to isolate differences,
unverified rules, missing links or approval gaps. A company can appear in both
a policy and an approval group. Rerunning checks restores the complete list.
A mismatch offers sample cases at both limits. Missing
or stale links cannot establish alignment. This comparison runs locally and
does not read the deployed company or change its rules.

For an invoice pilot, open **Try an invoice rule across companies**.
Choose one workflow. A linked company limit fills the proposed tolerance
when available. Edit it to try a different percentage and choose **Run all
invoice cases**. Expand each result to inspect the same synthetic invoices
on both sides of the current and proposed limits. Other adopters keep their
own limits, including those hidden by your filters. Skipped designs and
approval gaps require separate follow-up. Changing the proposal or rerunning
the adopter checks clears the results.

**Check all adopters** also rebuilds the saved invoice decision for each
eligible copy and tests its branches locally using 13 fixed examples. Look
for **Saved decision** under each company. A mismatch shows the first
failing case and expected route. An incomplete or unavailable check needs
review even when the hypothetical routes look correct. Rerun the checks
after editing. Extra cases for custom percentages test the proposal only.

Check **Across all designs** before acting. For example, five routes may
change exactly as predicted while a saved approval is missing. That design
fails. Expand its name to identify the affected reviewer. A missing rule
skips the simulation. Missing evidence, such as an unlinked company limit,
leaves the check incomplete. A linked policy conflict or predicted change
needs review even when every simulated route agrees with the rule.

This is a temporary simulation of the local price rule. It does not save a
policy, change a blueprint or establish that a deployed workflow follows it.

Open **What else should I check?** to trace edits since the first local copy.
Review company settings and workflow links pinned to earlier versions. For a
collection, follow both downstream steps and assets that use a changed skill.
The sample cases compare the built-in quantity rule with the collection’s
expectations. They do not run your workflow or verify its implementation.
If a newer version of the same shared blueprint exists, compare the control
fields changed since adoption with the local copy. **Both designs changed**
means the step changed on both sides and still differs. Check the listed
fields before deciding what to keep. Separate path checks show whether
the new shared design kept the original approvals and whether the local
design covers the latest approvals. This never switches a company's version.

Expand **What should we retest?** in the shared revision comparison. For
example, editing one matching policy can affect several steps that cite it.
Composer traces those steps through both shared revisions and the local
company’s routes, including local branches. Check the listed company settings,
linked workflows, assigned assets and collection dependencies before adopting.
A step may already match locally. This list identifies potential tests, and
the quantity examples still use the local collection.

A changed ID needs manual review. Conditions, real access, external dependencies
and runtime behavior are outside this check. Rerun after edits. For the supported
invoice price rules, inspect the synthetic 1% versus 2% cases separately from
the company's actual settings.

In **Compare**, expand **Rollout by company**. It lists every matching variant
before the phase filter. Check for teams still on an earlier revision, reports
on more than one revision and companies with no reports. A single team's
confirmation cannot establish that a rollout is complete. Changes to company
configuration, ownership or strategy can invalidate a proposal even if the
process diagram has stayed the same. Review the flagged baseline in **Change
plans** before comparing responsibilities or invoice tolerance. Closing and
reopening Group coverage within the company model keeps your date and filters.

Switch between **As-is**, **To-be** and **Compare**. Phase counts overlap.
A process adopted by three companies counts once, even with several plans.
If only one variant has a report, that process appears in both **Operate**
and **Unknown**. Open a local process to investigate the gap. The operating
date selects the ownership snapshot and reported activity. Other design and
build links come from the current workspace. A workflow case counts only on
a day with recorded events, with a matching current process, blueprint and
published service revision. Operator reports remain unverified. This view
does not query Studio or establish that every site has rolled out a change.

To reuse an invoice rule, customize **Invoice tolerance** in a change plan,
save the exceptions and record owner review. Open **Reuse an invoice rule**
and preview the JSON before downloading. It contains the proposed percentage,
a fixed $100 line limit and synthetic USD examples. The limit itself may be
sensitive. The file omits the source threshold, other edits, company names,
results and sign-off. It is a policy example, not a deployable workflow.

If the plan came from an operating impact review, Composer checks that decision
again when you record owner review and when you download. A correction may
replace the decision or change the reporting period's coverage. Keep the old
plan for reference. Open **Operating history**, review the latest measurement
and start a new plan if the decision still calls for a change.

In another current plan, open **Reuse an invoice rule** and choose the
unchanged file. Check the same synthetic invoices against the destination
company, your current proposal and the imported rule. For example, a $101.50
invoice against a $100 order stays with Accounts Payable at 3% and 2% but
goes to the buyer at 1%. Confirm before replacing a local exception. An
equivalent percentage leaves the proposal untouched. **Stage invoice limit**
replaces just the proposed limit. Review, save and obtain
fresh sign-off locally. **Undo edits** resets all unsaved changes.

For a company with an adopted process, open **Change plans** and select
**Operating history**. Use **Record manual work** only when the owner confirms
the displayed revision and reviewer. Enter the team, dates in UTC, control and
a reference to the source. Keep personal data out of the report. A correction
for the same team supersedes only the overlapping days. **All owner reports**
keeps the earlier record. An owner report is a local statement without
independent verification.

In **Timeline**, choose a report date and **Inspect saved design**.
Compare two operating days to see which roles, paths and workflow links
changed between the designs referenced by the reports. If a day has no
report, its design remains unknown. See the [timeline guide](implementation/model-history.md#inspect-a-reported-design).

For example, record a March review with a 2% tolerance at the west office.
Create a plan to try 1% in April. In **Compare**, choose March 15 to see
the reported practice beside the proposed change. April remains unknown
until someone provides evidence. Dates on plans describe intent. Selecting
a plan does not change a company, deploy anything or confirm a rollout.
Counts cover distinct processes in this company across all plans. The
comparison shows one selected plan, with estimates separate from reports.

Use **Browse model** to expand an area and a process. Select a dependency to
see its uses in the selected scope. Broad searches keep branches collapsed.
Filtering to one process still lets you see where else its assets are used.

Search by process, objective,
capability or responsible role. Choose a result to see its target, the capability
it supports and who can act. Select a person or agent to open that exact step on
the process map. Return to **Company model** to resume the search.

When two companies use the same shared process, **Other versions of this process**
lets you switch between their targets. Each company keeps its own strategy.
Search for an app or skill in an imported collection to open its linked step.
In Northwind, try **Three-way matching** to find the matching rule or
**Invoice Exception Workbench** to find the human review. These links show
the proposed design. After saving two company goal revisions, choose
**Review history** to compare two saved revisions, including objectives,
targets and linked process designs. See [goal history](implementation/model-history.md#compare-company-goals).

A target represents an intention. Use operational evidence to assess results.
Earlier revisions require review before their assignments appear as current.

## Compare a proposed Dynamics 365 foundation

From **Manage companies**, assign the intended legal entity code. In **Company
design → Configuration**, choose Dynamics 365. Fill in the country, currency,
calendar and chart of accounts. Open **Core setup** to describe account
structures, financial dimensions, the company ledger, invoice matching and tolerances.
A shared chart of accounts can serve companies with different ledgers and currencies.
If two companies use the same legal entity code, save their environment IDs
in separate drafts first. Core setup compares the latest saved designs.
A shared or unknown environment blocks local review. Different environments
allow separate reviews but do not establish ERP readiness. If scope is unclear,
Business Core puts reuse recommendations on hold too.

After saving, open **Business Core → Potentially shared finance settings** when
available. Check which other legal entities in the same planned environment use
the same names for charts, calendars, dimensions or account structures. The
comparison uses the latest local designs when opened or saved. Confirm actual
record identities and dependencies in Finance before making changes.

In **Core setup → Reuse finance settings**, name and version the four definitions
to download a private JSON template. The file includes the chart, calendar,
dimensions and account structures exactly as entered. Review names for
sensitive information. Open it in the next company's Core setup, compare all
four values and choose **Apply four settings**. Review and save the local draft.
The recipient keeps its own entity, environment, ledger, currency, observations
and policies. Later edits are marked against the imported values. Matching names
alone cannot establish that two companies use the same records in Dynamics.

In **Business Core**, expand a process. For a service-verified workflow with
a retained authoring plan, select its sandbox in Connections and choose
**Check Studio version**. Composer reads the definition and state, compares
the definition to the stored plan and shows whether the service revision
changed. Check the linked blueprint version separately. For a company workflow,
**Progress** keeps the latest comparison locally, including checks made during
deployment review. Look for the time of the check under the process. A failed
connection leaves the previous dated result in place.

Under **Progress → Process workflows**, open **Shared workflow** to see
which process owners depend on the same Studio workflow in this company.
Composer matches current links by environment and workflow ID. A different
name does not make a separate deployment. If service-verified links disagree
on revision or state, or a verified link has a conflicting Studio check,
the shared workflow stops contributing to the published count. For example,
a draft and a published state conflict even if one revision is unavailable.
A missing detail alone does not contradict another link. Review
each affected process in **Business Core**. Other workflow links still
count independently. This comparison only reads saved evidence.

A missing workflow, a different definition, or a changed or unconfirmed state
or revision removes that link from the published count. Check access before
recreating anything. The comparison never updates a link, confirms ERP
readiness or proves the process ran. The detailed response stays in the
current view. If the plan or identity cannot be verified, open Studio for
a manual review.

Select **New company** to plan setup or **Existing company** to compare
settings. Enter the Power Platform environment ID or use **Check Studio
selection** to preview the current Studio target. Check its name, type and
ID before copying it into the draft. This lookup cannot establish that the
legal entity exists or that you have ERP permissions.

For an existing company, choose **Compare recorded settings**. Enter a dated
source and the settings you observed. Keep confidential data out of free text.
A difference blocks owner sign-off but you can save a draft. Missing values
stay unknown. A match means only that the two entries agree. Review records
are local and can become stale. Changing the target or copying an earlier
design into a draft clears its recorded settings.

This preview cannot discover, create or configure a Dynamics company. It
does not establish deployment readiness. Choose **Independent** for designs
without a Dynamics 365 mapping.

## What travels with a design

| Area | Available in this preview | Boundary |
| --- | --- | --- |
| Portfolio | Company copies, business areas, map, strategy, outcomes and agent responsibilities | Company identity is local. A legal entity code grants no access. |
| Company design | Acquisition, joint venture and professional services proposals, conflicts and local version history | No provisioning, configuration writes or ERP rollback. |
| Source documents | Review excerpts, roles and controls before saving a local draft. Multiple sources in the workbench are parsed independently. | Check complex tables and PDF reading order manually. Prose requires human interpretation. |
| Step assignments | Explanations, alternatives and local overrides by step and cadence | Private JSON report. Changing an assignment does not rewire a workflow. |
| Process kits | ZIP with prompts, checksums, evidence and modeled estimates. Built-in templates include a synthetic case. | Read the source excerpts before sharing. Rerun estimates with your own assumptions. |
| Business skills | Local attestation, four file formats, standalone recipe and skills-only plugin packaging | No tenant installation, publication or authenticated sign-off. |
| Copilot document interpretation | With workspace consent, a local agent host sends staged text to GitHub Copilot and proposes steps with source quotes. | Uses your Copilot entitlement. Check for extra or missing steps. Choose local extraction to keep the text on your device. |
| Studio workflow | Validate a design, create a review draft and separately confirm publication of a verified revision. | Publishing turns the workflow on. Check omitted actions and connections in Studio before use. |
| Studio process | Compare workflows and optional standalone agent references. Review and request one unpublished sandbox process draft. | Draft creation changes Studio. A [sandbox check with one workflow passed](https://github.com/seangalliher/blueprint-composer/issues/10). References do not create agents or install apps. |
| Teams rehearsal | Create a separate sandbox workflow and send one synthetic decision to your own account. Reopen the result after restart. | The Returns approval reached owner review. The catalog rejection returned a price discrepancy for revision. Tests may use Copilot credits. People still supply evidence and perform follow-up. |
| Guided invoice check | Create a manual sandbox workflow. With separate confirmation, activate it, check for a previous test note once and attempt to disable it. | Reads Finance and may use credits. Current checks contain no Teams or Finance write action. Confirm deactivation in Studio if interrupted. |
| Operations | Local observations tied to invoice revisions and before/after comparisons | User-supplied results and synthetic examples are not independently verified telemetry. |

## Before any connected test

Use the separate Studio connector with an authorized sandbox and the intended
work account. You can stop after validation before creating a draft. A successful
read does not establish permission to create workflows.

Read the [invoice guide](invoice-pilot.md) and [recovery notes](../app/windows/README.md).
Do not use production records for rehearsal. Do not infer activation, successful
execution or approval from an exported package or workflow link.

## Release verification

Setup records the version in `current/composer.install`. Multiple candidates
can have the same version. To identify a recent build, run this in PowerShell.

```powershell
Get-Content "$env:LOCALAPPDATA/ProcessBlueprintComposer/current/composer.build.json"
```

Open **Settings → Appearance** to choose System, Light or Dark. Pick Graphite
for a neutral canvas, Forest for a green canvas or Blueprint for the original
blue. **App colors** follows the canvas by default. Choose a fixed app palette
to change your diagram colors independently. For example, choose Graphite
under App colors and Blueprint under Diagram canvas to keep the classic
drawing on a neutral workspace. Settings are local to the browser profile
and independent of the company.
Use **Settings → Connections** for Copilot Studio. Existing connection links
still open this section directly.

In the Windows app, **Settings → Version → Copy build details** gives you a short
reference you can share when reporting a problem. The same version can have
several builds. Compare the commit, run ID and attempt before combining
test results. The reference cannot verify installer integrity. If the build
record is missing or inconsistent, check the original download.

For a GitHub Actions build, compare the repository, commit, run ID and attempt
with the candidate linked from [the release checklist](https://github.com/seangalliher/blueprint-composer/issues/21).
The same file ships beside the installer in the build artifact. Local builds
say `local`. Earlier builds may have only the version marker. Verification tags
under `checks/windows/` are for testing and do not announce a release. Check the installer against its accompanying
`SHA256SUMS.txt` with `Get-FileHash -Algorithm SHA256`. A matching hash checks file
integrity. The preview has no publisher signature.

A passing build does not constitute public release approval. The remaining
[release checks](https://github.com/seangalliher/blueprint-composer/issues/21)
include [three independent first-use sessions](implementation/first-use-check.md)
and verification of the eventual public download. The [accessibility audit](status.md)
covers automated NVDA announcements and keyboard navigation. Independent feedback
from people who use screen readers is still valuable.

### Maintainer download check

Run [Verify Windows release](../.github/workflows/release-check.yml) on main.
Enter the version without `v`, the main CI run ID and the lowercase installer
SHA-256 from the independent study record. Keep that digest separate from the
download. Use **rehearsal** before the Actions artifact expires. It installs
the study build on a clean Windows runner and checks portfolio startup, notices,
the optional connector and workspace preservation. It publishes nothing.

After timing, the offline study recorder compares the running copy's
**Copy build details** text with the selected candidate. Missing checks
and mismatches remain visible but do not count toward study totals.

The separate Windows upgrade rehearsal checks a company-specific process
against its shared source. With compatible installers it also checks a saved
workflow link, moves it to another step in a new revision, reopens the workspace
and restores the original mapping from backup. This uses synthetic references
on a disposable runner and requires no Studio connection.

Both modes audit the selected build's production npm dependencies for the
app and the optional Studio bridge before running Setup. A high or critical
advisory, mismatched lockfile or missing report stops verification. This check
also compares the selected Cargo.lock with the OSV-Scanner report. Missing
registry packages and Cargo advisories block verification. This checks
the locked Rust dependencies, including platform-specific packages. It
does not verify the bundled runtime binaries or redistribution rights.

Both modes run Edge checks before adding the optional connector. Keep
`cae92cb` for historical review only. Its dependency audit failed after the
original rehearsal. Use a newly rehearsed installer and run the
[study preflight](implementation/first-use-check.md) before each session.
The historical build uses its original Home and collection walkthroughs,
verified by SHA-256. The later return-to-company navigation and expanded
library scope controls are absent in that build. Other builds run the current
walkthroughs. A failed walkthrough never triggers a fallback.
Candidates starting at b025f2e run local setup with npm in offline mode. The
check compares installed packages with the candidate lockfile and exercises
setup details and the bundled Returns procedure. Older installers still use
the file import path. This test does not disconnect the runner from the network.
They save a regional invoice review, restart and check the reviewer and
measure, then test the Returns procedure and the Microsoft catalog through
the Studio handoff. They use isolated workspaces and check that the desktop
database stays unchanged. The catalog needs access to the pinned Microsoft
download. These automated results do not count as independent user sessions.

After a successful rehearsal, the Actions job summary includes draft
release notes with an installer check for that exact build. Review the
setup directions and links against the candidate. Confirm the digest
independently in #21. The draft does not create a release.

For 14 days, the successful rehearsal also offers a `draft-notes` artifact.
Match the version, candidate CI run and rehearsal attempt in its name.
Open `release-notes.md` in a text editor and check the source commit,
build attempt and installer digest against your review. Use the raw Markdown
for the release description to preserve the links and PowerShell block.
Keep the draft out of the three public assets.

Both checks read the setup guide and walkthrough at the reviewed commit.
They check the installer name, local walkthrough images and linked Alpha
guide sections. Rehearsal requires all generated review, build, source
and guide links. Public verification checks those inline Markdown links
when present. Keep the original labels and targets together when editing.
For bundled installations the clean Windows check compares LICENSE and
NOTICE against the reviewed commit. It regenerates the application and
native dependency notices from that commit's locked dependencies on the
disposable runner, then compares both complete files with the installation.
The runner needs registry access for this check. Local design stays offline.
Matching text establishes packaging consistency only. Maintainers still
review distribution rights, the separate Studio connector, the prose
and any other links.

If you include the generated PowerShell check, paste that block once
without editing it. Public verification compares the instructions as text
with the reviewed version and digest. It never runs commands from a release
description. Keep other file checksums in the attached checksum file.
The check also compares the installer asset digest when available and
always verifies the downloaded installer itself.

After release approval, use a tag named `v` followed by the version at that
same commit. Disclose that the installer is unsigned and attach the exact
installer, `SHA256SUMS.txt` and `composer.build.json` from the study artifact.
Run **public** to repeat the installation with anonymous GitHub downloads.
This mode checks the release metadata and tag before fetching those three files.
It needs the CI run metadata even after the artifact expires. Record the public
check in #21 before announcing the download. A rehearsal cannot satisfy this gate.

## Bringing a download into My library

Choose **Blueprint library → Blueprint Explorer** to browse the shared
designs in your browser. Choose **Download complete collection** in the
Explorer. Return to Composer to import the downloaded JSON file.

If Explorer offers **Download for review in Composer**, use it to review
individual designs first. Open `invoice-review.json` with **Import JSON**.
Under **Selected in Blueprint Explorer**, expand your picks to review their
responsibilities. All seven designs stay together when saved. The selection
only affects this preview. The checksum covers the entire download, while
Composer checks the enclosed public collection separately. If your version
doesn't recognize the file, download the complete collection instead.
`invoice-reference.json` is for reading only.

Without Composer, you can read the [invoice example](https://github.com/seangalliher/process-blueprints/tree/eb9edf92befe467cb487f37af87faeac62ed7a55/vendor-invoice-exceptions)
and save the JSON for later. Downloading a file never asks your browser to
open a local program. In Composer, choose **Blueprint library → Import JSON**
and select `blueprint.json` or `collection.json`. Check the source, scope, revision, steps, attribution,
outcome and full text. Compare SHA-256 with a trusted copy if available.
The file checksum includes whitespace. The separate lineage digest describes
the normalized pack. An unverified file can be a legitimate local edit.
Ask its author about unexpected differences before saving.

For the process alone, use blueprint.json. For all seven designs, choose
collection.json in the [Blueprint Explorer](https://composerblueprints.com/#explorer)
or use **Community → Vendor invoice exceptions**. Look for **Complete collection** on the row.
For the included starter or the exact [reviewed collection download](https://github.com/seangalliher/process-blueprints/blob/9dfc68cd9cb97967dc0123f5b775858324377ca1/vendor-invoice-exceptions/collection.json),
expand **Make it yours** to change the process
name, reviewer role and measure before saving. Choose **Update preview**
and check the human decision step. For example, a receipt for eight units
against an invoice for ten leaves two units to investigate. The invoice
investigator can explain the gap. A person decides what to do with the draft.
This preview does not update the supplier invoice. Use **Try a sample case**
to explore the discrepancy or **Go to save options** to jump to the owner field.

Select **Walk through this case** under the sample decision. Follow the
highlighted evidence, quantity rule, agent and reviewer on the blueprint.
The final checkpoint shows the measure you chose. These are design
checkpoints. A live process may stop early, branch or require other checks.
Return to the sample with **Return to case** or Escape.

The file checksum refers to the original download. Your local draft records
the parent collection and contributor credit separately. A newer or edited
file may be unrecognized. Review it before importing. To customize another
collection after import, choose **My library → Customize & export**.

Apply any preview edits, then open **Compare a library update**. Choose the
original collection you imported and a newer revision. Expand a changed
item to see its original value, your copy and the library proposal together.
For example, changing the app owner locally while a contributor renames the
app counts as separate edits. Two different replacements for the same skill
prompt conflict. Review dependencies even when edits affect different fields.

For compatible invoice copies, **Try an earlier receipt check** offers a
separate unpublished example. It starts when Receiving records a delivery.
Try a rejection, then review the retained reviewer, matching instructions,
app and measure. **Defer** and **Decline** save a preference for the current
design on this device. Reconsider either choice at any time. **Preview
separate draft** opens a new design for inspection. You can return to your
edits or confirm an independent import. This example uses the bundled change
only. It never applies a file you supplied for comparison.

**Check sample invoices** tests each file’s examples using the same local
quantity rule. Investigate unexpected results before adopting a revision.
This comparison leaves the download and local draft unchanged. It cannot
verify the publisher or run a proposed skill or workflow.

Company and app designs are previews. After reviewing, enter an owner role
and confirm to save an independent local draft. You can open the file,
review it and model offline without a Copilot account or host.

The experimental **Preview a Studio process** panel can request one
unpublished process draft in a sandbox after review. This uses workflows
already verified for the current blueprint. One invoice workflow with an inline review agent passed sandbox readback and local recovery. Standalone agent grouping has simulated coverage. See the [draft and recovery guide](user-guide.md) before
trying this with any connected environment.

For an invoice collection, open the saved process
under **Blueprint → Review access and deployment → Check Studio support**.
The optional check compares the selected sandbox's workflow, standalone
agent and process creation schemas with the reviewed service snapshot.
It sends no collection data. A match does not establish maker permissions,
connection access or eligibility to deploy the selected design. Open the
workflow separately to review deployment requirements. The app and managed
runtime remain design targets. The two skill designs travel as instructions.
For apps, managed runtime, skills and business skills the check looks for
explicit management names and create, install, deploy or publish operations.
When a recognized management tool describes its inputs, Composer shows
the number required and whether they include a definition or ID. For
example, a publish action that requires an ID may depend on an app you
already created. Check that prerequisite separately. A missing input
summary means the details could not be confirmed. An unfamiliar name may
also mean the service uses different terminology. Composer never invokes
these candidate operations. Closing the panel discards the check.

Use **Process details → Overview → Step assignments → Review step assignments**.
Expand a step and open **Design assistant**. Compare the suggested assignment,
review conditions and reference with your entries. For a model-assisted
method, supply your own case volume and price per case. Accept only the
changes you want. Undo before editing again or saving. These suggestions use
local rules and never consume credits.

Hosted generation is a separate action. It sends instructions, process
context and supplied document text through the selected host to its model
and may consume credits. Only submit authorized material. Importing and
reviewing a file gives no authority to run a model, publish a workflow,
grant permissions or write to an ERP. Each live action needs its own review.

### Plan a handoff

In Review step assignments, choose **Workflow + reusable agent** on an
eligible step. Optionally specify the read-only workflow the agent calls,
its revision, inputs and expected evidence. A failed lookup goes to human
review. Saving keeps the plan in the local assignment and JSON export.
It grants no access and creates no live Studio binding.

### Find the work behind an asset

In **Company model**, choose a company and use **People**, **AI agents**,
**Workflows**, **Apps** or **Skills** beside the process search. Each result
shows the process it belongs to. Choose a design dependency to open its
step on the map. A linked workflow opens the process workflow list. Use
**Processes** to return to objectives. Links describe the design and do
not establish that an asset has been deployed or run.

### Compare a proposed company

1. Choose a company with an assigned process. In **Company model → Change
   plans**, give the proposed company a name and select the processes to copy.
   Choose whether invoice tolerance and company policy should follow reviewed
   updates or start as local exceptions. Missing source values stay blank.
2. Choose **Create comparison**. The plan has its own ID and a separate ID
   for each selected process. The original company remains unchanged.
3. Choose **Customize** beside Invoice tolerance. If the parent has a 2%
   tolerance, enter 1% for a new venture. Compare the process owner, reviewer,
   agent tasks and targets. **Undo edits** restores the last saved values.
   **Save exceptions** stores a draft. **Reset** removes an exception.
4. Reopen the plan after the source changes. Review the previous, latest
   and proposed values. Check **Source revisions and estimates** even if
   no values differ. A change to the wider company structure or a different
   process in the same company can also trigger a review. A removed field
   needs its local exception reset. Record the reviewing owner and confirm
   the update. Local exceptions remain in place.
5. Record the owner review of the resulting design. Further edits clear it.
   **Discard plan** deletes the saved comparison after confirmation.

**Inspect invoice cases** shows the effect of an edit before you save.
For a 2% to 1% change, five of the thirteen synthetic cases switch routes.
Open a case to see the figures and the reason. The examples use a $100
order price and a separate $100 line limit. Try a decimal like 1.50%.
A changed source pauses the comparison until review. The simulation runs
locally without sign-in or credits. It cannot verify ERP permissions or
configure a workflow. Only the supplied-data invoice guide offers both
1% and 2% executable variants.

In **Company model → Business Core**, expand an adopted invoice process
to see its price rule. If a Dynamics company explicitly links the invoice
tolerance setting to that process, a conflicting, missing or ambiguous
percentage or an outdated step link blocks new Studio MCP workflow drafts.
Use a plain percentage such as 1%. Compare the fixed $100 line limit separately.
Select the correct shared variant before adoption. Changing a setting alone
does not alter an adopted workflow. Existing workflows remain available for
inspection.

### Collect feedback on an invoice change

From **Business Core**, expand a saved company invoice design. You can also open
the local process in **Overview**. Choose **Rehearse a $1.50 price difference**.
Use the supplied invoice workflow with a current 1% or 2% company tolerance
linked to the price decision. The simulation uses the adopted rule. A new
company setting alone leaves the workflow unchanged.

If a confirmation is lost, Composer checks local history. **Check saved feedback**
repeats only that lookup. If another review arrived, copy your notes before
reopening the company to compare decisions. If no review arrived, check the
design and save again.

1. With a 2% workflow, expect the buyer to check $101.50 against $100.
   Routine AP review is the simulated result. Enter a role, explain the
   mismatch and choose **Request a revision**. Save before leaving.
2. Have the owner review the proposed change. Save a 1% company requirement
   and use the local switch below if the draft is eligible.
3. Reopen the rehearsal and choose **Retest trial 1**. If several requests
   are open, choose one in **Open follow-ups** to preview the route with
   the loaded blueprint. The preview leaves the journal untouched. You can
   also expand a historical trial and choose **Retest this case**.
   The same expectation now matches. Record the decision. The original
   feedback stays with the original revision.

Compare the company target and the simulated workflow route in the saved
trial. A 1% workflow sends a $1.50 difference on $100 to the buyer even
when a 2% company policy would send it to Accounts payable. A reviewer
can correctly predict that buyer route. Accepting the result records the
reviewer's decision and leaves both rules unchanged. Check **Business Core**
before deployment. Each trial keeps the target in effect when you ran it.

Check **Progress** → **Local rehearsals** for open follow-ups by process.
An investigation or revision request stays visible even if a separate trial
passes. Retest the listed trial with its original expectation. Choosing
**Accept local result** on a matching retest resolves that branch only.

Before saving, compare the original and current simulated reviewers, company
limits and workflow limits. A result can meet the reviewer's expectation while
the workflow still differs from company policy. Expand **Compare versions and
original feedback** to see the design, process and blueprint revisions and
the original request. The saved retest keeps this comparison in local history
even after further edits. It provides no evidence of a connected run.
If you request another revision, the follow-up moves to the new trial.
The dashboard omits reviewer names and feedback text.

For a handoff, select **Review questions** before saving feedback. In the
saved trial, **Export review checklist** includes those standard questions,
the synthetic scenario and expected route. Use **Import expectation** to
preview either file in another company. **Use route and questions** fills
the local form. Review the questions, enter your own feedback and choose
a new action before saving. Imported questions cannot resolve a previous
trial. Use **Retest this case** for that.

For a trial with questions and an investigation or revision request, expand
**Share a feedback request**. The file includes those questions, both
review routes and the requested follow-up. The simulated reviewer can
reveal which tolerance was tested. No private notes, company names, prior
imports, approval or service evidence are included. Use **Import expectation**
to compare a shared request with this company's simulated route. **Attach
request for local review** keeps the request with a new trial. Enter a
local owner, feedback and decision before saving. Detaching keeps the
copied questions and expected reviewer available for editing.

**Export expectation only** shares the fixed scenario identifier and the
requested route. Importing it requires review. It never carries notes,
company identifiers or an acceptance. Local trials do not run Studio, verify
sandbox behavior or change an ERP setting.

### Align a saved workflow

For a saved, linked mismatch, expand **Review switch to 1%** or **Review
switch to 2%**. Check the steps and reasons, then save the local company
revision. Composer creates the shared example if missing. The local process
keeps its owner, reviewer, outcomes and step requirements. The new design
needs review. Reopen the process and validate again before deployment.
This switch is limited to the original, unmodified invoice examples without
a template, workflow links, Studio draft history or an existing adoption
of the other rule. No environment or external service changes.

Expand **Local checks at save** immediately after the switch. Composer compares
the two local rules using thirteen synthetic invoice lines. It also checks the
saved records for other companies using either shared invoice variant before
and after the change. Any unexpected difference rolls back the switch. A copy
that cannot compile is labeled unverified. The named peer comparison lasts for this save.

Use **Show saved rule checks** in the same process after reopening Composer.
Choose a switch and expand a line to compare the two expectations, recorded
routes and reasons. The saved report retains the input amounts, quantities,
suite version, revisions and aggregate peer counts. **Generated workflow checks**
replay the 13 lines against each revision’s compiled decision and branch output
locally. A mismatch stops the switch. Earlier reports have no such evidence.
This tests only the fixed invoice expressions, without executing an agent or
connecting to Studio. The report excludes other company
names. Open **Stopped switches** to see a failed local check separately
from successful switches. A route mismatch identifies the first failing
synthetic case and its expected route. An incomplete check means Composer
could not assess the generated rule. Both leave the original design in place.
Earlier builds did not preserve these failures. These checks cannot verify tenant settings, connected workflows,
customized rules or operating results.

This is a planning copy of selected fields. The original process map,
connectors, source evidence and operations stay in their existing workspace.
Ownership and tolerance here are descriptions. They cannot change the
ownership graph or apply a matching rule. Credits and minutes are estimates
for a normal case. Changing either updates the combined illustrative cost
using the dated rates under **Source revisions and estimates**.
A named review is self-reported. No access or deployment is authorized.

### Review company ownership and responsibilities

In **Company model**, choose **Company structure**. Search or select a
company in either Hierarchy or List. Drag a company onto its owner in
Hierarchy, or use **Add owner** and **Remove** with the keyboard. A new
single owner starts at 100%. Review the stake before saving. To model a
50/50 venture, set the first stake to 50% and add the other owner. A partner
reference points to the same venture. The directory counts each company once.

To separate work from ownership, select the venture and open **Work and
decisions**. Choose **Add service**, enter *Review supplier invoices* and
choose the parent as the responsible company. Choose **Add decision**, enter
*Approve exceptions* and keep the venture responsible. Save the structure.
Select the parent and open **Work and decisions** to see its work for other
companies. Follow the service link back to the venture to edit the assignment.

The default view includes the latest planned revision. **As of** shows the
relationships effective on the chosen day using today's company directory.
It does not reconstruct historical names or company existence. Save an
effective date at or after the latest revision. **Undo last save** is available
during this editing session and appends a correction. These records document the local design.
They grant no access and change no approvals, deployments or ERP records.

If two companies share a name, give each a distinct **Location or business
unit** in Manage companies. The directory uses the combined label and keeps
the underlying company ID stable. **Open company model** remembers the list
or hierarchy, search, date and scroll position when you return to Company
structure for that company in this session. Closing the directory directly
clears the saved position.

### Reuse processes across companies

In **Manage companies**, add a target company. You can leave its legal
entity blank. Open **Manage companies → Company templates** and choose
**Create a template**. Name the template, then mark each shared process
**Required**, **Optional** or **Skip**. Save up to 50 references together.
The template pins the shared process and workflow blueprint versions in
this workspace.

Choose the target company, select any optional processes and name an
independent reviewer. Expand **Review what’s included** to see roles, approval
steps, agent steps and linked collections. Matching collection definitions
appear once with every selected process that needs them. Each local process
keeps its own draft. Conflicting definitions of the same collection, broken
step links and circular dependencies block adoption. Review designs without
collection metadata manually. Check the shared owners before adding local drafts.
Expand **What if a dependency is unavailable?** under a linked collection.
Select **App** to see which workflows rely on it. In the manufacturing
example, the invoice workflow depends on the app. The agent and skills
can still be reviewed separately. Switch to **Company inputs** to see how
both paths depend on the same foundation. This exercise only reads the
design and leaves the selection unchanged.

A changed source or an already adopted process blocks the selected set.
Choose **Review shared changes** to compare the saved versions with current
shared designs. Expand **Companies using this template for this process**
to see which reviewers to involve. **Edited in both** counts steps touched
in both the shared design and a company draft since adoption. Two edits
to one step can be compatible. Check before merging them manually.
**Save revised copy** keeps the required and optional processes
together under a new name. Existing templates and company drafts stay intact.
If a blueprint was replaced or history is unavailable, select the designs
again in a new template.

### Move a process template to another workspace

In **Blueprint library → My library → Company templates**, choose a current
template and **Share template**. Enter public credit and a short change note.
Review every process and the complete JSON for confidential information,
including instructions, outcomes, and collection assets. Only download if
you have the rights to share it. Composer never uploads the file.

On the receiving computer, use the main **Blueprint library** file picker
or choose **Import template** in the same panel and select `company-template.json`. Review the declared credits and steps, choose
a unique local name and assign an owner role per design. Import creates a
template and shared drafts together. Choose a company separately to adopt
them. Existing companies, configuration, original evidence, workflow links
and review decisions stay in the source workspace.

To tie setup to the work it supports, open **Manage setup requirements**.
Choose a process and attach a requirements JSON file (up to 512 KB) saved
from **Business Core → Reuse process requirements**. Review the rationale
for private details. Each step must have a unique matching name and type,
with one link per setting. Save a named copy. To change a step that no
longer matches, remove that process's requirements in a copy, revise the
copy and attach corrected links. Previously adopted companies keep their
original template.

Each new industry example includes an operating unit requirement for
the purchasing request and a purchase order policy requirement for its
approval. After adoption, open **Company design → Business Core** and
expand the purchasing process. Choose **Reuse process requirements →
Review template links**. Check the suggested local steps, remap or skip
unmatched rows, then choose **Add reviewed links**. Save the draft
separately in Review. Business Core and the deployment review include uniquely matched
suggestions in setup order and flag unmatched steps. Suggested settings
stay unconfirmed until linked. A linked setting
still needs to be configured and checked in the target environment.

To bundle a financial foundation, choose **Include finance settings** on a
current template. Select a finance JSON file from **Core setup → Reuse
finance settings**, check all four values and save a named copy. Review the
names for private information before sharing. Use **Change linked finance
settings** to replace or remove the definitions in another copy.

Adopting the designs keeps a reference to their template. In a Dynamics 365
company with a matching legal entity, open **Company design → Core setup**.
Under **Finance from adopted templates**, choose **Compare** to see the
current chart of accounts, fiscal calendar, dimensions and account structures
alongside the proposed values. If templates disagree, Composer lists the fields in conflict.
Compare each set separately. **Apply four settings** changes only the local draft.
Review and save it separately. The company ledger, currency, environment
and verification evidence are excluded. No ERP changes run during import,
adoption or local editing. Independent companies can use the processes
without applying any finance settings.

Files must fit the portable JSON limits (2 MB, up to 50 distinct process
names) and contain only reusable public designs. A missing or restricted
member blocks the whole import. If the app loses contact, check My library
before trying again.

In **Blueprint library → Community**, search for manufacturing or wholesale
and choose **Preview template**. This opens the industry example without
saving anything. Find saved sets in **My library → Company templates**.
You can also use **Create a template → Try an industry example**.
Before adding the discrete manufacturing template, open **Can both plants finish on time?**
Each fictional assembly station needs 450 minutes. Shortening the shared
day from 480 to 360 minutes leaves each plant 90 minutes short. Move the
hours instead and the planner still needs to check the new start time,
even with enough total minutes. Compare an approved site exception with
an expired one. A denied read leaves capacity unknown. Repeat the baseline
scan to see both sites match again.

**Coverage and reuse** offers a separate shift file for this simulation.
It carries the shift pattern and required minutes only. Select another
site, preview the file and apply it to the simulation. Neither the industry
template nor the ERP changes. Recheck Finance, site and warehouse bindings,
inventory posting, costing, resource assignments and production policies
before any scheduling trial. The example assumes one day, one resource per
plant and no other jobs or overtime.

Choose an industry, then **Add industry example**. Each example connects a different
business need to [Source to pay](https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/source-to-pay-overview)
and [invoice matching](https://learn.microsoft.com/en-us/dynamics365/finance/accounts-payable/accounts-payable-invoice-matching).

| Example | Purchasing decision | Invoice rehearsal |
| --- | --- | --- |
| Discrete manufacturing | Compare components on the [production order](https://learn.microsoft.com/en-us/dynamics365/supply-chain/production-control/production-process-overview) with available stock. | Which assembly orders depend on the missing brake assemblies? |
| Process manufacturing | Check [formula quantities](https://learn.microsoft.com/en-us/dynamics365/supply-chain/production-control/formulas-versions) and released ingredients for a batch. | Do received flour sacks cover demand? Check lot and unit details separately from quality release. |
| Wholesale distribution | Check customer commitments against stock and [warehouse receipts](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/warehouse-management-overview). | How many cases of bearings can the warehouse promise? |

In the invoice lab, open **Sample records** and generate a small pack for a
starter above. Try one of these local exercises.

- **Discrete manufacturing · Matched**. Six components remain. Two are reserved
  for repairs and assembly needs five. Simulate a supply request. The missing
  unit stays outstanding and the reservation survives.
- **Process manufacturing · Matched**. The batch needs nine units. Two of ten
  are on hold. Simulate a quality release and check the available balance.
- **Wholesale distribution · Short receipt**. A customer needs ten units.
  Preview a separate purchase from the other company sharing the warehouse.
  Its stock cannot close the original order. Return to the original example.
  Receive the last two and compare the invoice and delivery gaps. Release
  the inspected stock to cover the commitment.

These use simple assumptions for one warehouse. They leave the original
pack and replay unchanged. They do not post transactions, perform quality
tests, reserve actual inventory or qualify a sandbox for deployment.

Each starter adds two shared designs and a reusable template to
your local workspace. Expand **Review what’s included**, select a target company and
enter a reviewer such as Factory controller. Add both local drafts together.

For discrete manufacturing, try these steps.

1. In **Production purchase approval**, follow a materials request from a planner
   to a buyer. An advisory agent summarizes evidence. Trace the purchasing manager’s
   approval and revision paths. The buyer retains the approved request reference.
2. In **Invoice exception triage**, compare a supplier invoice with an order and
   receipt. Review the linked workbench, agent and matching skills.

These are separate local designs. Passing an order reference between them, enforcing
approvals, creating ERP records and deploying Studio workflows require further setup.
The example creates no live connections. Choose the saved template for another company
to obtain independent copies.

Open a local process to see the template name and base revisions. Use
**Customize for company** to adjust the reviewer and local outcome. Each
adoption starts without live workflow links. Company configuration, local
evidence, access and Studio deployment require separate review. Saving a
template neither provisions a company in Dynamics 365 nor runs a workflow.

From **Process details → Overview**, open **Compare companies** and
choose **Compare designs side by side**. Compare the shared blueprint
with a local design or select two companies that adopted it. Check each
company’s starting revision first. Differences can reflect an older base,
a deliberate local choice, or both. The view compares owners, reviewers,
goals, measures, notes, step definitions and outgoing routes, including
a change to where an approval leads. Choose **Inspect on blueprint** under
a changed step. Switch between companies to follow the same step, even
if its name changed. Close the diagram to return to the comparison.
This view does not compare deployed systems
or prove that a control works. This view is read-only.

### Trace the Business Core

From a company process blueprint, select a step and choose **View implementation → Company settings for this step**.
For example, the invoice approval step suggests Payables controls and explains why approval should stay independent.
Check the prerequisite order, then choose **Return to step** to resume at the same point.
This reads the latest saved company design locally. It cannot verify that Dynamics 365 enforces a rule.
If the process changed, review the company design again before relying on the links.

In Company model, choose one local company and select **Business Core**.
Use **Setup for** to select a process and optionally a step. Start with the
listed settings whose prerequisites are clear. The checklist includes indirect
dependencies in order. Suggested settings come from the invoice example.
Linked settings come from the design. Expand **Steps without explicit links**
to see where the owner should check coverage. A blank list cannot establish
that a step requires no ERP setup. Choose **Show whole company** to restore
the full checklist. Changing this view leaves the company design unchanged.

With one step selected, **Link a core setting** starts a draft link for that
step and offers unused invoice suggestions first. Check the setting and
supply a reason before saving. Switching the filter leaves existing links
on their original steps. If every setting is taken, review those links or
choose another step.

Independent companies can keep their own configuration. For Dynamics 365,
use **Compare core settings** to specify the company and environment,
then enter proposed values and optional manual observations. A blank recorded
value means unknown. Select **Absent** only when the source confirms that
the setting is missing. A missing target still needs a design decision.

The ordered checklist surfaces differences and prerequisites. A matching
entry suggests possible reuse. It cannot establish an environment binding,
prove a policy is enforced, or authorize deployment. The processes below
the checklist are the company's review candidates.

Open a process and choose **Link a core setting**. Pick a step, choose
the required setting and explain why it matters. **What to check first**
shows the earliest unresolved prerequisites and one short path from each
to the selected setting. For example, if a company plans USD and reports
CAD, follow Accounting currency → Company ledger → Payables controls →
Invoice matching policy → Invoice tolerance policy. Once you resolve a
prerequisite, review the next one that appears.

From the checklist, expand **Linked steps** for direct links or **Indirect
requirements** to see which steps depend on a setting through other
requirements. These lists use your current step links, including unsaved
edits. Suggested dependencies stay separate until you map them. Save the
company design in **Review**.

### Inspect setup tables in a Finance sandbox

In the desktop app, connect to the intended Studio sandbox. In **Core setup**, expand **Check Finance tables in a sandbox**. Confirm the Finance URL separately in Power Platform admin center. Enter it, review the account and target, then select **Check setup tables**. One connected Finance connection owned by the signed-in account is required.

The panel lists six setup tables from connector metadata. It sends no proposal or company fields, reads no ERP rows and changes no settings. A listed table does not establish access to a particular record. Missing or incomplete metadata leaves availability unknown. The panel retains the timestamped result only while open in Core setup. Recheck after changing sessions.

### Review implementation progress

Select a company in **Company model → Implementation**. Expand a stage for its owner, required checks and next action. The Progress tab is also available inside the company design. Compare changes since the preceding saved version and review recent activity. Independent designs omit the Finance stages.

For a Dynamics 365 company, open **Delivery by platform → Company settings**.
The first check covers the most distinct processes among settings whose prerequisites
have matching local entries. Ties follow the setup plan. Select another setting to
trace its dependencies and affected owners. For example, two processes might need
the same chart of accounts before you can review their account structures.
Template suggestions count toward this estimate until reviewed. Check missing links
and confirm the values in Finance before reuse. When the company target is
valid, the review button opens the selected comparison in **Core setup**.
For a chart of accounts, use **Edit chart of accounts in Configuration** to
change the design, then **Back to setting comparison** to check the new value
against the evidence. **Back to affected processes** restores your selection.
Edits stay in the draft until saved. No Finance values are written.

Choose **Compare companies** from Progress or open Implementation without selecting a company. Search by company, owner, design type or environment and filter by status. Open a row to review that company's design. Close it to return to your filtered comparison. Refresh reads saved evidence locally. Counts show linked processes with a published workflow at the last check and do not measure current service availability.

A completed preflight counts shared references separately from company creation. A matching ledger check covers four values only. The workflow summary counts processes with a published, service-verified link for the current blueprint and applicable target. The saved status is historical. Recheck live status before rollout. Opening Progress reads only the local workspace.

### Review a change to an existing company

Open **Company model → Core setup** and update the plan, manual observations
or imported ledger. In **Review**, expand **Setup changes since** to compare
the draft with the last saved design. After saving, the comparison uses the
preceding revision. A change in the recorded evidence can appear even when
the planned value stayed the same. Check the source and date with the customer.
Removing a value leaves a gap. Marking it absent records an explicit finding.

Follow the dependency paths to identify steps to retest. Previous links remain
visible in this comparison when removed from the new design. Switching company
code, environment or implementation path starts a separate comparison. This
local review cannot detect unreported changes or update the sandbox.

### Compare completed Finance checks

In **Company model → Review**, expand the Finance check and choose **Compare
saved Finance checks**. This reads the local workspace without contacting
Studio. Results stay within the selected company, environment and legal entity
code. Expand a check to inspect the source host, run and design revision.
A planned currency change appears as **Design changed**. If the planned value
stays the same but the comparison changes, look for **Result changed**.
Review the underlying records before attributing a change to Finance.
A different host or a change from preflight to ledger starts a new comparison.
Earlier checks never satisfy the current revision.

### Check a proposed company before creation

Choose **New company**, save the draft and open **Review → Check a proposed company in Finance**. Review the sandbox and independently verify its Finance host. Validate, create a manual draft, then choose whether to activate it for one check. Running may use credits. Studio retains the workflow and run history.

The workflow searches for the exact proposed code in legal entities and ledgers, then checks the currency, fiscal calendar definition and chart by business key. It sends no address or legal name. A visible entity or ledger is a conflict. No visible row may reflect limited access. Confirm access, similar organization names and addresses separately. Reuse shared references only after reviewing their suitability. This preflight cannot authorize a write.

Completed checks are retained in the private workspace after confirmed deactivation. Reopen Review to see the last completed check for that company revision and its exact dependencies. A new version or changed mapping requires a fresh check. The result records the point in time and cannot certify current readiness.

### Compare a saved design against a sandbox ledger

Save an **Existing company** design with an environment ID. Open **Review → Compare an existing company with Finance**. The sandbox name must match the Finance hostname prefix. Independently confirm the URL before sending the company code, country, currency, calendar and chart to Studio. Use simple business keys only. Validation checks the connector fields and workflow definition without creating anything.

**Create comparison draft** adds a manual Studio workflow. **Activate, check once and disable** requests one run and subsequent deactivation. This can consume credits. Studio retains the workflow and run history. The two filtered Finance reads compare the selected legal entity and ledger. They do not modify ERP records. Download the private comparison before leaving Review. Missing, ambiguous or incomplete evidence cannot establish that a company is absent. Verify any uncertain operation and deactivation in Studio before starting another check.

### Prepare a legal entity for discovery

In **Company model → Business Core → Configuration**, enter company and ledger details. In **Core setup**, choose **New company**, specify the intended environment ID and select **Prepare legal entity**. Use the registered business address. Saved revisions retain these details locally. Shared finance templates exclude them.

In **Review**, save the draft and preview the private proposal. Download it only for an authorized read-only ERP MCP client. Use the included prompt to check the target, duplicate codes, legal entity fields and ledger references. A prompt alone cannot enforce permissions. Stop if the client cannot independently confirm the environment or references. The proposal is neither proof of readiness nor an instruction to provision a company.

### Compare a company after setup

If an administrator has created the company, keep the complete saved **New company**
proposal open in **Review**. Two options are available.

**Through Studio**. Expand **Check a proposed company in Finance** and choose
**After setup · compare the company and ledger**. The default preflight only
checks availability. Changing the check before validation resets the target
review. Confirm the matching sandbox and Finance hostname independently.
Validate, review the draft, then authorize a single run only if appropriate.
This uses the existing Studio Finance connector and can consume credits.
The workflow reads company and ledger fields. It omits the private profile.
Check that the workflow is disabled afterwards. The two kinds of checks
retain separate results, even on the same design. A comparison cannot
clear a company-code warning or establish who created the company.

**With local files**. Expand **Compare after setup**. Confirm the
Finance address belongs to the proposed environment. In an authorized
browser, open each generated read-only address and save the two JSON
responses. Supply the LegalEntities and Ledgers files, each at most 16 KiB.
The comparison expects the exact projected fields, one row per file and a
matching host and company code. If a response is empty or inaccessible,
check access and company scope with the administrator.

Compare the country, accounting currency, fiscal calendar and chart of
accounts with the saved proposal. Investigate any differences before
continuing. Confirm address details, financial dimensions, structures and
policies separately. The files stay in the browser. Composer rechecks the
saved proposal against the local workspace before displaying results.
Close the comparison to clear it.

This check cannot establish export authenticity, time of observation,
company creation or permission to deploy. It leaves the saved proposal,
preflight and connected check history unchanged.

### Browse the Company Model

Choose **Company model**, select a company, then toggle **Browse model**.
Expand a business area and process. Select a role, agent, workflow, app or
skill to see its uses in the selected company. Search narrows the list while
the usage list keeps the complete company scope. **Show on process map**
opens the relevant step. **Back to model** returns to the same item.

Select an agent or its accountable role under **Agent owner** to see who
owns the decision and when to involve a person. Expand **Design limits and
targets** for the planned authority, quality target and credit budget per
case. Each process keeps its own assignment. A changed revision requires
a fresh review. Check actual permissions and usage in the connected system.

The model follows saved references. Same-named agents in separate local
blueprints stay distinct. Studio links refer to the same workflow only when
both environment and workflow IDs match. A link alone cannot confirm runtime
activity or grant permissions.

## Try a control check offline

Add the vendor invoice exception collection to your library. On its process map,
select **Controls**, choose the AP approval step and select **Test controls**.
Try **Same note already exists**, then **Switch company**. The old receipt
stays with its original request. It cannot confirm a note in another company.
Try **One person holds both roles**. The AP clerk and AP owner have the same
user ID, so the workflow denies self-review. An unknown reviewer also stops
the request. Assigning another owner or changing the connector account
invalidates the evidence for the new request even when the roles stay the same.

Try **Connector timed out** and change the policy. You still need to find out
what happened to the original request before considering another attempt.
Use **Simulated ERP readback** to compare a prior note, a different company,
altered text or multiple records with one matching result. Even identical
wording on another request leaves the original outcome unknown. A matching
receipt confirms only the original simulated note. Changing company leaves
that confirmation in its original scope. This exercise cannot query the
ERP, retry the request, clear the invoice or release payment.

The examples use fixed synthetic data, including the policy and reviewer.
They do not validate a customized design, check real permissions, or send a
note to Finance. Close the example to return to the selected step.

## Finance sandbox registration

If Finance returns HTTP 503 during a check, confirm service availability at the Finance URL even when Power Platform shows the sandbox as ready. No company presence or absence can be inferred. A previously submitted change with an uncertain outcome requires reconciliation before further action.

Experimental. Tested against a simulated service only. Read-only checks work without the separate [sandbox creation permission](implementation/core-finance-alpha.md#experimental-sandbox-legal-entity-step). Leave that permission disabled for routine checks. Skip this section for
the SOP, catalog and Studio paths. The direct lookup creates no workflow.

Ask a Finance administrator to verify the [ERP MCP requirements](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/copilot/mcp/mcp-security)
and [delegated permission](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/copilot/mcp/mcp-foundry).
Use a dedicated single-tenant public client allowed in the sandbox, with
Dynamics ERP mcp.tools and device sign-in allowed by tenant policy.
Use a least-privileged read-only user. Leave this feature disabled if any
prerequisite is unavailable. Never put secrets or tokens in the file.

In the desktop app open **Settings → Connections → Dynamics 365 Finance → Set up a Finance sandbox**.
Enter the approved hostname, Power Platform environment ID, tenant and application IDs and an existing lookup company code. Review and confirm the sandbox before saving. This stores the mapping locally without signing in. A saved mapping does not verify access or grant deployment permissions. The app will not overwrite an existing file or create a mapping alongside existing write permits.

Alternatively, in the private Windows workspace create
`%LOCALAPPDATA%\ProcessBlueprintComposer\workspace\erp-mcp.json`.
Replace every placeholder. Confirm the Finance host and Power Platform
environment ID belong to the same sandbox. Composer relies on that mapping.
Supply an existing accessible company ID for the query context.

```json
{
  "tenantId": "<tenant GUID>",
  "clientId": "<application GUID>",
  "environment": "<environment GUID>",
  "sandbox": true,
  "host": "example.operations.dynamics.com",
  "companyId": "DAT"
}
```

**Windows development sandbox only.** The installer includes the Windows
protection helper. When testing from source on Windows, build it first with
`node windows/build-protection.mjs` from `app`. For an administrator-pinned test
registration, open **Settings → Connections → Dynamics 365 Finance** and
expand the sandbox mapping. Choose **Remember my next Finance sign-in**.
Windows protects the MSAL cache for this user on this PC, outside the
workspace. Composer tries to renew silently for the same account and
registration on subsequent reads and changes. Microsoft can still require
sign-in. Review the returned account and each operation as usual. If a
different account is needed, choose **Sign out and forget** first. This clears
local Finance credentials and pending grants. Studio sign-in is separate.
Other sandboxes and normal installations retain one-use Finance sign-in.

1. Save a New company design with a unique proposed code in Business Core.
2. On Review, expand the direct Finance lookup. Check the mapping and
   choose Sign in to Finance. Use your trusted Microsoft device sign-in page
   only for the code shown in the app for a request you initiated.
3. Verify the returned account. Choose Check to query LegalEntities for
   that one code. Finance can log the request. No results are saved by Composer.
4. Treat a visible code as a conflict. An empty result proves neither availability
   nor permission to provision. Confirm the lookup context and access using a
   known company before acting on an empty result. Finance may include a session
   identifier, internal record ID, links or empty-result guidance. Composer
   discards this metadata and checks the exact requested keys. Unsupported
   tools or response formats stop the check.

After setup, a saved Core Finance design with a complete proposed entity profile
and current dependencies also offers **Finance setup and comparison** in the company
model. Review the sandbox, sign in, verify the account and choose **Compare**.
This separate action uses two fixed ERP MCP reads against LegalEntities and
Ledgers. It checks the code on each row, country, accounting currency, fiscal
calendar and chart of accounts. The latest comparison flags, design scope,
sandbox mapping and time for this revision are stored locally. **View saved
comparison** reads local history without signing in. A failed refresh cannot
replace a historical result with a success. Check its timestamp. A match
does not establish who created the records or whether posting works.

Cancel or close the panel to discard the local session. It expires after five
minutes and is consumed by a single confirmed operation. Closing cannot recall a request
already sent. Remove the file to disable new connections. Protect workspace
backups that contain the mapping.
