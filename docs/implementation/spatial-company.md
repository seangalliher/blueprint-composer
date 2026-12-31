# Take a tour of the company you are designing

**First Alpha navigation and later guided tour** · [Roadmap #143](https://github.com/seangalliher/blueprint-composer/issues/143) · [Architecture proposal AD-0084](../architecture/decisions/AD-0084-company-view.md)

Can a finance leader walk through an unfamiliar company and explain where
a supplier invoice stopped, who can release it and which outcome is at risk?
That is the first job for the optional 3D view. Keep the Alpha focused
on turning a procedure or catalog process into a reviewed Studio workflow.

## In the desktop app

On Home, open a company with assigned processes. The company tree opens alongside **3D Explorer**. Use **Business area** or **Object type** to browse the same company. With **X-Ray**, highlight processes that use a chosen type. Search by owner, process or area. Drag to turn the
cutaway and select a room, or use the process buttons below. The company
directory stays available with **Hierarchy**. **Open blueprint** takes
you to the selected process. Choose a named agent step or expand the step list to open the exact action on the drawing. **Back to model** restores that selection.

Each business area has a floor and each process has a room. Choose a
floor label to focus on the area without renumbering it. The view shows
up to three adjacent floors with six rooms each. The process list reaches
the remaining rooms. Furniture and people in the Blender model illustrate
the space. Use the company records to check responsibilities and links.

Try **X-Ray → AI agents**. A marker counts distinct agent records in that
room, including designed steps. Select it to see their names and kinds.
An agent assigned twice in one room counts once. Choose a name to see its
uses across the company. Lines connect visible rooms sharing that record.
They say nothing about the direction of work, execution or deployment.
The same controls work for People, Workflows, Apps and Skills. If markers
overlap when you rotate, use the room list. **All processes** clears X-Ray.
Rooms outside the search results appear empty.

To describe a handoff, open a process and choose **Process handoffs → Add
handoff**. Choose another process in this company and describe what passes
between them, such as a receipt discrepancy report. Save the handoff. The
receiving room lists the source, and either end lets you visit the other.
Use **All processes** to see the direction arrow when both rooms are visible
and sufficiently far apart. The same text is available in **Hierarchy**.
Use the source process to edit or remove the handoff.

This is a local design decision. It starts no workflow and sends no data.
A change to the company, either process or either blueprint revision hides
the arrow until you review and save the connection again. Handoffs stay
in this workspace and are outside blueprint exports.

To follow a proposed route, clear search and X-Ray and select a room
with an outgoing handoff from the full company view. Choose **Rehearse
handoffs**. **Play** follows current links. **Pause**, **Previous stop**
and **Next stop** let you inspect a particular transfer. The selection
and clock survive switching between Hierarchy and 3D Explorer. The
moving marker is optional and hidden under reduced motion. The text
trace works without WebGL and shows both ends of the transfer.

At a fork, choose which handoff to follow. A return to a visited process
ends playback. A stale link requires review at its source. **Replay**
repeats the choices made so far. **End rehearsal** leaves the last
process selected. Selecting an unrelated room, changing the route or
leaving the model ends playback. Opening the selected blueprint pauses the rehearsal. Choose **Back to
model** or browser Back to return. Composer checks the company, process,
blueprint revisions and saved links before restoring your stop, route
choices and progress. Resume when ready. A changed route requires review.
Your camera angle stays with the company until you leave the workspace.
Timing is for presentation only.
The rehearsal does not read execution history or estimate cycle time.

The local Three.js module loads on request. A drawing and the same process
buttons remain usable without WebGL. Guided cases and time playback below
are still part of the separate study.

## Local prototype

[Try the optional company tour](../../studies/company-tour/README.md).
It includes three synthetic company adoptions. Two have guided stops. All
three support tracing the full graph in 2D or 3D, including alternate
outcomes and steps omitted from the guided path. North Manufacturing also supports the **What if…** rehearsal,
editable cost assumptions, and **Design history** across three saved sample
revisions with separate enterprise membership. The history and rehearsal
use fictional data. **Follow a case** uses the synthetic invoice trace to rehearse a hold,
partial deployment, stale evidence and a missing reporting connection.
On January 7, select **Receiving → Try a design change** to download an
editable proposal. [Review and import the draft](../../studies/company-tour/README.md#try-a-design-change)
in Composer. The handoff uses a file and synthetic data. A direct editor
link and permission checks on real observations remain future work.

## The first minute

| Stop | What a visitor sees | What they can do |
| --- | --- | --- |
| 0–10 seconds | An enterprise campus opens on a selected manufacturer. A transparent extension marks a proposed change. | Choose a company or take the guided tour. |
| 10–25 seconds | A delivery arrives. The supplier billed ten units. The warehouse recorded eight. | Follow the highlighted handoff from Receiving to Accounts Payable. Inspect the synthetic receipt. |
| 25–40 seconds | An agent flags the difference. The controller owns the decision. | Pause, inspect the evidence and open the exact review step in Blueprint. Return to the same stop. |
| 40–50 seconds | Leadership sees the objective of reducing exception time while preserving independent review. | Check whether a measured outcome exists. With no observations, show the target and missing baseline. |
| 50–60 seconds | A second receipt for two units arrives. | Compare a proposal that checks both receipts with the original rule. Ask what happens when the second receipt is reversed. |

The first tour is scripted, local and labeled **Sample data**. Show the
source for each statement. A complete receipt resolves the quantity
difference only. It never grants permission to post or pay. A missing or
reversed receipt keeps the exception open. A rejected review stops the action.

## The same model throughout its life

1. **Conceptual design.** Begin with the company objective and capabilities.
   Show the twin immediately as an outline. A starter blueprint supplies a
   baseline. A team may also start from an SOP or the process catalog.
2. **Detailed design.** Tailor roles, policies and process steps in Blueprint.
   Reveal the business core, people, apps, workflows, agents and skills as
   linked layers. Dynamics 365 can provide the foundation. An independent
   company needs no ERP mapping.
3. **Simulate.** Keep the camera fixed between Current, Proposed and Compare.
   Try a second receipt and a rejection against identical assumptions.
   Explain route differences, cost estimates and preserved controls.
4. **Build and go live.** Show a solid component only with verified deployment
   evidence for the selected target. Show manual dependencies, pending steps
   and failed deployments individually. A draft in Studio proves no operation.
5. **Operate.** Offer a tour of permitted observations. Use an explicit
   replay clock and coverage window. Mark unknown, delayed and stale sources.
   A person can inspect the exact run evidence permitted for their role.
6. **Improve.** Compare a baseline and a later snapshot, inspect other changes
   that might explain the difference, then open a local proposal. Preserve
   the operating version. A separate human review controls adoption or sharing.

## Dimensions a business user can select

The numbers are a proposed analogy to construction BIM. Use the plain
names in the interface. Each view answers a question about the selection.

| Lens | Business question | Inputs and limits |
| --- | --- | --- |
| 3D · Structure | Where does this work happen? | Enterprise, legal entities, shared services and capabilities. Distinguish conceptual rooms from known physical sites. |
| 4D · Time | What changed since go-live? | Dated revisions and snapshots from [model history](model-history.md). Identify gaps and distinguish proposal dates from observed events. |
| 5D · Cost | What would a resolved exception cost? | Labor minutes × hourly rate ÷ 60, plus allocated software and usage costs, divided by resolved cases for the same period. Show assumptions, currency and missing rates. No ratio for zero cases. |
| 6D · Intelligence | Who does the work and who decides? | Show people, agent objectives, workflow calls, skills, apps and approvals together. Support an agent invoking a workflow and a workflow invoking an agent. |
| 7D · Operations | Where is work waiting? | Case volumes, queues, elapsed time and evidence coverage. Keep a sample replay distinct from observed operations. |
| 8D · Risk | Which controls could fail? | Highlight role conflicts, missing review, unresolved bindings and configuration drift. Link to evidence for each warning. |
| 9D · Strategy | Which business result depends on this step? | Traverse goals, OKRs, capabilities, processes and measures both ways. Separate target, baseline and observation. |
| 10D · Simulation | What if we changed the rule? | Replay explicit scenarios against pinned revisions. Show changed decisions, assumptions and uncertainty. Keep predicted effects separate from measured results. |

Start with one lens. Allow a second when scope, units and dates are compatible.
Combine Cost with Intelligence for cost per reviewed case, Time with Operations
for before and after, or Risk with Intelligence to inspect approval boundaries.
Do not infer savings or causation from an animation.

## Navigation and visual language

- Leave Explorer and the editable Blueprint available. Switch views with
  company, revision, selected object and scenario intact. Restore the last
  camera when returning. Put the tour and fit controls within one action.
- Use an architectural cutaway with warm materials and a quiet background.
  Keep the route and the selected exception prominent. Show one inspector.
  Pair wireframe, translucent and solid treatments with text. Pair amber
  with an alert icon. Never use motion or color as the only signal.
- Zoom from enterprise to company to capability to process step. Give shared
  services one identity with multiple links. Use distinct relationships for
  ownership, joint ventures and work shared between legal entities. A team
  working remotely can use capability spaces without invented facilities.
- Offer play, pause, back, skip, transcript and free exploration. Later
  narration must follow the same evidence as the inspector. Respect reduced
  motion and provide direct jumps. Keep every task possible without a pointer,
  audio or WebGL. Never run an external action from a tour stop.

## Delivery and decision gates

| Phase | Deliverable | Evidence to proceed |
| --- | --- | --- |
| [Explore #144](https://github.com/seangalliher/blueprint-composer/issues/144) | A local, optional prototype with a synthetic manufacturer and a service company. A derived scene, accessible list, linked blueprint and one guided path. | Check identity across all views, narrow layouts, keyboard, reduced motion, WebGL failure and absence of network calls. Run the independent comparison below. |
| [Simulate #145](https://github.com/seangalliher/blueprint-composer/issues/145) | Time, cost, intelligence and risk comparisons using saved scenarios. | Replay split receipts, reversals and rejections. Verify unchanged controls, repeatable results and explicitly unknown missing costs. |
| [Operate #146](https://github.com/seangalliher/blueprint-composer/issues/146) | Scoped observations, goals, narrated stops and a path back to a new design revision. | Demonstrate partial deployment, revoked access, stale evidence and cross-company isolation. Rehearse with synthetic evidence first. |

### How we will decide if 3D helps

Use the [offline trial and facilitator guide](../../studies/company-tour/TRIAL.md) for the invoice comparison.

Retain the existing [dependency comparison](impact-study.md) for #25.
It tests a layered map. Its results cannot establish that a 3D company
tour works. Run a separate counterbalanced 2D and 3D trial on equivalent
cases, alternating the order and case. Recruit functional consultants,
process owners and operations leaders, including keyboard and screen reader
users. Record unaided answers, elapsed time, hints, fallbacks and comfort.

Ask what stopped the invoice, who can decide, which objective is affected
and whether the displayed outcome was measured. Record the moment people
understand the handoff and whether they would choose another tour.
Compare correctness first and time for correct answers second. Agree on
sample size and thresholds before testing. Require improved understanding
or faster correct tracing with no reduction in accuracy, no new approval
misunderstandings and equivalent task completion in the accessible path.
If results are inconclusive, keep the prototype outside the installer.
Record the decision and findings in #25 and #143.
