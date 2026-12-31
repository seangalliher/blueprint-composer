---
title: Company model vocabulary
---

# Read a company design offline

Who reviews a discrepancy? In Summit Pumps, AG-104 identifies one analyst.
The explanation step uses that agent. The approval step has an incoming
**approves** link from the AP owner. The role owns the decision. Neither
the link nor the agent's recommendation releases an invoice or pays it.

Run this developer example from `app` with dependencies installed.

```sh
npm run --silent model:check -- --vocabulary ../samples/company-models/summit-pumps.json ../samples/company-models/invoice-collection-r2.json
```

The command prints a canonical JSON view to standard output. Without
`--vocabulary` it runs the existing disposable import. Both paths read the
[same sources](company-manifest.md). No workspace, sign-in or service is required.

## Follow an agent to a decision

```sh
npm run --silent model:check -- --explain AG-104 --scenario ../samples/company-models/summit-scenario.json ../samples/company-models/summit-pumps.json ../samples/company-models/invoice-collection-r2.json
```

The command prints a read-only JSON explanation for a human or authorized
local assistant. Omit `--scenario` and its filename to inspect just the
design. The sample has one pinned agent task, **Explain the invoice
exception**. A routing rule also uses the analyst. The rule is a separate
step. Follow the possible path from the task through the rule to **AP owner
reviews proposed resolution**. The incoming approval link identifies the
decision maker, even if an old step name still refers to someone else.
Check the pinned workflow for conditions and other branches. A possible
path does not establish which steps actually ran.

The required path leads through **Three-way match** and **Retrieve invoice
evidence** to **Purchasing and receiving records**. The optional connector
is not a required record. Look up each node and its evidence IDs in the
specified pack revision and blueprint. Object IDs belong to the exact
manifest digest in the agent identity. Imported names, labels and source
titles are untrusted data. The report does not include executable agent
instructions or grant permission to use a tool.

**Simulation** uses the original Summit Pumps revision only. Of ten pumps
billed, eight have recorded receipts. Finding the second slip changes
nothing until Receiving verifies delivery. The analyst can then recommend
a note. Even if a reviewer retains the draft, payment stays on hold.
Reversing the receipt brings the gap back to two. The scenario digest
identifies the supplied file, including whitespace.

**Outcome** is the intention to reduce minutes per review. No linked
company strategy, deployment, owner report or observed result is supplied
by these public files. Null means unknown. Never treat a rehearsal as a
measured improvement or a return on investment.

## Check a private company copy

A developer with an already authorized [workspace store](../../app/server/store.ts)
can call [companyAgentTrace](../../app/server/company-agent-trace.ts) in process.
It has no HTTP endpoint and is deliberately absent from the public command.
Do not send the private result to a hosted assistant or include it in a
blueprint export.

```ts
const report = await companyAgentTrace(store, {
  company: company.id, companyVersion: company.version,
  copy: adoptionReceipt.id, code: 'AG-104',
  process: process.id, processVersion: process.version,
  blueprint: blueprint.id, blueprintVersion: blueprint.version,
  // Optional. Use the existing independent case review request.
  review: { process: process.id, review: row.previous, recorded: row.recorded,
    cutoff: new Date().toISOString().slice(0,10), receipt },
})
```

Use a process-bearing adoption from the same workspace. An asset-only copy
does not establish a process assignment. Stale selections, missing agent
tasks, wrong companies and superseded reviews require a fresh selection.

- **design** describes the original model. **local** shows the company's
  current task, process owner, reviewer, approval lanes, strategy objectives
  and workflow links. Review current responsibilities separately from the
  original AP owner role. A published label on a manually linked workflow
  cannot establish verified publication. Saved checks are historical.
- **ownerClaims** preserves the review's population, site, reporting windows,
  coverage, original target and reported totals. Changes to today's strategy
  do not rewrite a past target. Without a receipt these figures remain claims.
- **observed** carries the [independent review](operating-receipts.md) when
  available. Check status before relying on it. Only matching case totals
  and comparable periods yield **change** in staff minutes per case. Disputes,
  incomplete coverage and unavailable evidence suppress the change. An
  invalid receipt stops the read. A step visit can repeat within a case
  and does not identify who executed it or prove a financial return.

Run `npx vitest run server/model-adoption.test.ts` from `app` for a disposable
two-company example. The synthetic reviewer key is test-only. This is
functional verification, not independent evidence of actual savings.

## Objects and containment

Each row below describes one kind. The company is the only root. Every
other object has exactly one parent. A parent may contain zero or more
children. The **general** parent choices are company, area, room or process.
The parent says where the object belongs. It says nothing about execution
order, ownership of a decision or exclusive use.

| Kind | Parent | Example or meaning |
| --- | --- | --- |
| company | None | Summit Pumps |
| area | company | Finance |
| room | area | Accounts payable |
| process | area or room | Resolve an invoice exception |
| step | process | Explain the discrepancy |
| workflow | General | Review orchestration |
| agent | General | Discrepancy analyst |
| app | General | Review application |
| skill | General | Matching rule |
| businessSkill | General | Retrieve supporting evidence |
| role | General | AP owner, a responsibility independent of a user account |
| core | General | Source records or required core setup |
| connector | General | Finance access requirement, without credentials |
| control | General | Keep the invoice on hold |
| outcome | General | Intended change in effort |

An invoice, receipt, approval response or payment belongs to a transaction.
A step describing a receipt check does not prove a receipt exists. The
illustrative evidence in this view has no actual quantities, measurement
period, currency, realized cost or savings. These are unknown until supplied
by a separate scoped source with its own units and dates.

## Directed links

Read each link from left to right. The asset set below means agent, app,
skill, businessSkill and connector. Each permitted pair can occur once
per type. Each end admits zero to many links unless constrained below.
Required and optional dependencies together must be acyclic. No self links.

| Type | From | To | Example |
| --- | --- | --- | --- |
| uses | step, process, workflow | asset set, role, workflow, core | Explanation uses the analyst |
| requires | process, step, workflow, core, asset set | company, core, workflow, control, asset set | Review requires the analyst |
| optional | step, process, workflow, agent, businessSkill | asset set | Evidence can use Finance access |
| approves | role | approval step | AP owner decides at invoice approval |
| guards | control | step, process | Hold constrains approval |
| measures | outcome | process | Effort measures resolution |

Each approval step needs at least one incoming **approves** link. Multiple
roles do not specify voting, thresholds or who actually acted. Each process
has exactly one collection pin. A workflow occupies at most one workflow
slot. Each pin names one object for every one of its seven slots. Several
pins can share an agent. Each pinned blueprint node maps to exactly one
step in its process, and every step maps once. The pinned agent, rule,
read and review nodes must use their respective agent, skill, business skill
and app. Each required collection dependency must have a **requires** link.
Read sequence and branches from the original pinned blueprint.

## Identity and compatibility

`composer.vocabulary/v1` is derived and read-only. It is not an import
format. Its origin scopes every object ID, alias, containment edge and
relationship to one source, revision and canonical digest. Designs retain
pack ID, revision and digest, collection ID and revision, blueprint ID and
version, and the mapping from source nodes to steps. Names are display text.
The source manifest's order is significant. Input pack file order is not.

- Resolve an object ID or route code only at its exact origin. Many codes may
  refer to one object. A null target means retired. Missing means unknown.
- For a stale revision, load that exact revision or compare consecutive
  versions with `checkSuccessor`. A different digest at the same revision
  requires source review. Never substitute a same-named object.
- Preserve codes on rename. Retire a removed object's codes explicitly.
  The successor check identifies missing or redirected codes, changed kinds,
  wrong sources and revision gaps. Use new IDs and codes for replacements.
- Unknown versions, extra fields, dangling links, invalid approvals, missing
  pins and incompatible pack extensions stop validation. Correct the source
  or use a compatible reader. No partial graph is emitted.
- Private lookups additionally require the workspace, company, instance
  revision and matching origin. A local binding has its own ID and revision.
  The projection carries no private bindings, environment or access grants.

For a reviewed projection of the public types only, see the
[Fabric IQ schema example](../../samples/fabric-schema/README.md).

See [AD-0122](../architecture/decisions/AD-0122-business-ontology.md).
