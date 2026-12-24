# Company model interaction study

Run `node design/preview.mjs` from app after installing the development dependencies and Microsoft Edge. Open `build/Composer.html` locally. The script builds a single offline file and tests the journey in headless Edge at three widths. This prototype is separate from the desktop bundle.

Explore the sample company's supplier goal. Set a target in minutes, inspect an invoice step, compare the same invoice under two price thresholds, choose a sample sandbox and review dependencies. Return from the illustrative results to the strategy. All edits last until reload. No account, storage, cloud connection or executable deployment is involved.

In **Operating model**, select a company and vary the handoffs independently.
The invoice workflow can use an inline intake agent and call a reusable review
agent. The review agent can invoke a read-only receipt workflow. Inspect the
result in Design, then review included dependencies in Build. These are
illustrative relationships only. The reviewer retains the decision.

## First-use review

Ask someone who has never used Composer to try the following without coaching.

1. Find the person responsible for the final invoice review and explain what the agent may do.
2. Decide which policy would route a 1.5% difference for investigation.
3. Choose a destination and see what happens when the agent is excluded.
4. Explain whether the results prove suppliers are being paid on time.

Record the first action, any wrong turns and whether the participant could explain the distinction between projected and measured performance. Check both ways into the experience, beginning with a company objective and beginning with an environment. Treat automated walkthroughs separately from participant evidence.

Track feedback under #114–#118. Only the invoice example is interactive. Review the information hierarchy before expanding the workflow, agent, app and company configuration surfaces.
