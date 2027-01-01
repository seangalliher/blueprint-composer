# Company Composer for Windows

Public Alpha candidate · Windows x64 · Apache 2.0

Start with the [invoice walkthrough](../../docs/first-blueprint.md) to see
how a reviewer and an agent can work together. You can save and reopen a
draft without connecting to Microsoft services.

[Capabilities, limitations and a local walkthrough](../../docs/alpha-preview.md).
The preview installer is unsigned. Check the build's SHA-256 before use. Follow your
organization's software policies.

For a published build, open PowerShell in the download folder. For Alpha 34
run this command, changing the version in the filename for other builds.

```powershell
Get-FileHash -LiteralPath '.\ProcessBlueprintComposer-0.1.0-alpha.34-win-x64.exe' -Algorithm SHA256 | Format-List Hash
```

Compare all 64 characters with the installer SHA-256 for the **same build**
in the [release review](https://github.com/seangalliher/blueprint-composer/issues/21).
Letter case does not matter. If the value differs or you cannot identify
the reviewed build, stop before running Setup. Matching bytes do not
establish publisher identity.

Run Setup as your normal Windows user on Windows x64 with WebView2 installed.
The current build includes Node.js and the packages for local design. Leave
**Include Copilot Studio for sandbox testing** unchecked for offline setup.
After launch, choose **Start with a procedure → Try a short returns procedure**.
In **Blueprint library**, choose **Load Microsoft catalog** to download the verified November 2026 workbook from Microsoft. Composer searches that local copy on later visits without downloading it again. Search by process, scenario or ID. Use **Review process** to explore the reference and tailor suggested steps. A matching community design is a separate implementation. A catalog match alone does not verify a deployment. Choose **Collections** or **Company templates** to hide process references.

The first catalog download, Studio connector and cloud features need internet access.

For the optional read-only company lookup, see
[Finance sandbox registration](../../docs/alpha-preview.md#finance-sandbox-registration).
Setup does not register or authorize an ERP client.

To test in a sandbox, select the optional connector during setup.
Setup downloads [Microsoft's Studio connector](https://www.npmjs.com/package/@microsoft/copilot-studio-mcp)
separately from npm. Composer's Apache license does not cover it. Check the
[Studio access requirements](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/copilot-studio-mcp-configure)
with your administrator before using a sandbox.
Setup preselects Studio on upgrade if the connector is already installed.
If the connector download fails, close Setup to keep your existing installation.
Retry with network access to the npm registry. Clearing the checkbox replaces
Studio support with a local-only installation after you confirm removal.
The interactive confirmation defaults to keeping the connector. To add it
later, close Composer and rerun Setup with the box checked. Back up
your workspace before reinstalling. For unattended tests, `/quiet-local`
omits the connector, even on upgrade, and `/quiet` includes it. Neither prompts
or starts the app. Setting `NPM_CONFIG_OFFLINE=true` prevents the optional
download. Setup uses a fresh cache and leaves the previous installation in
place if the download fails.

To identify a Windows build, open **Settings → Version → Copy build details**. The copy
includes the version and, for official GitHub builds, the commit, run and attempt.
It excludes the workspace and account. Compare the installer checksum separately.

Upgrading from Blueprint Composer or Process Blueprint Composer keeps your workspace and Studio preferences.
The installer filename and local folder still use `ProcessBlueprintComposer`.
Setup replaces the old Start entry only if it points to this installation. If
Setup reports a conflict, check the shortcut target before renaming it.

Open **Company Composer** from Start. On your first visit, choose
**Try the invoice example** for a guided case, **Browse blueprints** to adapt a template, **Start with a procedure** to use
your own document or **Explore Northwind** for a sample tour. You can also
browse the Dynamics 365 catalog. You can design locally without signing in.

Composer opens on **Home**. Open or create a local company, take a tour, or
start from a procedure, catalog or blueprint. Open a company to see its tree, model and selection together. Use **Home** at the upper left to return.
Search by company, legal entity, area, process or owner to jump into a
company model. **Last viewed** opens the latest saved design for the
company process you last visited, even after restarting. **Forget** clears
the shortcut in this workspace. Start an empty model with your
procedure, the catalog or **Blueprint Library** in the explorer footer.

Open **Enterprise structure** from the Home sidebar. Search by company name or legal entity code and select a company to preview it. The tree keeps its owner visible. The selected card comes into view in both Hierarchy and List. Selecting the same name again brings the card back after you scroll away.
Use **Open company**, double-click or press Enter to make it the root of the explorer.
**Up to enterprise** returns to the hierarchy with that company selected.
Enterprise goals and company goals are saved separately in your local workspace.

* Expand **Business processes** to browse business areas. Each business area occupies one floor.
  Each business process occupies one room. Select a floor label to isolate that area or the company name in
  the tree to return. Select a process to inspect its blueprint.
* **Process handoffs** records what one process passes to another.
  An arrow shows a proposed handoff. An undirected line shows that two
  processes use the same object. Neither starts work.
* Select a process with an outgoing handoff in the full model and choose
  **Rehearse handoffs**. Play or step through its proposed route. Pause
  to inspect the current process in Hierarchy or 3D. This uses local design
  records and never runs a workflow. Open a blueprint to pause the route.
  **Back to model** restores the paused rehearsal if the design still matches.
* Expand **People and agents** or **Workflows, apps and skills** to find
  an object directly. Select an entry to see its process uses. Named responsibilities
  describe roles. Agent steps describe the design. Neither is a headcount.
* **X-Ray** narrows the visible rooms to processes using a particular kind
  of object. Choose **All processes** to clear it. A workflow link alone
  does not prove a deployment.
* Use **Hierarchy** for a flat process map or **3D Explorer** for the
  interactive model. Choose **Open blueprint** and **Back to model** to
  return to the selected process.

For the map across companies choose **Process map**. Map, Cards and List
show the same processes. Filter by company and business area, select a
process and choose **Open blueprint** to fill the window with the drawing.
Select a step to see its details and follow a branch. Press Escape to dismiss
the details. Use the title to switch processes or **Process map** to return
to the map. Swimlanes show one row
per responsible role. Use Flow for Stages, All steps and List. Choose
**Process details** for context or **Edit diagram** to make changes.
Open any process to inspect its blueprint, workflows, agents and outcomes.

From **Process map**, search by company, business area, process, role or step.
Choose a step and **View implementation** to inspect process-level workflow
links. **Return to step** restores the selection. **Hide areas** widens the map.
Use **More layers** to highlight controls, estimated credit and human time
on the normal path, or missing roles and sources. Estimates use default
assumptions. They do not establish actual spending or deployment status.

On the invoice exception blueprint, choose **Compare** to replay the same
case across manual, assisted and prevention designs. Scrub through the
steps or change staffing and cost assumptions. The assisted design is
the source revision. The manual handoff is illustrative. A process owner
can review and promote prevention as a local draft on an unshared design.
To undo it before other edits, choose Assisted and confirm the restoration.
This creates a new revision. The simulation does not deploy a workflow.

Choose **Strategy** from the map or Design Studio. Set an objective, a numeric
target in the process KPI units and a review period. Select a step to assign
its human owner. Agent assignments also record authority, a per-case credit
budget, quality and escalation. Blank budgets are unknown. Zero is explicit.
**Show on map** locates the selected step. Review differing sibling targets
before adoption. Plans are local, separate from permissions and billing.

Choose **Explore Northwind** or **Help & tours → Start tour**. Follow the
highlighted controls through Source to pay and Vendor invoice exceptions.
Pause and resume within this visit. Exit sample to return to local work.
Try clearing the existing note checkbox to see how a short receipt changes
the decision. Create a sample workflow or explore another area at any time.
Northwind exists in memory. Reloading or exiting discards sample edits.
Use **Exit sample** to return to your local portfolio.

Use **New process** to start from an existing blueprint. Choose **Blueprint
library → Start with a procedure** to upload a numbered procedure.
Saving a procedure creates a local draft. You can stop there. To test in
Studio, use synthetic data and a sandbox where you have permission. Choose
the rehearsal that matches what you want to learn.

- **Test a human decision in Teams.** Follow the
  [Returns procedure or supplier invoice walkthrough](../../docs/alpha-preview.md#two-starting-points).
  After validation, **Check Teams approval** checks a separate definition
  without sending a card. Creating the draft and running a test require
  further confirmation. The test sends one private card to your own account.
  It uses sample text and does not access Finance.
- **Check an existing invoice note in Finance.** The
  [guided Finance check](../../docs/invoice-pilot.md#connected-pilot--read-only-finance-check)
  reads Finance and stops after checking for the test note. Newly generated
  checks use one Finance connection and have no Teams or write action.
  Older drafts can include a supervised write path. Inspect them separately.

Connected tests need existing permissions and connections and may use credits.
Keep Composer running until the result confirms deactivation. If interrupted,
check the named workflow in Studio before repeating any cloud action.

## Edit a diagram

Select People, Agents, Apps or Workflows to highlight proposed participants.
Counts show matching steps. App designs appear at their mapped approval.
Workflow links are versioned separately. Nothing in the diagram runs a workflow.

Choose **Edit diagram** on a saved process. Switch between Swimlanes and Flow
without leaving the draft. Each view remembers its zoom. Double-click a step
in Swimlanes or select it and press F2 to rename it. Enter applies the name
and Escape cancels. Select a step to see its full name. Close the inspector
to reclaim the canvas. After a refresh in the same tab, reopen the same
revision and choose Restore to recover unsaved edits. Save before quitting.

Drag tasks to another row or type a
responsible role. Inspect a branch, edit its label, or insert a rule, read or
agent step using a source that supports it. Save revision creates a local draft
for all processes sharing that blueprint. For company-specific changes, adopt
the process for the company first. Northwind edits last only for this visit.
Library previews are read-only until imported.

## Vendor invoice collection

Open Blueprint library → Community → Vendor invoice exceptions. Try the
app preview, review the collection and add it to your library. Choose
My library → Customize & export to change the reviewer, app name, evidence
source or matching prompt. Apply changes before saving or downloading.
Import the JSON into another workspace to reuse all seven designs.
No ERP connection is needed for the preview. This does not deploy an app.

## Desktop Alpha

The Start shortcut opens the installed Tauri window with WebView2. The local
service uses port 48173. Use a trusted single-user machine. Microsoft sign-in
opens in the system browser. Return to the app after selecting your account.

To stay signed in on a private PC, close Composer. From Windows Start,
open **Composer Studio sign-in** and choose **Yes**. Composer opens with
the preference enabled. Check the account and sandbox in Connections.
If Microsoft asks, sign in there. The connector may restore an existing
sign-in from another client under your Windows account. The preference
survives upgrades. Microsoft may still ask you to authenticate again.

To forget a saved account, choose **Disconnect** in Connections while
remembering is enabled. This affects other clients using the same cache.
Then close Composer, reopen **Composer Studio sign-in** and choose **No**.
Turning off the preference or uninstalling Composer alone leaves Microsoft's
encrypted cache in place. If the connector cannot save credentials, the
current session can still work.

If Edge opens a personal profile, pause before signing in. Right-click the
Microsoft sign-in tab, choose **Move tab to**, and select the work profile
for the sandbox. If that option is unavailable, cancel sign-in and start
again with the intended profile. Never send anyone the sign-in URL.

Check the account above the sandbox picker. If it is wrong, select
**Switch account** before entering invoice information. Changing either
the account or sandbox clears the legal entity, invoice and purchase
order. Composer checks the sign-in associated with the list again at
selection. If that sign-in changed, reconnect and pick the sandbox again.
An incomplete list can omit a sandbox. Check Connections or select
**Reload sandboxes** if no sandboxes appeared.
Back in Composer, check **Signed in as**, select the intended sandbox by
name and ID, and verify the Finance host and legal entity before creating a draft.
The guide excludes shared defaults and sandboxes reporting no maker access.
If Studio does not report maker access, verify the role separately.
If the wrong account has already connected, use **Switch account** and
validate again. A successful connection alone does not prove maker rights.

If the window fails to start, the launcher offers a browser fallback.
Run Composer.exe with /browser to use that fallback directly.

Close Composer before installing updates. Setup preserves the folder
`%LOCALAPPDATA%\ProcessBlueprintComposer\workspace`. Reopening after an
interrupted guided cloud change requires checking Studio before retrying.
Close the browser fallback from its notification area icon. Uninstall from
Installed Apps. Build Setup using Rust stable, MSVC, Windows SDK, Node 24
and PowerShell 7.

The Windows build reads the release version from the compiled Tauri shell.
Update the composer-desktop version in Cargo.toml and its lockfile together.
The installer includes RUST-NOTICES.txt for the Windows dependency set and
THIRD-PARTY-NOTICES.txt for application dependencies. Review the inventory
and the actual dependency terms before promoting a public release.

### Rehearsing an upgrade and restore

Run **Windows upgrade and recovery** from Actions on main. Supply the CI run
ID and independently checked lowercase installer SHA-256 for each of two
different builds. For two builds of the same Alpha, both must have verified
Actions records and the candidate must descend from the earlier commit.
The test compares the installed build record with each artifact so a skipped
update cannot pass on the version label alone. Downgrades, identical commits
and unrelated branches are rejected. Use successful pushes to main from this repository
while both Windows artifacts are still available (seven days). Download
each installer from its CI run and use `Get-FileHash -Algorithm SHA256`
to compare the file against the reviewed checksum before dispatch.
Two older Alpha 33 installers have different version stamps on Setup and the
desktop executable. The test accepts their exact hashes only as baselines.
Use run 51255196859 for the price comparison build or 51253991917 for the
earlier build. Keep the normal version check for every new candidate.

The hosted Windows runner installs the older build with the connector,
opens the portfolio, imports a synthetic invoice procedure and adopts it
for a new company. It edits the owner, closes the API and copies the whole
workspace. Setup must leave every workspace file byte-identical. The test
opens the newer desktop, compares both process designs, evidence and
company records, then renames the test company. After moving that workspace
aside it restores the original backup and repeats the launch, data and
SQLite checks. The workflow does not sign in or connect to Studio.

On that disposable runner the test then opens the registered removal
command twice. It cancels first, then confirms removal and checks that
the runtime, registration and shortcuts are gone. Workspace files must
stay byte-identical. It reinstalls the same candidate, checks that Setup
did not opt in to remembered sign-in and reopens the saved designs.

For manual recovery, close Composer and its browser fallback. Copy the whole
workspace to a private folder before upgrading. Keep the backup untouched.
To restore, close Composer, move the current workspace aside and copy the
backup back to the workspace location. Reopen and check the portfolio and
processes. A workspace restore cannot reverse changes made in Studio.

### Checking a tagged candidate

After a commit passes CI on main, create a lightweight verification tag named
`checks/windows/<desktop-version>/<positive-sequence>` at that exact commit.
Choose a new sequence for each candidate. Never move an existing tag.
The tag triggers the same read-only CI workflow as main. Compare the tag
target with the checkout SHA and the installed `composer.build.json`. The
Windows job also checks the unsigned status and the copy beside the installer.
A matching record is useful for support, but cannot prove publisher identity.
Keep the checksum for the exact tagged artifact. Rebuilding the same commit
can change the installer bytes. No release or public download is created.

This is Sean Galliher’s independent open-source project. Microsoft does not
publish or support this application. Report issues without credentials,
business data or screenshots containing sensitive information.

On Home, filter the enterprise to one company or save a named group of companies. Groups can overlap. The selection follows you back to Home during the session. Restarting restores the enterprise view and keeps your saved groups. These filters do not restrict access.

Run the two Finance walkthroughs from the built app directory with `node windows/home-smoke.mjs --starter --screens` and `node windows/home-smoke.mjs --finance`. The first starts in the blueprint library and inspects the resulting model and progress. The second chooses individual paths and checks that a saved ledger setting reopens after reload. Each uses a disposable workspace and makes no Finance or Studio calls.
