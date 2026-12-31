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

See [AD-0122](../architecture/decisions/AD-0122-business-ontology.md).
