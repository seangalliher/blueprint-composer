# Create a company blueprint from Dynamics 365

Roadmap proposal [#136](https://github.com/seangalliher/blueprint-composer/issues/136). The first local slice reads two Finance exports, downloads and reopens private snapshots, compares same-source values and copies selected fields into a draft. See [the user guide](../user-guide.md) and [AD-0082](../architecture/decisions/AD-0082-company-snapshot.md). The local `composer.finance.coverage.v1` profile uses the exact field lists from the two query builders. It identifies projection, key, scope and paging errors without returning source text. Only an explicit denial code is described as a reported permission failure. No visible rows leaves the cause unknown. An optional UTC cutoff compares private import dates only. The optional **Require recent Finance reads** check applies to both projections in both snapshots. Open **Record legal entity source details** and **Record ledger source details** after selecting the files. Enter each UTC read date and indicate whether you used the displayed query unchanged. Extra filters block capture. A cutoff also rejects unknown dates, unknown filters and older reads. The private v2 file stores only the coverage profile, declarations, source binding, import time and four settings. Private v1 snapshots remain readable with unknown source coverage. Neither version proves origin, filter completeness or effective dates. Replacing a file clears its declarations. **Clear Finance exports** cancels pending results and clears the pair. [Finance variants](../architecture/decisions/AD-0087-finance-variants.md) support private retention, local questions, reference mapping, exclusion and pending owner decisions. A separate portable format drops every setting value. Its 24-digit hexadecimal revision tokens are independent of company identifiers. Impact is limited to explicit draft requirements and previously saved Finance matches. [Version two files](../architecture/decisions/AD-0095-finance-contract.md) include a checked Company ledger or Invoice review dependency graph and controlled reasons for exclusions. The graph describes local prerequisites only. It cannot confirm live setup or coverage beyond the Finance checklist. The broader capabilities below are planned. They do not change the Alpha launch criteria.

A consultant wants to reuse the production setup of a working plant. A finance lead wants to know which subsidiaries differ from the group standard and why. Both need the same starting point, a dated account of how one company was configured and which parts Composer could actually inspect.

[Company and enterprise history](model-history.md) uses these dated observations alongside design and deployment records.

## Review a target company

Check each legal entity or ledger setting against the current draft. Valid answers update the proposed values and remaining prerequisites immediately. Missing answers and unexplained exclusions block copying. An excluded setting keeps its local value. Review the target environment and company separately. The checklist under **Save as a new variant** belongs to the next file. Open that file to use its checklist.

### Check localization and Finance release

Under **Save as a new variant**, optionally declare the country and exact
three-part release the rules were designed for. Both appear in the file.
Leave both blank to create a v2 file with unknown compatibility. The v3
format requires both. A newer release is outside an exact match until
someone reviews it. The declaration is not proof of suitability.

Before copying constrained settings or applying a parent revision, compare
the proposed country with the country and release you observe in the target.
A mismatch or incomplete check blocks the action. If an update omits the
declaration, the existing requirement stays in force. Only the requirement
travels to the next revision. Recheck local features and statutory requirements
separately. Composer does not read the live release during this check.

## Preview a scoped Data management package

Choose **Data management package · CSV preview** in the existing Dynamics 365
company importer. Enter the source Finance host and company, choose a ZIP,
record the UTC export date and confirm the source. Choose **Review Finance
package**. Inspect the four settings before copying any into the local draft.
The package stays in the browser. Clear the package to interrupt a read or
discard the preview. A private download retains the declared host, company,
date, settings, profile and import timestamp. Keep that download private.

Microsoft documents the [package layout](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/data-entities-data-packages).
The following restrictions belong to Composer's synthetic test profile
`composer.finance.dmf.csv.v1`. Native tenant exports have not been qualified.

- Flat ZIP up to 512 KiB, stored or deflated files up to 128 KiB each.
  Use standard local sizes and checksums, no spanning, encryption, archive
  comment, data descriptors or ZIP64. Text is UTF-8 or BOM-marked UTF-16LE.
- PackageHeader.xml with DefinitionGroup version 1 or 2 and Manifest.xml
  with exactly two named entities and one-to-one column mappings.
  No transformations, additional columns or query filters. Unsupported
  metadata or different mappings require a separately reviewed profile.
- Legal entities CSV with LegalEntityId and AddressCountryRegionISOCode.
- Ledger CSV with LegalEntityId, Name, AccountingCurrency, FiscalCalendar
  and ChartOfAccounts. The ledger name is discarded.
- Each file needs a comma-separated header and one matching company row.
  Simple quoted fields and doubled quotes are supported. No multiline cells.
  The [synthetic fixture](../../app/windows/finance-package-check.mjs) builds
  both the valid package and incompatible examples in memory.

A company key match cannot prove the source environment or completeness.
The export date and host are supplied by the reviewer. The date cutoff uses
that declaration. If your package differs, use the paired Finance query
exports. No export job, connected read, deployment or posting is performed.

## Clear a local capture

**Clear Finance exports** stops pending readers and clears the two files,
their declarations and any preview. The host and company code stay in the
form so you can repeat the same queries. Close **Start from an existing
Dynamics 365 company** to discard that form too. Neither action removes
previous downloads or changes settings you already copied into a draft.

The installed company walkthrough uses invented values. It interrupts both
reads, repeats the capture, and compares private downloads after removing
the import timestamp. During this flow it checks requests, browser storage,
browser and server output and portable rules for test markers. This check
covers the local paired import only. Treat every private download as
sensitive, including when the two files compare identically.

## Compare dimension references privately

After selecting both exports, open **Record financial dimension references**.
For each link you reviewed in the source company, enter the account structure
and financial dimension names. Use the UTC date on which you checked them.
For example, Expenses → Department and Sales → Department are separate links.
Leave this step empty if you have no evidence. Never enter dimension values.

A private v3 snapshot carries up to 20 of these links. Replacing either
export clears the list. A required source date also applies to these links.
Open **Reported dimension references** to compare snapshots from the same
host, company and chart. Names must match exactly. An unlisted link is
unknown. Even identical names cannot establish active assignments or
equivalent rules. These links stay out of draft settings and variants.

## What the consultant does

1. In **Company Model → New → From Dynamics 365**, choose an environment and legal entity, or import a local export. Confirm both the environment and company in a persistent header. Allow a standalone company model to gain this binding later.
2. Select **Finance foundation**, **Discrete manufacturing** or individual areas. Preview scope, required access, shared dependencies, likely effort and exclusions. Show which sites, periods and fields will be inspected. Ask before expanding scope.
3. **Review current setup** opens a navigable company tree. Show a summary such as “18 verified, 3 need review, 2 unavailable” with counts by component and a separate field coverage report. Every count opens its evidence. A sample number is never an actual readiness score.
4. **Create blueprint** starts a private draft. Suggest reusable rules, ask for replacements for local identifiers, flag gaps and require a business owner to accept design intent. Group decisions by business area and support undo. Show an example of the resulting design before saving.
5. **Use for another company** collects target bindings, localization and policy exceptions. Preview existing, missing, incompatible and shared setup in dependency order. Link affected catalog processes, people, agents, apps, skills and workflows only where supported by a declared dependency or owner confirmation.
6. **Compare** works independently of creating or deploying a company. Start from an existing company, a blueprint revision or a prior snapshot. Filter by business area, owner, severity and process. Select a change to see the original evidence, business consequence, proposed response and history.
7. **Monitor** starts with an explicit refresh. Later allow opt-in scheduled scans with expiring permissions, visible last success, missed checks, retention, deduplicated alerts and a pause control. Explain when a local client must be running. No background access by default.

## Product boundary and Microsoft evidence

| Existing capability | Design implication |
| --- | --- |
| [Configuration projects](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/configuration-data-projects) and [copy between legal entities](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/copy-configuration) move selected configuration. | Reuse supported exports. Keep the capture free of copy and import operations. Add business intent, dependencies, version history and comparison in Composer. |
| [Configuration templates](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/configuration-data-templates) carry processing order. [Configuration keys](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/data-entities) affect availability. | Preserve units, levels and sequences as hints. Verify the actual fields and dependencies for each build, localization, feature set and extension. |
| [Cross-company sharing](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/sysadmin/srs-overview) can associate data across legal entities. | Model global definitions, shared policy references and company-specific assignments separately. Matching text alone cannot establish a shared object. |
| [ERP MCP](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/copilot/copilot-mcp) supports data operations. [Package API](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/data-management-api) provides export job status. | Prefer narrow reads for individual checks and explicit exports for bulk. Validate each adapter independently. A tool listing cannot prove a readable field or complete snapshot. |
| [Production prerequisites](https://learn.microsoft.com/en-us/dynamics365/supply-chain/production-control/production-set-up-requirements) span finance, inventory, products and resource scheduling. | Separate configuration readiness from proof that an order can be scheduled, costed and posted. |
| [Database logging](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/sysadmin/configure-manage-database-log) can capture selected changes when configured. | Two snapshots establish a difference. Only link actor or change time with authorized corroborating evidence. Never enable logging for capture. |

## Delivery sequence

### 1. Capture [#137](https://github.com/seangalliher/blueprint-composer/issues/137)

Start with the two strict projections in [AD-0080](../architecture/decisions/AD-0080-proposal-comparison.md). Reuse finance-discovery.ts for target context, ledger-evidence.ts for constrained parsing and proposal-comparison.ts for existing comparisons. Add a separate capture path that requires no prior proposal. Preserve current receipts. The first test loads a synthetic legal entity and ledger, matches one company and host and offers country, accounting currency, fiscal calendar and chart of accounts as design candidates. These four values cannot establish a complete Finance configuration.

Define a versioned adapter registry. For each component record its business area, source entity and field allowlist, company and site filters, natural key, units, locale rules, required access, reference targets, prerequisites, effective dates, sensitivity, supported versions, comparison rules and independent read, plan, apply and verify capabilities. Ship only validated mappings. Surface custom entities as unsupported until reviewed. Use explicit manual attestations with owner and expiry where necessary.

| Record | Required information |
| --- | --- |
| Capture | Immutable ID, private source binding, start/end in UTC, effective date, product build, profile and adapter versions, selection, completeness per projection, row counts and private digest |
| Component | Stable semantic key, scope, typed normalized values, evidence references, effective period, dependencies and verification status |
| Blueprint revision | Parent revision, portable component IDs, fixed values, input constraints, exclusions, required references, process links and rationale |
| Company baseline | Approved revision, pinned target bindings, effective local overrides, owner, approval time, expiry and independent last verified observation |
| Finding | Stable target/component/field identity, expected and observed values, first and last seen, confidence, impact, action, reviewer and resolution evidence |

Bound sizes, entries, decompression and parsing. Reject unsafe paths, malformed packages, unexpected columns and mixed environments. Pin queries to the approved target. Verify pages, counts, uniqueness and filters. Invalidate incomplete reads on permission or company changes. Retry transient page reads within limits. Recheck changed dependencies if reads span a moving source. Never promise a transactionally consistent point in time without source support. Preserve the last complete result alongside a failed refresh.

Keep raw files out of the workspace by default. Store minimum private observations locally with access, retention and purge controls. Exclude transactions, balances, customer and vendor records, people, bank details, credentials, free text, attachments, source URLs and runtime identifiers from portable content. No raw data in prompts, telemetry, public fixtures or Git. Treat imported material as data only. An optional agent may explain evidence or propose mappings. Deterministic code performs comparisons and an owner approves each promotion.

### 2. Generalize [#138](https://github.com/seangalliher/blueprint-composer/issues/138)

Each selection becomes a fixed policy, a typed input, a shared reference, a manual prerequisite or an exclusion. Require a reason for omitting a required component. Treat unrecognized values as unresolved. Never turn a current number sequence counter into a reusable starting value.

Save the draft through the existing company design and file boundaries. Keep private ancestry outside the portable file, with public attribution only for approved sources. Run a strict allowlist and show a sanitized preview before any export. Validate reference closure, cycles, missing mappings, localization and compatibility on import. Updating the parent proposes a reviewed merge for each child. Preserve independent company policies. No source credentials, approvals or deployment receipts follow a copy.

### 3. Compare [#139](https://github.com/seangalliher/blueprint-composer/issues/139)

When pasting a Finance ledger into **Core setup**, enter the reported read time in UTC if known. Pasting a replacement clears the time. An undated ledger still supports a visual check against the draft but cannot by itself count toward peer coverage or establish drift. Reads before the selected review are historical. A dated manual observation can independently support the same value. Contradictions remain visible for review. Neither timestamp proves a live connection.

The [local review](../architecture/decisions/AD-0088-setup-baseline.md) compares the current design and its recorded evidence with one explicitly selected owner review from the last 30 company revisions. It shows possible drift, competing changes, coverage and downstream process owners. [Private follow-up](../architecture/decisions/AD-0089-setup-follow-up.md) records an owner, reason, amendment proposal, remediation plan or temporary exception for a saved finding. These records do not establish effective approval, fetch new observations, delegate work to an external system or authorize changes. The target capabilities below remain on the roadmap.

In **Company design → Review → Compare with a reviewed design**, choose a reviewed revision. If the organization has approved that exact target, open **Record an existing approval**, identify the approver and decision, and confirm the effective UTC date. Composer stores a local attestation and uses that version when you return. The date cannot precede the review or an earlier designation. Existing follow-ups stay in history. Newer designs do not replace the baseline automatically. The active revision remains available beyond the 30 most recent designs. This local history cannot verify external authority.

After saving, open **Setting history** and select **Fiscal calendar** or another
setting. Read the last 30 saves from the selected review onward in date order.
For example, changing the design to Quarterly while a reviewer reports Retail
leaves a conflict against an Annual baseline. Check the observation date and
source separately from the save date. A gap restarts the comparison.
For a difference, the summary shows the first save in the current sequence
of matching observations, the latest reading and the number of distinct
observation times. Repeated saves do not prove repeated checks. If the
latest save has no observation, earlier evidence stays labeled separately.
The dates cannot establish when a setting changed in Finance. Switching
settings leaves approvals, follow-ups and Dynamics 365 unchanged.

A **peer comparison** describes differences after explicit site, calendar and account mappings. A **change history** compares snapshots. **Drift** requires approved intent for this company and effective date. A first observation cannot approve itself.

Resolve the pinned revision, bindings and approved exceptions into expected values. Compare using typed equality, declared precision, business keys, effective dates and order only where significant. Ignore export order, transient IDs, timestamps and display labels unless explicitly governed. Distinguish null, empty, default and unknown. A renamed key requires confirmed mapping.

| Condition | User sees and can do |
| --- | --- |
| Missing access, partial pages, inconsistent scope or incompatible versions | Unknown. Explain the gap and offer a targeted recheck. Missing rows count as absent only within a proven complete scope. |
| Current matches approved local rules | Aligned. Expose any difference from the group policy and its authorized rationale. |
| Current matches a proposed but unapproved revision | Pending review. Keep any variance from the active baseline visible. |
| Current differs from baseline while design is unchanged | Drift. Show additions, removals or field changes, first seen and affected processes. |
| Current and proposed both diverge from the baseline differently | Conflict. Present all three values to the owner. |
| Approved exception expires | Re-evaluate against the underlying rule. Preserve the original decision and date. |

Prioritize by control risk, blocking dependencies and number of affected companies. Count a shared finding once and show each impacted company. Provide private redacted reports. Assign investigation, approve an exception, propose a new design or hand a remediation plan to #122. Require fresh authorization before any action in the environment. Recheck before marking a fix verified. No automatic write-back.

### 4. Manufacturing proof [#140](https://github.com/seangalliher/blueprint-composer/issues/140)

#### Discrete plant profile v1

Open **Build or open a plant blueprint** in the discrete manufacturing example. Choose the working-time policy, traceability, inventory posting, production journal review and costing approach. Choose a saved company with a Finance target. **Check plant dependencies** loads that design and shows the order of work. Fill in the destination references and review the exact export. A saved revision change invalidates the preview.

| Area | Composer checks in v1 | Functional owner checks |
| --- | --- | --- |
| Finance and inventory posting | Saved ledger prerequisites, selected posting approach, profile reference | Valid accounts, posting combinations, currency and localization |
| Site, warehouse and stock | Required local names and order, tracking choice | Site ownership, storage dimensions, item groups and tracking setup |
| Working times, calendars and resources | One or two weekday shifts, calendar and resource group references | Breaks, holidays, effective assignments and available capacity |
| Production and cost | Journal review policy, costing choice and local references | Parameters, production groups, routes, journal controls and cost calculation |

Unsupported in v1 are ERP execution, live qualification, finite scheduling and transfer of products, formulas, orders or transactions. A supplied name does not establish that a record exists. The last step calls for a separate sandbox trial.

Download the reviewed file and reopen it in the same panel. Inspect its policies before accepting. Select a different company and map fresh site records. Only the fixed graph, policy choices and anonymous revision tokens travel. The private references disappear on rebinding and are not saved. Test the independently configured target before adopting a design.

**Local working-time comparison.** In the discrete manufacturing template, open **Can both plants finish on time? → Compare working times at my sites**. Select two saved company designs with different legal entities and the same Finance environment. A planned company is a valid design target. Composer does not confirm its existence in Finance. Enter the plant-local working date, the UTC date you checked the calendar and one shared set of hours, such as `08:00-12:00,13:00-15:00`. For a station with separate hours, provide them in the same format. To check a reported site exception, enter its decision reference, applicable intervals and inclusive dates.

A single 450-minute job is 90 minutes short on this 360-minute day. Moving eight hours to a later start changes the comparison even if no minutes are lost. An incomplete read leaves capacity unknown. Check calendar assignments, breaks, resource availability and material constraints in a sandbox before committing to delivery. Repeating the comparison reloads the saved targets only. Enter fresh observations yourself. The private review clears when you leave or change the shift design and never travels in the shift file.

Use USMF as a selectable example. The following values are invented for testing. Validate entity and field availability before claiming support.

| Layer | Capture or require | Tailor and verify |
| --- | --- | --- |
| Finance | Ledger, currencies, fiscal periods, chart, account structures and dimensions | Map shared definitions, validate posting references and local requirements |
| Inventory | Site and warehouse relationships, item groups, storage and tracking policies, posting rules | Replace plant IDs, check inventory posting dependencies |
| Capacity | Working time templates, calendars, resource groups, resource assignments and effective dates | Map plant shifts and check scheduling coverage |
| Production | Production parameters, groups, journal policies, costing and route prerequisites | Review controls and dependencies. Keep products, BOMs, formulas, routes and sample orders separate by default. |

Example acceptance test

1. Capture Plant A with two weekday shifts. Keep the two-shift policy, replace the site with an input and map the calendar by business purpose. Exclude workforce identities.
2. Bind Plant B to its own site and approve a temporary one-shift exception. A peer comparison shows the difference. Drift is zero for this rule during the exception.
3. Remove calendar read access. Report unknown. Restore access and find that the plant still uses one shift after expiry. Flag drift and link production scheduling. Show the impact as potential until tested.
4. Preview an amended calendar in the twin, run selected regression cases through #128 and obtain separate authorization for any sandbox operation. Recapture after correction. Verify the rule, retain history and record the functional scheduling result separately.
5. A second consultant repeats the import without the source environment. Verify all references resolve or block explicitly. Confirm zero sensitive fields in the portable file and zero writes on capture or compare.

The local comparison in AD-0090 uses the latest saved designs. It treats
the entity as scope and counts pairs with usable evidence across the other
12 settings. A missing field, reported absence, source conflict or future
import reduces coverage. Dates show when someone recorded a value or
imported a file. They cannot establish when the ERP last changed. A shared
name does not prove both companies use the same definition. Production
calendars, site overrides and transitive ERP dependencies still require
separate capture and validation.

Track time to first reviewed blueprint, required fields verified versus required total, unresolved references, false alarms, manual corrections and time to detect and resolve drift. Report results against a manual setup review. Before implementation, record the storage, migration, permission and adapter decisions in an ADR and qualify each connected path in a sandbox.
