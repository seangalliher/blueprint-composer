---
title: Project the company model into an optional spatial view
status: Accepted
---

# AD-0084 · Explore one company model across views

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 674f0e859859d248aa9c59134d4f99824c089a20
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: AD-0124 settles that the optional 3D view is included. The study informs how it improves, not whether it ships. Handoffs in shared blueprints are not ruled out.
- Delivery status: First-release navigation slice in #151. Guided operations and simulations remain separate in #143.
- Dependencies: #25, #117, #118, #124 and #141

## First-release scope

Use Home → company as the entry to a single process selection. Present
business areas as floors and processes as selectable rooms derived from
the current company assignments. Keep the hierarchy, search, owner,
revision and lifecycle actions available without 3D. The optional cutaway
loads Three.js locally on demand, with native room controls and a projected
drawing when WebGL is unavailable. Both use the same scoped room summary.
Keep room positions stable during search. Use bounded views of large companies
and preserve access to every room in the keyboard directory. Redraw only on
interaction, resizing and theme changes. Floor order and positions
are navigation aids only. Never imply physical sites or measured activity.
Use the locally bundled Summit Blender asset from the Company Composer
prototype as individual room interiors. Build one slab per business area
and one room per process on that slab, including when several processes
share an area. A floor label opens the area. A room opens the process.
Preserve addresses when drilling in and filtering. Exclude baked signage
and service overlays. Use procedural rooms if the asset cannot load.
Furnishings never represent staffing, deployed hardware or integrations.
X-Ray counts distinct objects per room from the company index. A shared
object can have several assignments in one room. Only identical object
keys connect rooms. An undirected line means shared use, never an event,
a process handoff or evidence of execution. Keep the names, counts and
revision warnings available in the hierarchy and without WebGL. The
renderer projects room coordinates only and never receives object records.

Draw a directed process handoff only after an author names what passes
from one adopted process to another in the same company. Pin the company,
both process versions and both blueprint revisions. Local SQLite records
use optimistic concurrency. After a change, retain the old description for
review and suppress the arrow until an explicit confirmation. Show direction
and endpoints in text even if a room is outside the visible window.
Keep these design records out of deployment, discovery and shared exports.
A proposed handoff does not establish a runtime connection.

Rehearse only explicit, current handoffs from the selected process. Keep
the same ordered route and cursor across hierarchy, drawing and 3D. Stop
at a branch, stale dependency or return to a visited process. Do not infer
a next process from a shared object. Use presentation time only, without
recording results or implying elapsed business time. Discard the route
when its source records change or the user leaves the selection.

Opening the selected design during rehearsal suspends the presentation
clock. Hold one return point in component memory only. Keep it out of URLs,
history state, workspace storage and exports. On return, check company,
process, handoff book revision and pinned endpoint validity against the
reloaded model before showing a paused transfer. Never restart the timer
on return. Drop the return point on unrelated navigation or stale evidence.

Keep camera rotation per company for the current session only. Scene
callbacks receive an angle and never receive the company directory.

Combine Portfolio and Processes in one process map with a list view.
Retain prior route keys. Test whether people can locate a process and
return from its blueprint before expanding the spatial view.

## Decision proposed

Use the same versioned business objects for Explorer, Blueprint and 3D.
A separate editable 3D model could drift from the process graph. Manually
drawing facilities would also exclude companies without a physical site.
Derive places from capabilities and shared services by default. Treat
physical locations as optional, explicitly sourced information.

The renderer consumes a scoped read-only projection. Each visible item
points back to a company, object and revision. Relationships carry an
explicit business meaning. A spatial path never establishes a process
dependency. Keep layout preferences separate from shared blueprints.
Leave authoritative edits, review and deployment in existing workflows.

Keep design intent, simulation, deployment receipts and observed evidence
separate. Unknown evidence stays unknown. Scope cached projections by
workspace, company, revision, scenario and environment. Discard them when
scope or authorization changes. The tour receives no connector credentials
or raw transaction payloads.

## First Implementation Slice

Build a local study with synthetic receiving and invoice records. Create
a deterministic scene and an equivalent accessible list from the same
projection. Make both link to an exact process step. Load the renderer
only on request. Prototype Three.js using bundled assets behind a small
view adapter and compare its cost and accessibility with the 2D map.

## Validation

Test cross-company separation, missing mappings, stale data, context loss,
reduced motion, keyboard navigation and the absence of side effects.
Verify the same object, revision and evidence in all views. Use the
[study](../../implementation/impact-study.md) and a separate guided trial
to decide whether to include a spatial view. Keep it experimental until
the [roadmap criteria](../../implementation/spatial-company.md) are met.
