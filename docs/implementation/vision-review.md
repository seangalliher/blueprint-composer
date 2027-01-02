# Company Composer vision review

Use [AD-0124](../architecture/decisions/AD-0124-company-composer-vision.md) as the baseline. Review only the questions a change touches. A focused fix can use a single sentence and a test link. Product decisions require an explicit rationale.

| When | Reviewer action |
| --- | --- |
| Issue intake | Identify the user, company or enterprise scope, lifecycle step, desired outcome and whether the feature belongs in [Alpha #168](https://github.com/seangalliher/blueprint-composer/issues/168). |
| Before coding | Trace the proposed change through the model. Classify it as aligned, a known gap or a departure. Record any departure for maintainer review before implementing the affected change. |
| Pull request | Link the issue and decision, show the affected path working and document remaining gaps. Test the opposite case where an incorrect result would mislead someone. |
| Release | Walk the installed product from blueprint selection through verified operation and reopening. Compare actual results to the release gate. Record unresolved issues, owner feedback and retests. |

For managed objects, apply [AD-0127](../architecture/decisions/AD-0127-managed-company-objects.md). Can the owner change the existing object from its company model, see every affected consumer, verify what happened and reconcile uncertainty? Keep discovery separate from adoption and record which operations the adapter supports.

## Visual acceptance check

For each changed screen, compare the working app on the left with the corresponding Company Composer prototype on the right. Capture both at 1440 × 900 with the same company, selection and stage. Use synthetic examples. Record the comparison and any intentional differences in the PR. Keep private references local. Check narrow layouts, keyboard access and dark mode separately.

1. What should the owner understand within five seconds? Use that sentence as the details title. Design can use the name of the selected object.
2. Where is it happening? Keep the building, room or workflow in view. A strategy map or a deployment change list can answer a more specific question.
3. What can the owner do next? Put one primary action at the top right. Keep selection separate from editing, connection and deployment.
4. Use company terms. Remove repeated descriptions, states and buttons. Include a number only when it supports the decision and has a source.
5. Compare hierarchy, type, color and spacing visually. Automated interaction checks are still required.

For Operate, compare with Monitor in Review 10. In the isolated Summit Pumps example, label the workspace **Sample data**, show the affected room and explain the missed goal. Offer **Follow a case**. Real companies without evidence show **No results yet**, a neutral model and a next step appropriate to the actual state. Never infer a live measurement from a sample, a plan or a simulation.

For a selected process with goal reviews, check that the room and the details
title agree on the latest reported period. Each linked key result needs one
comparable operator report for the same closed period on the current revision.
Leave the room neutral for missing, conflicting or unconfirmed reviews.
Keep older reports in date order so the owner can see a recovery or a setback.
Verify the same verdict in the drawing when 3D is unavailable.

When the selected room has one comparable target, follow a case from the
report behind the headline. Select another case and a repeat visit, then
return to the same result. Keep the ordered visits separate from the design
paths. A reported step cannot establish who is waiting now. Changing the
company or revision must clear the case selection.

For **Explore a change**, choose a visited step with a responsibility.
**Improve this step** should show the current role beside the workflow.
Check how many reported cases reached that step and count repeat visits
separately. A new role assumes the same paths and makes no claim about
time saved. Save a proposed role and return to the same case. Reopen it
and record the local owner review beside the workflow. Verify that a plan
with additional changes requires the full comparison. Confirm the original
review stays linked and the operating workflow is unchanged. A proposal is a local design. It supplies
no evidence about performance after deployment.

For the **invoice limit** check (#223), select a company workflow with a
single tolerance link to its price decision. Compare the highlighted room,
both source revisions and the proposed fix with screen 6. Use the hierarchy
and workflow by keyboard. A 1% design with the 2% workflow must block draft
creation. Review the route for the $101.50 example before saving. Cancel
first, then save, reopen and verify the new local revision still needs
review. The other company and any deployed workflow must remain unchanged.
Check an ambiguous link and a missing link separately. Neither proves a
match. Only explicit links govern deployment under AD-0053. Cross-company
access (screen 17) requires a separate check.

For approval roles, give the preparer and the required approval the same
role. Also test a missing role and a separate branch with no path to the
approval. Compare the room, highlighted steps and local correction with
screen 6. Flag the clash, reopen the same revision and confirm the block
remains. Flags live in the local workspace. They send no message and carry
no authority. Move the approval to an independent role and verify the
workflow redraws and the old flag stays with the prior revision. Lane labels
describe design responsibilities only. A corrected design still needs an
independent review of actual identities and permissions under AD-0003.

Open Approval cover on an adopted process. With no report, availability
is unknown. Report a role away, reopen the room and check that the affected
approval blocks deployment. Report the role available again, then try an
absence with a replacement. The report follows that role on this company
process. It never follows a different role or company. A replacement edits
the draft until changed again. It does not schedule a return, delegate
authority or establish someone's real availability.

## Questions for reviewers

- Can a functional owner find the company, process or object in the explorer, navigate by business area or object type and return to the same selection? Does the canvas remain central? Are the same tasks available by keyboard and without WebGL?
- Does the same ID and revision resolve across hierarchy, diagrams, 3D and the ontology? Can a shared object have multiple uses without double counting? Does the current scope prevent stale or cross-company evidence?
- Can we trace the action to an accountable person, policy and business outcome? Are modeled costs and expected ROI labeled separately from operational measurements?
- Can a supported setting be inspected before build, applied within approved scope, read back and safely reconciled after interruption? Does a partial deployment remain visible?
- Which feedback loop benefits? Can the owner improve a private revision without publishing? Does community reuse preserve lineage and exclude private bindings, customer data and evidence?
- Can the model still work offline? Do public viewers remain read-only? Does a new external action require separate consent or a revised permission decision?

## When a design would drift

A **gap** is an incomplete capability with an issue and a path to the accepted design. A **departure** changes the agreed direction. Examples include creating a separate agent inventory with no process links, making Fabric mandatory or treating a simulation as a deployment receipt.

Pause the departing portion. Record the affected decision, user impact, alternatives, recommendation, migration cost and evidence. Ask the maintainer to accept or decline the change. If accepted, link the decision and update the architecture register, tests and roadmap before proceeding. Continue independent aligned work. Do not treat a green build or absence of feedback as acceptance.

## Initial review of PR #169

- **Aligned** — scoped company switching, business area and object views, contextual Finance review and separate simulated evidence. Check the desktop Home and company-design walkthroughs.
- **Gap** — legacy destinations still appear on Home. Enterprise-level strategy and complete synchronized navigation remain under [#129](https://github.com/seangalliher/blueprint-composer/issues/129) and [#167](https://github.com/seangalliher/blueprint-composer/issues/167).
- **Gap** — cross-host rendering remains under [#151](https://github.com/seangalliher/blueprint-composer/issues/151). Offline vocabulary tests do not prove a live Fabric import [#159](https://github.com/seangalliher/blueprint-composer/issues/159).
- **Release gap** — account structure review does not configure Finance. The installed sandbox journey and a working invoice process for the new company still need evidence under #122 and #168.
