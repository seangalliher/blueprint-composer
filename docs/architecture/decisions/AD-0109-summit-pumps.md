---
title: Use Summit Pumps as the shared reference company
status: Accepted
---

# AD-0109 · One reference company across the library, website and Composer

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 151839edbd4258d5a71a65b2bfd9de309df86093
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: AD-0124 and #168 set the release path, which includes a Finance company. They replace the older path from a procedure or catalog process alone.
- Delivery status: Reference data and adoption work delivered in #150, #152 and #154. Cross-surface validation remains open.
- Dependencies: AD-0098 and AD-0084

The maintainer chose Summit Pumps as the shared company.

**Delivery** — Direction accepted. The [public Explorer](https://companycomposer.com/?explore=CO-101#model) is an illustrative prototype. The [packaged Summit Pumps example](../../../samples/company-models/summit-pumps.blueprint.json) and the offline study provide evidence for separate parts of the design. Neither establishes that the installed app has the full public experience.

## Decision

Use Summit Pumps, a fictional discrete manufacturer, for the first complete journey from evaluating a blueprint to reviewing operational results. Use the same example in onboarding, documentation, demonstrations, accessibility checks and regression tests. A reader who finds the discrepancy analyst on the website should recognize that same role, process and evidence when opening the matching revision in Composer.

The [shared library](https://github.com/seangalliher/process-blueprints) owns the released example and its revision history. The website presents a read-only preview. Composer imports a reviewed copy, lets an owner tailor it, and tracks its lifecycle independently. The operational twin is a view of a particular company, revision and time with supporting evidence. It never becomes a second editable source of truth.

Keep the Alpha path from an SOP or catalog process to a reviewed Copilot Studio workflow independent of 3D delivery. Preserve existing samples, saved workspaces and the multi-company study. They still test cases such as shared services and unmapped processes that a single manufacturer cannot cover.

## Model and boundaries

1. Publish versioned, validated data with stable object IDs, typed relationships, attribution, rights, a content digest and references to exact asset revisions. Reuse the existing company files, process packs and collection readers through explicit adapters. An invoice collection alone does not describe an entire manufacturer.
2. Represent company, areas, processes, steps, human responsibilities, agents, workflows, apps, skills, connectors, core configuration, controls and outcomes. Assets may serve several processes. A floor represents one business area and a room represents one process. Legacy RM codes remain addresses for functional groups. They do not create an extra process. The linked process and step define the business meaning even without a spatial layout.
3. Separate a source identity (blueprint, revision, object) from a local instance (workspace, company, revision, object). Retain lineage through copies and updates. Never join on display names. Preserve the public CO-101, FL-102 and AG-104 routes with a tested mapping. Report missing or ambiguous mappings. Old links must not silently open a different object.
4. Derive the hierarchy, process diagram and optional 3D scene from a shared read-only projection. Carry selection, process context, revision, time, lens and return path across views. Keep camera positions and layout hints optional. Geometry must not determine approval rights, process order or dependencies.
5. Keep illustrative fixtures, simulations, deployed definitions and observations separate. Show source, scope, timestamp, units and assumptions where relevant. Unknown values remain unknown. A scenario cannot authorize a write or establish measured ROI. Keep operating data, credentials, environment bindings, approvals and private evidence out of public artifacts and links.

### Evidence in the invoice rehearsal

Use the pinned scenario to derive order, invoice and slip views. Identify the
receiving procedure as illustrative guidance for the example. Finding a slip
does not record goods. Keep the counted quantity, human decision and hold
status consistent with the selected moment, including after reversal.
Keep an ordered rehearsal path in the open preview only. Preserve it during
collection inspection, exclude it from exports and discard it on exit.
The AP owner decides on the explanation. This sample contains no controller
authorization or measured operating result.

### Spatial walkthrough of the original sample

Keep the original digest, collection, public routes and downloads unchanged.
Bind separately versioned illustrative process designs for checking split
deliveries and reviewing exception effort to the original dock supervisor
and outcome. Validate both with the standard blueprint validator. Display
their source explicitly. Neither is a deployable asset in the invoice pack.
Project these designs and the actual invoice blueprint into the same
floor and room renderer as the local company desk. Map the rehearsal by
stable ID, independent of the preferred floor order. A visitor may inspect
a different room without changing quantities or making a decision. A
leadership review describes the evidence needed, never a measured result.
Fail closed to the ordinary walkthrough if the source binding changes.

## First Implementation Slice

| Moment | What a user should be able to do |
| --- | --- |
| Discover | Open the whole company, find Finance and Accounts Payable, or search for AG-104. Follow the invoice workflow back to Receiving. |
| Understand | See ten pumps ordered and billed, eight recorded and payment on hold. Find the second slip for two. Distinguish the agent's recommendation from the person's decision. |
| Adopt | Review all or a selected process and its dependencies. Confirm target company, missing inputs, reuse rights and conflicts. Create an independent local draft with no automatic connection or deployment. |
| Design and simulate | Compare reviewing exceptions in Finance with capturing slips earlier at the dock. Change demand and compare capacity, cost, risk and estimated ROI on the same assumptions. |
| Build | Review the required core configuration, workflow and permissions. Use the existing separately authorized sandbox path. Keep installation and approval evidence scoped to that instance. |
| Operate and improve | Compare snapshots, inspect evidence and open the responsible step in its actual revision. Propose a new design without changing the operating baseline. Share only a reviewed, sanitized revision through a separate opt-in contribution. |

## Validation and delivery evidence

Follow [AD-0098](AD-0098-company-home.md) for contextual adoption and [AD-0084](AD-0084-company-view.md) for spatial evaluation. Require a canonical fixture, cross-surface identity tests, preserved article links, accessible 2D parity and an independent user walkthrough before promoting the shared experience. Test a second, differently structured company to catch assumptions tied to Summit Pumps.

The website already demonstrates simulated activity. Its data is currently authored separately. The [invoice example](https://github.com/seangalliher/process-blueprints/tree/main/vendor-invoice-exceptions) and [tour study](../../../studies/company-tour/README.md) are inputs to reconcile. Do not claim that the full company can be downloaded, deployed or monitored until those paths pass their own checks.

## Prototype-to-product process

Use the website as a reference for the experience. The versioned blueprint remains the authority for business relationships. The website, library preview, Design Studio and operating view can offer different actions on the same model. Share the read-only projection and rendering logic where practical. Keep editing, environment access and deployment in the authorized host.

This process applies to optional Explorer work after Alpha. The Alpha release path remains an SOP or Business Process Catalog process through a reviewed blueprint to a Copilot Studio workflow. It requires no 3D renderer, tour, media download, cloud analytics or new sign-in.

1. **Capture the task.** When website behavior changes, the contributor records the public route, example revision, user question, expected result and a reproducible interaction in the relevant issue. Reuse an existing issue when its outcome matches. Link new work from [#143](https://github.com/seangalliher/blueprint-composer/issues/143).
2. **Choose where it belongs.** The maintainer records adopt, adapt, defer or reject for each affected surface, with a reason. Identify the smallest useful 2D path. A marketing video may stay on the site while its underlying investigation becomes a product feature.
3. **Reconcile the data.** Map website examples to the pinned fixture and identify missing objects, evidence and permissions. Test a second company with a different structure. Keep synthetic documents and optional narration separate from private operating evidence. A camera path cannot define a workflow.
4. **Test the handoff.** Run the same task on the website, in library preview and in the offline study. Before shipping, repeat it in the installed app. Record revision, device, input method, failures and return path. Check keyboard use, reduced motion, missing audio and a usable 2D route when 3D is unavailable.
5. **Decide and record.** Link the implementation and tests, summarize independent user results in [#155](https://github.com/seangalliher/blueprint-composer/issues/155), and record the maintainer's ship or defer decision. Identify which surfaces actually passed. Leave unverified work open or link a follow-up. Desktop telemetry requires separate opt-in and privacy review. Engagement alone cannot establish comprehension or business value.

### First example

Start at [Build Summit Pumps](https://companycomposer.com/?build=1#model). The eight construction stages explain how the company fits together. A visitor can finish them or skip straight to the operating model. The operating tour and BIM views answer different questions and remain independently accessible.

Locate Finance (FL-102), inspect the discrepancy analyst (AG-104), open the sample receiving procedure and find the second slip for two pumps. Verify that the highlighted process step agrees with the evidence and that a person controls release. Return to the same revision before proposing earlier receipt capture. The test passes without writing to ERP or changing a deployed workflow.

### Post-Alpha follow-ups

- [#161 Assemble a company blueprint layer by layer in the Explorer](https://github.com/seangalliher/blueprint-composer/issues/161)
- [#162 Carry the assembled model into an operating view without losing context](https://github.com/seangalliher/blueprint-composer/issues/162)
- [#163 Guide first-time Explorer visitors with contextual, dismissible onboarding](https://github.com/seangalliher/blueprint-composer/issues/163)
- [#164 Synchronize people, agents and work in motion across 2D and 3D](https://github.com/seangalliher/blueprint-composer/issues/164)
- [#165 Let blueprint authors package reusable guided stories and narration](https://github.com/seangalliher/blueprint-composer/issues/165)
- [#166 Measure Explorer discovery and completion with optional desktop analytics](https://github.com/seangalliher/blueprint-composer/issues/166)

### Shared model roadmap

Keep preview and adoption checks aligned with the fixture revision and renderer under test.

- [#150 Define shared Business Information Model identities and a versioned company schema](https://github.com/seangalliher/blueprint-composer/issues/150)
- [#151 Render one company model in the hierarchy, 2D blueprint and optional 3D Explorer](https://github.com/seangalliher/blueprint-composer/issues/151)
- [#152 Publish Summit Pumps as the reference manufacturing company blueprint](https://github.com/seangalliher/blueprint-composer/issues/152)
- [#153 Preview company blueprints interactively in the Blueprint Library](https://github.com/seangalliher/blueprint-composer/issues/153)
- [#154 Adopt a company blueprint or selected components with dependency review](https://github.com/seangalliher/blueprint-composer/issues/154)
- [#155 Test shared Explorer UX and accessibility across Composer and the website](https://github.com/seangalliher/blueprint-composer/issues/155)

## Alternatives and consequences

Independent demo implementations are faster initially but allow labels, decisions and numbers to drift. Sharing a complete application would expose editing and runtime dependencies in the public preview. Sharing validated data and read-only rendering instead requires compatibility tests and version management, while letting each surface keep its own navigation and permissions.

## Optional story beside a company example (#165)

For the Explorer study, keep the story in a separate, versioned JSON file.
Bind it to the public source, revision, process and model digest where present.
Validate it against the open model before use. A stop can select an object
and suggest a view. It cannot direct operations, change the blueprint or
provide evidence. A missing object skips the stop with an explanation.
A different revision rejects the whole story.

Keep recordings separate and require explicit local selection. Check rights
metadata, duration, digest and the PCM format before playback. Provide a
caption and text alternative without media. No remote URLs, script, stored
credentials, customer attachments or environment bindings. Only reviewed
fictional examples belong in this study. Authors must check rights and
privacy of free text and speech before distribution. The player cannot
verify authorship or detect every disclosure.

## Offline study participation (#166)

The study can show a participant the exact one-session counts a researcher
would see. Require a deliberate choice per session, including an explicit
test mode. Start empty on every load. Never reconstruct earlier activity,
store participation, transmit data or identify a participant. Clear on
withdrawal or page exit. Require separate privacy review before adding
any transmission. Desktop Composer has no collector.

Track fixed session milestones for assembly, handoff, independent selection
and the optional invoice walkthrough. Separate skipped and repeated attempts,
muted narration and technical problems. Only count a full sequence within
one attempt. Report denominators and exclude test traffic from participant
counts. Keep human comprehension assessment separate in #155.

## Optional floor plan for local examples (#138)

Keep the original v1 download byte-for-byte stable. An explicit choice of
which area to show first uses a v2 envelope with a single layout hint in
the checked payload. Accept only an area identity from the pinned model.
Reject version mismatches and extra fields. Removing the preference returns
to v1. Business relationships, attribution and rights stay in the original
source. The adoption review and export use the same envelope. A display
preference has no effect on execution, dependencies or approval authority.

### Guided invoice playback

Keep one building per company, one floor per business area and one room per business process. Follow the invoice between rooms without creating a room for an agent, document or decision. Play the illustrative path only as far as AP review. Replay a visitor’s own choices separately, including missing or reversed receipts. A temporary cursor drives both the drawing and 3D view, evidence and counts. Returning restores the original case. Playback cannot approve a note, release payment, affect exports or call a service.

### Large company cutaways

The cutaway is a selection of floors and process rooms, never an alternate hierarchy. Keep original floor and room numbers even when omitting intervening spaces. Show up to three floors and six rooms per floor. Give the selected process and its visible handoff partners priority, then other search matches. Use the room picker or the full list to reach the rest. Report the visible count when cropping. The picker works with the drawing when WebGL is unavailable.

### Reading a crowded handoff

A route is a proposed transfer between two processes. A shared agent alone cannot create one. Use the room addresses and process names as the text equivalent of direction, even when anchors overlap or the viewer is using the drawing. Only show endpoints in the current company and search scope. Isolating a handoff changes the cutaway priority, never the recorded route or the rehearsal. If marker positions conflict, prefer the selected room and retain the full room list.
