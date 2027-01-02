---
title: Group strategy, company structure and operating models
status: Accepted
---

# AD-0040 · Navigate one Business Information Model

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 5d95e7c1d87d784a0a087ca122cdb2eba531553d
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local company goals, ownership and operating relationships. Shared access control remains proposed.
- Dependencies: Existing company variants, process strategies and blueprint revisions.

## First Implementation Slice

Use existing company assignments to browse process objectives, capabilities,
responsibilities and related variants. Keep earlier revisions visible for
review without presenting their assignments as current. Preserve the selected
company and process when following an agent into its swimlane.

A fictional interaction
study exists under app/design on the design branch. The Windows Alpha stores
process strategies and company variants. Ownership snapshots also record
service and decision responsibilities by company ID and activity. Local
responsibility assignments may point back to the company itself. Unlike
ownership, services can run in both directions. An earlier client omitting
responsibilities during a save retains the previous assignments. An explicit
empty list clears them. Views filter both participants before displaying a
link. The desktop workspace remains single-user and has no tenant ACL.

Build on [company portfolios](AD-0028-company-portfolio.md),
[portable collections](AD-0029-blueprint-collections.md) and
[Design Studio](AD-0031-design-studio.md).

## Why this matters

A controller planning a joint venture needs to see who can approve an exception,
which evidence the partner can see and which review target applies. Knowing the
parent owns half the venture answers none of those questions. A single tree
also fails when a shared service operates payables for several subsidiaries.

## Proposed decision

Keep one versioned model with several ways in. A user can start at a group
objective, a company, a business capability or a target environment. Keep the
selected company, effective date, scenario and permissions visible throughout
the journey. Going back restores the previous selection and filters.

| View | Question it answers | Relationship to store |
| --- | --- | --- |
| Organization | Who owns which entity on this date? | Dated ownership interests with separate voting rights and control decisions |
| Strategy | What would count as success? | Objectives and measurable key results with owners, units, baselines, targets and review periods |
| Capabilities | Which companies do this work, and how? | Many-to-many links to a shared design, a local revision, a service provider or a separate design |
| Change plans | What would change if this deal closed? | Explicit scenario differences against a pinned baseline, including retained operations and unresolved decisions |
| Implementation | What is actually in use? | Reviewed environment mappings, asset revisions and dated verification evidence |
| Outcomes | Did the business improve? | Observed measures with scope and provenance, linked to the goal and the revision in operation |

Use stable identifiers independent of names, external systems and tenant IDs.
A company can exist without a Dynamics legal entity. A group can include other
groups. Support multiple owners, and show a reference when expanding a repeated
entity. Count distinct entities once. Limit expansion to the selected branch.
Provide a searchable list with the same actions as the visual representation.

Changing an ownership percentage must never grant access or propagate a
workflow, policy or deployment. Model governance, sharing agreements and
operating responsibility explicitly. An environment may serve several companies
and a company may use several environments. Require deliberate mapping before a
deployment, including a fresh scope check if the user switches companies.

## Change planning

1. Capture the current structure and operating baseline with an effective date.
2. Create an isolated proposal. Compare additions, removals and unchanged
   designs. Show local exceptions, partner constraints and missing evidence.
3. Have owners review each proposed adoption. Include finance, supply chain,
   roles, approvals and record access. Reconcile intervening baseline changes.
4. Prepare a reviewed deployment plan from selected revisions. Show automatic,
   manual and blocked tasks separately. A scenario never authorizes execution.
5. Verify each deployed asset before recording implementation. A failed step
   stays visible. Reversing a plan cannot undo posted transactions.
6. Compare measured results with targets and expose missing coverage. Feed
   reviewed lessons into a new proposal or a sanitized reusable blueprint.

## Validation

- An 80% acquisition retains legacy inquiry access until open balances reconcile.
  Compare the target's 1% invoice tolerance with the parent's 2% policy.
  Show who can approve a change and which steps need cutover evidence.
- A 50/50 venture retains independent access and partner approval rules.
  Changing its target to 17 minutes leaves the parent's 8-minute target intact.
- One capability supports two objectives and several company variants. The
  reverse path from an agent shows its limits, accountable person and goals.
- Test search, keyboard navigation and context restoration with hundreds of
  entities. Verify two same-named companies never merge and that inaccessible
  branches do not leak names, counts or outcomes.
- Keep simulated and measured values distinct. A quicker invoice review alone
  cannot establish that suppliers were paid on time.

## Consequences

Existing process objectives remain local until their owners link them to shared
records. Never infer identity from display text. The model needs migration,
access checks, revision history and conflict handling. The prototype only
illustrates selected paths. Track production work in #115–#120.

## Local ownership history

Store dated revisions of direct ownership separately from the company
profile. Use company IDs for both ends and integer basis points for the
stake. Multiple parents may hold up to 100% in aggregate. An unallocated
balance is unknown. Reject cycles before saving. A revision replaces the
complete ownership view from its effective date until the next effective
date. For the initial local editor, only append at or after the last date.
A correction on the same date supersedes the earlier view and keeps its audit
record. Undo appends a compensating revision with optimistic concurrency.

The local workspace has one trusted user. Project the graph onto the allowed
company IDs before building any branch, search result or count. A future
shared service must apply that boundary server-side before returning data.
Keep secondary parents visible as references and expand each company once.
Do not infer voting rights, operational control or ERP access from ownership.

## Browsing the company model

Use **Company model** for the destination and **Browse model** to expand the
process hierarchy. Keep both views in the same company context.

Treat a tree node as a reference into the company model. Group the visible
processes by business area and show their linked objects. Build the reverse
index inside the selected company boundary before applying text filters.
Two names alone never establish a shared object. A blueprint step belongs
to its blueprint ID and revision. A collection slot also includes the local
blueprint, collection ID, revision and slot kind. A role assignment is local
to the process revision. A Studio workflow uses its canonical environment
and workflow IDs. Draft slots and linked deployments remain distinct.

An adoption with its own blueprint can diverge, so never join objects across
copies by title or inherited collection ID. A future shared object registry
will need explicit references and change review for every affected variant.

## Isolated change plans

For a local comparison, derive the starting design from the selected company
and its adopted processes. Copy a limited set of design fields under new plan
and process IDs. Retain source IDs and revisions for comparison. Do not clone
a workspace, executable agent instructions, ERP bindings, observed results,
workflow links, evidence or credentials. Show modeled effort separately.
The latest dated structure may be future-effective. Label its date.

An inherited value follows the source only after explicit review of an
updated baseline. A local exception stays local even when the new source
happens to match it. Compare saved, latest and proposed values. Require
resolution for exceptions whose source disappeared. Use optimistic checks
on both the plan and the selected source snapshot, including on review.
A named review is local planning evidence, never an authenticated approval
or permission to provision a company. Keep the original organization intact.

## Local outcome review

Keep a reviewer’s decision with its original invoice sample and company model
revision. Recheck ownership, revision and target links on save. The reviewer
supplies the reporting period, population and whether the unit matches the
target. Only current, complete observed cases within the period with a
confirmed match can support a comparison. Preserve simulations, gaps and
qualitative notes as context. No decision changes a goal, publishes notes,
estimates savings or asserts attainment. Shared patterns carry no reviews.

### Reusing finance definitions

Keep the existing ledger field as the chart of accounts for compatibility. A
company ledger is a separate local setting. Transfer only a named, versioned
set of four target definitions (chart, fiscal calendar, dimensions and account
structures). Preview every replacement before applying the set as one local
edit. Retain the imported values for comparison with later edits. Never infer
that matching names identify the same ERP object, transfer observations or
change the destination environment, company ledger, currency or policies.
