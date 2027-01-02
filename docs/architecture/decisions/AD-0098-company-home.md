---
title: Start with a company and preserve its design context
status: Accepted
---

# AD-0098 · Company Home and contextual blueprint adoption

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 43c5a8046144ad62de0f21c0a6f4ab711a3f9e4a
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: AD-0124 brings simulation and operations into the same model. They are not separate studies.
- Delivery status: Proposed for #147, #148 and #129
- Dependencies: Company directory, process adoption, shared library and portfolio routes

## First Implementation Slice

Desktop startup and its browser fallback open Home. Keep existing portfolio
links, the sample organization and direct routes. The portfolio previously
opened the first process in the map before the user chose a task. Home asks
which company to open. Users can also start from shared work, a procedure,
a catalog process or a sample without a company or an ERP connection.

The company is the root of a working view. Group its processes by business
area, then show the goal, people, agent steps and workflow links in context.
The same source can have separate drafts in several companies. Keep the
selection local to the navigation history. Do not silently switch companies
on a stale selection. Return from a drawing to the selected process.

Reuse the existing version-checked adoption transaction. Let users enter
from the library or the company. Show the target, source, local matches and
required review. A company draft has independent steps. Never inherit a
deployment, an approval or an environment binding. No new remote operations.

## Company workspace · #147 and #151

Use the CO-101 web Explorer as the reference for desktop navigation.
After a company is chosen, replace the general tool menu with the company
tree. Give the center to the model and the right pane to the selected
company, area or process. Keep Home, search, the library and company layers
reachable. A company starts with its own design, even when empty. Never
populate an empty company with the reference company's processes, metrics
or ERP connections. A floor represents a business area in this model.

The tree defaults to process area. Object type is a second grouping over
the same company index, in order: Processes, People, AI agents, Workflows,
Apps and Skills. Preserve the index's revision and identity rules. Show all
uses for an object, and distinguish owner roles and agent steps from
verified individuals or deployed agents. X-ray filters the highlighted
rooms independently of how the directory is grouped. No environment
discovery or mutation is triggered by grouping or selecting.

## Direction

Treat the company as a business information model. As in a building project,
one object can appear in several views. Keep authoritative identifiers and
scoped revisions, with independent lifecycle states for related objects.
#148 tracks the deeper design, simulation, build, operation and improvement
views. A link alone cannot establish deployment or operational performance.
Optional 3D navigation follows [AD-0084](AD-0084-company-view.md).
Operations playback and simulation remain separate studies.

## Validation

Test a clean start, two company drafts from one blueprint, a cancelled
adoption, duplicate prevention, return navigation and reopening. Exercise
keyboard, narrow layouts, recovery and the packaged desktop launch. Track
functional owner feedback separately from automated checks.

## Returning to a design

Keep the illustrated introduction for a new workspace. Once companies exist,
put the company list and search ahead of the starter tools. Returning users
can open a company's process directly by area, name or owner. Distinguish
same-named designs by company. Never guess a destination for shared work.

Keep one last-viewed adoption in the workspace SQLite metadata so that
Home can resume after a restart. Only store company, process and blueprint
identifiers. Do not save search terms, content or cloud credentials. Ignore
shared and demonstration work. The preference can be cleared from Home.
An unavailable preference must never prevent opening or editing a model.
Recheck its company and adoption before showing the shortcut. Display the
current blueprint revision and open the design for review. Do not restore
an execution, deployment, or an old X-Ray filter from a Home search.
No company names, queries or recent selections go into browser storage.

## Working scope on Home

An enterprise administrator can narrow Home to one company or a named set
of companies. A set may span regions and a company can belong to several
sets. Membership is explicit, independent of ownership, service delegation
and legal entity codes. Store group definitions in local workspace metadata
with version checks. Never export them with a shared blueprint.

A scope lasts through model navigation for this session. The next launch
starts with the entire enterprise. Apply the same selection to search,
last viewed, company cards and reporting. Filter journal sources before
aggregation and reject stale group versions. An invalid selection cannot
expand to all companies automatically. Shared library work stays outside
company-specific lists. These are view filters for an enterprise admin.
Future identity and authorization checks are tracked under #167.

## Finance foundation in the company tree

A new Finance design can start with Core Finance or an explicit subset of its catalog paths. Record to report, Source to pay and Order to cash are end-to-end catalog paths. They do not create process records. Show planned paths separately from adopted processes and resolve the general ledger chart of accounts to the existing versioned company design. Existing saved designs take precedence. A planned setting gives no evidence of an ERP deployment. A later Build step needs target checks, approved changes and readback before it can report an applied setting.

## Enterprise explorer navigation review · #129 and #167

Use the enterprise as the parent of company models. Start from the current Home scope, allow direct sibling navigation, and retain the current company as the root of its process and object views. A group is a working filter only. Never infer ownership or permissions from membership. Keep the company selected while moving between strategy, process and participant views. Switching companies clears object, process and search context. Keep the older direct routes available while reviewers evaluate the tree.
