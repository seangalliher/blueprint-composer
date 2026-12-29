# Can someone follow an invoice more easily in 3D?

Use this study for #144. The [dependency map study](../../docs/implementation/impact-study.md) answers a different question. Neither a screenshot nor a successful software test is evidence of comprehension.

## Before inviting anyone

Build the [local prototype](../../docs/implementation/spatial-company.md#local-prototype). Open dist/Trial.html directly in a browser. Give participants only that standalone file. Keep Tour.html for exploration after the trial.

Recruit first-time functional consultants, operations leaders and process owners. Include keyboard and screen reader users. Agree on the sample size, minimum meaningful improvement, accuracy and accessibility criteria and handling of incomplete sessions before reviewing any results. Assign sequences in shuffled blocks of four within each group.

| Sequence | First invoice | Second invoice |
| --- | --- | --- |
| A | North in 2D | East in 3D |
| B | North in 3D | East in 2D |
| C | East in 2D | North in 3D |
| D | East in 3D | North in 2D |

## Run both rounds

1. Explain that participation and downloads are optional. Show how to stop or discard a session. Let people use their usual access settings. Keep the two rounds on the same device.
2. Give the participant their sequence. Read the opening instructions only. Avoid explaining the process or demonstrating the model. Let them mark the handoff themselves.
3. Allow a stop, help or a switch to 2D at any time. Record assistance using the feedback checkbox. Avoid correcting answers between rounds.
4. After both rounds, ask what made the decision clear or confusing. With permission, save one JSON export locally. Reload before the next person. Track withdrawals separately as counts only. Discarding the tab does not delete prior downloads.

## Interpret the results

Open a fresh Trial.html, expand **Facilitator** and choose the original exports together. Check identical session warnings against your records. Two people could produce identical exports. Never alter timing to force acceptance. Keep files private, agree on a deletion date and share only aggregates that cannot identify individuals.

Start with all assignments, stops, assistance, fallbacks, discomfort and access paths. A 3D assignment that switched to 2D counts toward access findings only for that comparison. The unassisted comparison excludes pairs with help, interruptions or fallback. Stops remain visible. Check the sequence counts and both cases separately. North received eight of ten units and East received eight of twelve. The repeated reviewer and goal could make the second round easier.

Compare all four answers before speed. Investigate every new misunderstanding of decision authority. Paired time is measured from Start through answer submission for participants correct in both views. A negative difference means faster in 3D. Handoff timing is self-reported. Missing values are unknown. Examine **First attempt only** before interpreting paired differences. A clean first attempt still counts if the person needed help later. Check its A/B/C/D counts for uneven case assignments. Stops stay in the denominator.

Check the sequence counts again for pairs correct in both views. Balanced assignments can become unbalanced when incorrect attempts drop out of timing. If the faster view changes with presentation order, consider practice or fatigue. For example, if everyone takes 30 seconds first and 15 seconds second, the paired median can be zero even though each group is faster in the second view. Keep uncertainty visible and investigate any new authority errors before recommending a view.

Record the decision against [the agreed gates](../../docs/implementation/spatial-company.md#how-we-will-decide-if-3d-helps) in #143 and #25. Keep the study outside the installer if evidence is inconclusive.
