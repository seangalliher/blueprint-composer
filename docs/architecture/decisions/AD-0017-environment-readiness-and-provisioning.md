---
title: AD-0017 Environment Readiness and Provisioning
description: Pick a Copilot Studio environment with a readiness check, and create a Sandbox from the app through a provider interface, a reviewed allowlist and an exact-scope human approval.
status: Accepted
ms.date: 2026-12-18
---

# AD-0017: Environment Readiness and Provisioning

- Status: Accepted
- Priority: P1
- Human decision owner: Sean Galliher (@seangalliher)
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 81b250b91f253019ddadb82d324cc128f1598077
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Creating a Sandbox or Developer environment is on by default and still needs its own confirmation each time. Accepting this record creates nothing.
- Delivery status: In progress. Issues [#5](https://github.com/seangalliher/blueprint-composer/issues/5) and [#6](https://github.com/seangalliher/blueprint-composer/issues/6). Built so far (#5): the API reports the environment types it allows; the picker suggests a Developer, Sandbox or trial environment with one sentence for each environment, and a Readiness list shows signed in, environment selected, type allowed, tools online, contract verified, credit capacity and whether the workflows of the selected environment can be read (a harmless read that a person starts and that shows the count), each with what to do next. Built so far (#6): the server side of creating a Sandbox or Developer environment through `pac` (a plan, a typed single-use confirmation, one request, and finding the new environment when asked) and a section of the Copilot Studio panel that reviews the plan and confirms it, tested against a fake `pac`. Not built: region, capacity and workflow count for every listed environment (the service reports them only for the selected one), the community PPAC MCP adapter, and a live check of `pac`.
- Dependencies: AD-0014 Copilot Studio MCP transport (sign-in, contract check, exact-scope approvals); AD-0003 human authority and review

## Context

A business user who wants to try the Composer needs an environment to try it in. Today
the MCP panel lists the environments the person can reach by name and type, and
creating a new one means leaving the app, learning the Power Platform admin tools and
coming back. We want "pick an environment or create one", with everything wired up
afterwards.

What the research on 2026-12-18 found:

* The community PPAC MCP server
  ([`alimbenhelal-pro/ALM.XPP.PPACMCP`](https://github.com/alimbenhelal-pro/ALM.XPP.PPACMCP),
  MIT, .NET 9, 78 tools wrapping `d365bap.tools` and `pac`) creates **only Finance and
  Operations unified environments** (`USE` or `UDE`). Its create tool has no currency,
  language or ordinary Developer option. Its create preview (`confirm=false`) is text,
  not a check of capacity, permission or cost, and `confirm=true` needs no proof of a
  human decision. Results are text that contains JSON, errors arrive as `{"error": ...}`
  or `ERROR: ...`, and there is no wait tool, so a caller polls. Its HTTP mode binds every
  interface with any-origin CORS and no TLS, all callers share one PowerShell runspace,
  and a tool that requests credentials is annotated read-only. It is source-only (no
  package), has two stars and was last changed in March 2026.
* Microsoft's own routes do create ordinary environments: the Power Platform API
  (`POST environmentmanagement/provisioning/environments`, which takes Sandbox or
  Developer, region, Dataverse, language, currency and domain), the PAC CLI
  (`pac admin create`, `pac admin list`, `pac admin status`) and PAC's own MCP server
  (`pac copilot mcp --run`, which exposes `admin_list`, `admin_create`, `env_list` and
  `env_select`). The 202 answer of the API has no documented correlation contract.
* A Dataverse Sandbox takes minutes to create. Installing the F&O provisioning app takes
  up to a couple of hours. The community server's own 120-second timeout can stop its
  orchestration before the F&O step is queued and leave partial resources, so a failed
  create must be reconciled and not retried.
* A Sandbox needs at least 1 GB of free Dataverse database capacity. Since 2026-11-15 a new
  Developer environment must be managed, with one per person. An F&O environment also
  needs Operations database capacity and a supported region.
* The `hojurgen/dynamics-ude-agentic-factory` repository shows one way to create a
  disposable environment per release branch with GitHub federation and `pac`. It has no
  license, so only its ideas are used and none of its code or text.

## Decision

1. **Select first, and show readiness.** The picker shows what a person needs to
   choose: type, region, capacity, whether they can author, and what is already there. It
   recommends a Sandbox or Developer environment they can author in and says in one
   sentence why it does not suggest another. After a choice it runs read-only checks and
   reports one result. *Created*, *operational*, *eligible* and *funded* are separate facts
   and are never folded into one "ready". Selecting changes nothing in the environment.
2. **One provisioning interface, several providers.** An `EnvironmentProvisioner` offers
   `options()`, `plan(request)`, `create(plan, approval)`, `poll(operation)` and `readiness(id)`.
   Providers are tried in this order:
   1. `pac` with the person's own PAC sign-in, for a Sandbox or Developer environment.
   2. The community PPAC MCP over **stdio only**, for F&O unified environments only.
   3. The Power Platform API, once its 202 correlation is confirmed against a real tenant.
3. **The community server is used through an allowlist, a pin and a contract check.**
   Only these tools are callable: `ppac_bap_list_environments`, `ppac_bap_get_environment`,
   `ppac_bap_list_deploy_locations`, `ppac_bap_list_operations`, `ppac_bap_operation_history`,
   `ppac_bap_confirm_fno_dv_integration`, and, behind the approval below,
   `ppac_bap_create_environment`. Everything else is denied: deletion, reset, refresh, copy,
   imports, user, security and policy changes, and the tool that requests just-in-time
   credentials. Authentication stays outside the app (Az PowerShell and `pac`); the app never
   passes a secret to it. The person builds a pinned, reviewed commit locally. The app
   handshakes, fingerprints the tool schemas like the Copilot Studio contract probe, and
   refuses to run when a tool it uses is missing or has changed. A matching schema is not
   proof of trust, and the server is never bundled.
4. **Creation needs an exact-scope human approval.** A `create-environment` approval is
   single-use, expires in ten minutes, is consumed before the call, and is bound by hash to
   the provider, tenant, name, type, region, currency, language, security group and the
   plan it was shown with. The plan states the capacity it needs and what the provider says
   it costs, and says "unknown" when the provider does not say. The confirmation can only
   come from a person in the app. A preview from a provider is shown but never counts as a
   check.
5. **No automatic recovery.** A create that times out or answers ambiguously is not retried
   and nothing is deleted on its own. The app lists environments by name to see what
   exists, shows it, and lets the person decide.
6. **Wire-up is the readiness check.** After creation the app polls with backoff, selects the
   environment, verifies the service contract, reads capacity and models, and shows the
   result from item 1. Deploying templates or a process kit into it stays a separate,
   confirmed step.

## Consequences

* An ordinary Sandbox does not depend on a community server. The community server is an
  option for F&O only, and a fully optional one.
* The approval model of AD-0014 gains a second scope shape (environment parameters rather
  than workflow and revision), so the approval schema needs a tagged variant.
* Nothing is created in a real tenant by a test. Providers are exercised against a fake, and
  a live check is read-only until a person approves a specific plan.
* Capacity, quota and license failures come from the provider and are shown as it reports
  them. The app does not predict them.

## Open questions

* Which Power Platform API scopes a least-privilege sign-in needs, and the 202 correlation.
* Whether `pac copilot mcp` is supported for unattended use, since it is a first-party MCP
  server that could replace the PAC CLI wrapper.
* Tenant policy for who may create Developer and trial environments.
* How to bind the request to the approved identity instead of reading who acts before and after it,
  because `pac` has no option to choose a profile: the Power Platform API with a token held by the
  Composer's own sign-in, or `pac copilot mcp` started under the approved profile. Either would close
  the window between the two reads that the `pac` provider cannot.

## First Implementation Slice

1. The readiness result and the picker of
   [#5](https://github.com/seangalliher/blueprint-composer/issues/5), read-only,
   on top of the existing environment list, capacity read and contract check.
2. The `EnvironmentProvisioner` interface, a fake provider, the tagged `create-environment`
   approval and the plan view, with no real provider behind it.
3. The `pac` provider: read the options and build a plan. Creation stays behind the approval.
4. The community PPAC MCP adapter against a test double: allowlist, handshake, schema
   fingerprint and the text-JSON parser.

## Validation

* Readiness fixtures cover the passing case and each failing line, with the sentence that
  says what to do next.
* Approval tests cover scope, hash, expiry, single use and a replay after a restart, as in
  AD-0014.
* Provider tests with the fake cover a successful create, a refused create, a timeout and an
  ambiguous answer, and check that no call is retried and nothing is deleted.
* An allowlist test proves that every tool outside the list is denied, and a drift test proves
  that a changed or missing tool stops the adapter.
* No automated test creates a real environment. A live check lists environments and reads
  capacity, and a creation happens only after a person approves one specific plan.

## Amendment: What The First Provisioning Slice Builds (2026-12-20)

The first slice of [#6](https://github.com/seangalliher/blueprint-composer/issues/6)
builds the server side with the `pac` provider, and it applies the decision in these ways.

* **A provider only reports readiness and creates.** `EnvironmentProvisioner` has `readiness()`
  (is the tool installed, who is it signed in as, what stands in the way) and
  `create(request, expected)` (accepted, refused or uncertain). It has no `plan` and no `poll`: the
  service builds the plan, and it finds the new environment in the list of environments of the
  account that is signed in to Copilot Studio, which is where the environment has to appear before
  the Composer can use it. That reads one thing that is already tested and does not parse the
  output of `pac admin list`, which the Composer has not seen on a live tenant. A provider is
  chosen by the operator and never by the request.
* **A confirmation, not a separate approval record.** A reviewed plan is held in memory for ten
  minutes, with its hash. The confirmation names the plan, repeats its hash and has the person
  type the name of the environment exactly. Just before the request is sent the plan is checked
  again (it has not expired, nothing it was made for has changed), then the confirmation is spent
  in the record of spent approvals that the publish approvals use (`create-environment`), then the
  provider is called once, and a plan that was spent cannot be found again. Plans are not kept
  across a restart, so a replay after one has nothing to spend. One confirmation is handled at a
  time and another that arrives meanwhile is turned away as busy, not queued, so nothing is run
  later for a page that has gone; a page that has gone before the confirmation is spent ends the
  request and nothing is sent, and after it is spent the request is sent and what became of it is
  kept whoever is still waiting.
* **Who acts is pinned as far as the tool allows.** The plan carries who `pac` acts as (account, tenant
  and directory identity, read from the exactly named lines of `pac auth who`, so a name that a
  person gave to a profile cannot stand in for the account) and who the Composer is signed in to
  Copilot Studio as (account and tenant, read with the list of environments, while holding the lock
  that sign-out and environment changes take, and checked again after the list). It is blocked
  unless the two match, or when the tenant of either is not known. An environment made as one
  account, or in one tenant, may not be visible to the other, and then it would never be found.
  There is no override. `pac admin create` acts as whichever profile is active and has no option to
  choose one, so the provider reads who that is immediately before it sends the request, sends
  nothing when it is not who the plan names, and reads it again afterwards; a difference that is
  still there afterwards is reported as uncertain. Two reads cannot see a profile that is switched
  away and back in between, and the plan tells the person not to select or add a profile while the
  request is being sent. These checks are against running as the wrong profile by mistake, and not
  against another process of the same user, which can run `pac` as that user can. A way that binds
  the request to the identity (a token held by the Composer's own sign-in for the Power Platform
  API, or `pac copilot mcp` started under the approved profile) would close the window, and is an
  open question.
* **What the page says about the sign-in is tied to the sign-in that it was read under.** The status of
  the connection never carries the tenant, so the account alone cannot show that the same account name
  has been signed in to another tenant, as a guest account can be, from another tab. The status and the
  overview therefore both carry a key of the sign-in: a keyed hash of the account and the tenant, made
  with a secret that lives as long as the API runs, so it is the same for one sign-in, differs for
  another, and says neither. The panel claims nothing that it read about the sign-in, and takes no
  request, while the key of the status that the page shows is not the key that the overview was read
  under, and claims it again when the two agree. A reading that could not say who was signed in carries
  no key and claims nothing of the sign-in, as before. The server still checks who is signed in when a
  plan is made and when a confirmation is spent, whatever the page showed.
* **No same-named environment, and a complete list.** A name that is in use is a blocker, and
  names are not unique in Power Platform, so it is checked again, in the list of the account, just
  before the request is sent. A list that the bridge says is not complete (`tooManyEnvironments`,
  `unreadableEntries`) is never taken for a list with no such environment: it is a blocker, and
  it is not an answer to a look for the new environment either.
* **Finding the environment is only as sure as what the provider says.** The Composer looks
  only when asked, and only under the account and tenant that made the request: the list says who
  it was read as, and a list that was read as another is not used. One look is made at a time for
  an operation, and a request that arrives while it is made waits for it and makes no other. When
  the provider's answer labels exactly one identifier as an environment's (the label has to start
  the word, so `previousEnvironmentId` is not one), only an environment with that identifier is
  the new one (`id`), and only when its type is not shown to be another than the requested one;
  another with the name is not, even when it is the only one, because it may be somebody else's
  and the one that was named may not be listed yet, and after ninety minutes such an environment
  is reported as ambiguous. When the answer labels several, none is taken for the one that was
  made. Without a labeled identifier, an environment is the new one when it is the only one with
  the name and the type that was requested (`name`), and the Composer says that it cannot prove
  it. Anything else with the name is shown as ambiguous. A name that has the shape of an
  environment's identifier (or `Default-` and one) is searched for by all of it but its last
  character, because the bridge reads such a query as a lookup by identifier and not as a name,
  and the exact name is checked afterwards.
* **An outcome is only a refusal when nothing was sent.** `pac` exits with an error both when it
  could not send the request and when it could not read the answer to one that it sent, and its
  output is not a structured answer that tells them apart, so a failure after it started is
  reported as uncertain. Only what is known to have sent nothing (it could not be started, or it did
  not act as the identity of the plan) is a refusal.
* **A wait for the connection is bounded, and the deadlines follow from the waits.** A read of the
  environments, a selection and a sign-out wait for the connection for at most a minute and are then
  refused as busy, and what was refused is never run later; once it has started it is not stopped.
  Every wait on the bridge has a limit of its own, the start of a bridge that is not running is
  counted in the time that a read holds the connection, and the deadlines that the routes ask the
  server for are worked out from those same numbers (`studio-mcp/budgets.ts` and
  `provisioning/budgets.ts`), so that a route cannot end a request that the waits behind it can still
  answer. A person can stop waiting for a request that has not been found, which says that the
  outcome is not known, sends nothing and lets another request be made.

Also decided: creation is on by default for Sandbox and Developer, because the confirmation is
the control, and an operator turns it off with `PBC_PROVISIONING_TYPES=none`. Only a type where
authoring is allowed too is offered. A request whose outcome is not known (`pac` ran out of time,
was stopped or reported an error after it started, who it acted as changed or could not be read,
or the process ended while it was being sent) is reported as uncertain and is never sent again, a
request that is not found after ninety minutes is reported as such, and nothing is deleted. While a
request is waited for no other creation starts.

Not yet built: the community PPAC MCP adapter for Finance and Operations environments, and a live
check. The arguments of `pac admin create` (`--async`, `--json`) follow the documentation, and
`pac auth who` follows the output of an installed `pac` 2.3.2; neither has been run against the
tenant of the Copilot Studio sign-in, because the `pac` sign-in on the machine used for
development is for another tenant and has expired. Until that live check, a refusal from `pac` is
shown as it is and nothing is assumed to have been made. The bridge tells an agent that uses it
not to provision environments on its own. That does not apply here: the environment is made by
`pac`, not through the bridge, and only after a person confirms a plan.

## Read-only comparison

Showing the environment list must never probe each tenant or change selection.
Only display capacity or workflow totals for the active environment in the current
connection. Mark other entries as unchecked. If the bridge omits explicit default
or author access information, display that gap. Treat a successful read as evidence
of connectivity only. A suggested sandbox is a candidate for checking, never proof
of write access. Suppress recommendations with known blockers.

## Loss of the active target (#5)

A connection status alone cannot establish that the current account can still
see the environment. If the directory omits it or cannot be read, withhold
readiness and discard cached capacity, workflow counts and inspection data.
Do not interpret this as deletion or a particular permission change. Require
a fresh directory result for the same ID and new explicit reads for counts.
A failed connection refresh also invalidates the displayed session.
