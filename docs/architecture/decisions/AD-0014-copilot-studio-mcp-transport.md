---
title: "AD-0014: Copilot Studio MCP as the Native Authoring Transport"
description: Replace browser automation with the Microsoft Copilot Studio MCP server through a deterministic, allowlisted, human-gated client.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Solution architect and target-environment owner
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob 9bcbec716a3e
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: In progress (transport foundation; live authoring pending)
- Priority: P0
- Dependencies: AD-0003 human authority; AD-0005 capability-aware generation;
  AD-0012 model readback

## Context

[AD-0005](AD-0005-capability-aware-generation.md) kept a bounded browser adapter
as the authoring path because no documented authoring interface was available.
That adapter needs a Chromium debug port, a signed-in browser profile and a
manually prepared generator workflow. It reads results from the page, so a UI
change surfaces as `NATIVE_UI_CHANGED` and readback depends on the DOM.

Microsoft now publishes a Copilot Studio MCP server. The public package
`@microsoft/copilot-studio-mcp` is a local stdio bridge to a hosted, per-environment
MCP service. Verified on 2026-11-04 by running the pinned bridge (version 1.0.2)
and reading its metadata:

- The bridge starts with nine local tools and no online tools. They cover
  status, sign-in, environment listing and selection, disconnect, read-cache
  clearing and connector connection setup.
- Sign-in is a Microsoft work-account browser prompt. Status reports
  `credentialsPersisted: false`. There is no documented unattended or
  service-principal path, and the public package is fixed to the production
  service ring.
- Online tools appear only after a human selects an environment. The bridge
  instructs hosts never to choose a production environment implicitly and never
  to retry an uncertain write automatically.
- Authoring instructions come from the connected service, not from the bridge.
  The service exposes workflow and agent management tools whose actions and
  schemas are published through the service's own discovery and skills tools.
  Their exact contract is not observable without a signed-in session and is
  therefore unverified in this record.
- Creating an Agent node requires a real connection and Dataverse connection
  reference for the Agent Node connector. A placeholder is not acceptable.

## Proposed Decision

Adopt the Copilot Studio MCP server as the native authoring transport and retire
the browser adapter only after a verified parity run.

1. Run a deterministic, typed MCP client inside the Composer API. A model never
   selects, parameterizes or chains Copilot Studio tools. Process documents are
   untrusted input and must not reach a tool-calling model that holds write
   tools.
2. Launch the bridge as a pinned dependency through the current Node executable
   with a minimal environment. Never resolve it with `npx` or a floating tag.
   Check the reported bridge version against the supported set and fail closed on
   a mismatch.
3. Gate every call by tool name and, for action-dispatched tools, by action.
   Default deny, with explicit grants only: a tool's own annotations, such as a
   read-only hint, never grant access. Classify each permitted call by side
   effect: read, session, draft write, connection write, publish, run, enable
   or delete. Derive action classes from the service's own contract snapshot,
   not from guesses. Fail closed when the fingerprint of a used tool or action
   changes until a person re-runs the probe. Ignore unused tools.
4. Keep the human gates. Sign-in is the user's browser prompt. A person selects
   the environment. Production environments are refused unless an operator
   enables them explicitly and the preflight names them. Connection setup,
   publication, execution, enabling and deletion each require an exact-scope
   confirmation under the AD-0005 preflight and AD-0003 authority model. A tool
   annotation is never a substitute for that confirmation.
5. Never retry an uncertain write. After a timeout or transport error, read the
   current state through the service and reconcile before offering another
   attempt.
6. Take authoring guidance and the workflow schema from the service skills at run
   time, read through the MCP Skills extension. Each static skill file is
   verified against the size and digest the service declares, and a file that
   fails is never kept. A dynamic skill declares neither, so its text is unverified:
   the probe keeps it, marked unverified, for human review, and no code may treat
   it as verified guidance. Validate the generated definition against the
   service-provided schema before saving. Treat a schema the client cannot
   satisfy as a blocker, not a reason to improvise.
7. Add a `service-verified` link state for artifacts read back through the
   service API. It is distinct from `user-linked` and `browser-verified`.
   Fingerprint the returned definition and record the bridge version, protocol
   version and contract fingerprint in the generation manifest.
8. Select the transport with `COPILOT_STUDIO_TRANSPORT` (`browser` or `mcp`).
   `browser` remains the default until the live parity run passes.

## Alternatives

- Keep browser automation. It is fragile, needs a debug port and cannot return
  service-side validation errors.
- Call the hosted HTTP endpoint directly with our own sign-in. The public bridge
  accepts no client identifier override, so this would impersonate another
  client and is unsupported.
- Write workflow rows through the Dataverse Web API. Writes to workflow
  definitions are not a documented contract. Existing read use stays.
- Let a model drive the MCP tools. Tool choice becomes nondeterministic and
  process documents become an injection path to write tools.

## Consequences

- Authoring depends on a Microsoft service whose tool schemas can change
  independently of this repository. Fingerprinting the used subset and failing
  closed trades availability for correctness.
- The API process needs an interactive sign-in once per run. Unattended hosting
  is out of scope.
- Authoring, testing and evaluation consume Copilot Credits. The preflight
  keeps cost uncertainty visible.
- The model catalog and capability manifest can become data-driven from service
  discovery instead of static lists.
- Removing the CDP port and browser profile requirement simplifies setup and
  shrinks the local attack surface.
- The bridge package declares no license. It is a separate component that npm
  installs, so this project must never vendor or redistribute it. Revisit making
  it an optional install if a license scanner or a downstream user needs a
  dependency tree with declared licenses. That was done on 2026-11-05; see the
  amendment below.

## First Implementation Slice

- [x] Pin the bridge and verify its local tool surface and status shape with a
      contract test against the real package.
- [x] Typed session client with an allowlist policy, timeouts, error mapping and
      redacted diagnostics, tested with a fake in-process server.
- [x] Read-only capability probe that records tool and schema fingerprints and
      digest-verified service skills to a git-ignored snapshot, with human-driven
      sign-in and environment choice.
- [x] Transport switch and connection routes so sign-in and environment
      selection are explicit user actions.
- [x] Run the probe against a development environment and record the contract
      (action names, side-effect classes, workflow schema, test inputs and
      outputs). Done on 2026-11-07; see the observed contract amendment below.
- [ ] Author an unpublished review draft through the service with readback and a
      `service-verified` state; compare with the browser adapter.
- [x] Decide whether blueprint generation can use service-side test runs, based
      on the observed test input and output contract. It cannot do so for
      unpublished drafts; see the amendment below.

No publication, execution, connection setup or production-environment access is
authorized by this slice.

## Validation and Reconsideration

Validate parity against the browser adapter on the same blueprint: same agents,
models, instructions and output schema after readback. Reconsider this decision
if the service requires a client identity the Composer cannot hold, if used
tool contracts change faster than they can be reviewed, or if credit cost makes
routine authoring impractical. Re-run the probe after every bridge version bump.

## Amendment: Optional Install (2026-11-05)

Decision 2 launches the bridge as a pinned dependency. The consequences anticipated
revisiting that for a downstream user who needs a dependency tree with declared
licenses, and the project is being prepared for public release, so the bridge is now
installed on demand instead.

- The bridge is no longer a dependency of the Composer. Its version and integrity
  are pinned in a separate install project, `tools/studio-bridge`.
  `npm run studio:install --prefix app` installs that project with `npm ci` and no
  install scripts, after saying that the bridge is a separate Microsoft package that
  declares no license and is not covered by this project's license.
- The Composer's own dependency tree is fully licensed again, and a test fails if
  the bridge joins it.
- The rest of decisions 2 to 8 is unchanged. The bridge is still found at a fixed
  location, never through `npx` or a floating tag, started through the current Node
  executable with a minimal environment, and checked against the supported version
  set, failing closed on a mismatch.
- A missing bridge is its own condition, `STUDIO_BRIDGE_NOT_INSTALLED`, and the
  message names the install command. The API still starts and prints the same
  instruction. Once the bridge is installed the next request works, with no restart.
- `PBC_STUDIO_BRIDGE_DIR` can name an install somewhere else. When it is set nothing
  else is searched, so a mistake in it is reported instead of quietly running a
  different copy.
- Contract tests against the real bridge run when it is installed. CI installs it
  and requires it, so a failed install cannot make those tests skip unnoticed.

## Amendment: Observed Contract (2026-11-07)

The owner ran the read-only probe against a Sandbox environment with bridge 1.0.2
(protocol 2026-07-28, production ring). It called nothing that creates, changes,
publishes or runs anything. The snapshot stays in the git-ignored
`local-data/studio-contract/` directory. This section records the facts that the
rest of the decision depends on, in this project's words, with nothing that
identifies an environment or a person.

### Surface

The service adds five tools after an environment is selected: `discover_resources`,
`get_consumption`, `manage_agents`, `manage_workflows` and
`get_copilot_studio_skills`. The skills tool lists six skills (agent authoring,
classic upgrade, testing and credits, workflow authoring, workflow design and
workflow troubleshooting) in 29 files, and every file matched the digest the service
declared. The four dispatcher tools take `{ action, parameters }`, and the tool-level
annotations call three of them destructive, so the policy must keep classifying by
action, as it does.

`describe_actions` is served by `discover_resources`. It takes
`parameters: { tool, actions }` with at most eight action names and returns, for each
action, its input and output schema and three flags: read only, destructive and
idempotent. The management tools have no such action of their own. The first probe
called it without parameters, which the service refused with a repair schema, so the
probe now asks for every advertised action, eight at a time, and the grants for
`describe_actions` on the management tools are gone.

### Side-effect classes

| Tool | Read only | Writes, not destructive | Destructive |
| --- | --- | --- | --- |
| `manage_workflows` | `get_definition`, `get_run`, `get_run_action_content`, `get_summary`, `inspect_run`, `list`, `list_run_actions`, `list_runs`, `search`, `validate` | `create` | `delete`, `publish`, `set_enabled`, `test`, `update` |
| `manage_agents` | `get_definition`, `get_evaluation_run`, `get_evaluation_suite`, `get_publish_status`, `get_summary`, `get_upgrade_inventory`, `list`, `list_classic`, `list_evaluation_suites`, `search`, `validate` | `create`, `create_evaluation_suite`, `generate_evaluation_cases` | `delete`, `publish`, `start_evaluation_run`, `test`, `update` |
| `get_consumption` | all seven reports | none | none |
| `discover_resources` | `callable_workflows`, `connectable_agents`, `foundry_knowledge_bases`, `get_operation_schema`, `list_connections`, `read_detail_resource`, `search_operations`, `search_operations_with_schemas` | none | `browse_parameter_tree`, `resolve_dynamic_schema`, `resolve_parameter_values` |

The three destructive discovery actions are flagged that way because dynamic
resolution can call a connected system, so they stay ungranted.

### What this means for draft authoring

The Composer's draft path needs only these actions, and none of them is destructive:
`validate`, `list`, `search`, `get_definition` and `create` on `manage_workflows`.

- A workflow definition is a complete Logic Apps definition with exactly one trigger,
  plus a display name and connection bindings. The service validates and saves what it
  is given and does not generate anything, so the deterministic compile stays here.
- `validate` is read only. It checks the definition against the service's validators
  and never saves, publishes, starts or calls a connector.
- `create` saves a new unpublished workflow and returns its durable identifier, a
  revision, the edit link, the persisted definition and the validation findings. No
  separate save is needed.
- `get_definition` returns the authoritative draft, including unpublished content,
  with its revision. That is the readback AD-0012 asks for, taken from the definition
  instead of the page.
- `update` needs the revision it is editing and rejects a stale one, so a later edit
  cannot overwrite a change made in the editor.
- `list` and `search` return inventory with lifecycle state. They are bounded and say
  when they truncate. After an interrupted `create`, a search by display name should
  settle whether a draft exists, which would answer the question behind
  [#37](https://github.com/seangalliher/blueprint-composer/issues/37) without
  asking a person to look. The next probe run should confirm it.
- An inline agent is an Agent Node connector action that carries its own agent
  definition. Structured output is a JSON Schema string declared in the agent's
  settings and read back from the node's structured output. The inline model is
  optional, and when one is chosen it comes from the live model list, not from an
  example.

### Tests

`manage_workflows` `test` runs the published definition and needs the workflow to be
published and enabled already. It publishes and enables nothing. It accepts trigger
inputs, waits at most 75 seconds, and reports an unknown run instead of guessing when
it cannot match the run it started. An unpublished review draft therefore cannot be
tested through the service. Run output can be read only when the environment grants
content access, which this run did not confirm.

Agent `test` previews a saved draft and keeps a conversation identifier. Evaluation
suites hold at most 25 cases and six turns per case, case generation proposes cases
without saving or running them, and starting a run needs a connected Copilot Studio
connection. Authoring, testing and evaluation spend Copilot Credits.

### Credits

`environment_capacity` needs no parameters and answered. Its fields are an
environment identifier, an entitlement identifier, a status, the available, entitled
and used amounts, a pay-as-you-go flag and a unit. The other six reports need a UTC
date range of at most 366 days. Five also name what they cover: one agent, one
workflow, or a list of targets (up to 50 for the batch totals). `environment_insights`
covers the whole environment. They report with a delay, and a missing figure is not
zero. Inline agent usage is aggregate only: there is no per-node, per-run or daily
breakdown.

### Models

The authoring skill carries a live model list for the environment: series, display
name, provider, public status (production or retiring soon), model type, a data
retention flag, a default series of Auto, and whether Anthropic models are allowed.
Against this project's catalog dated 2026-11-04, the Sandbox environment did not offer
Claude Fable 5, Claude Fable 5.1 or Mistral Medium 3.5, and it offered six models the
catalog lacks: Claude Opus 5.5, Claude Sonnet 5.5, Claude Haiku 5.5, GPT 6 Sol,
GPT 6.1 Terra and GPT 5.6 Terra. Series identifiers mix slugs and older names, such
as `Sonnet5` and `GPT5Chat`, so authoring needs a mapping from catalog identifiers.
The workflow editor's own picker did not show GPT 5.6 Sol, which the list marks as
retiring, so the two lists can differ and must be compared before the live list
replaces the catalog.

### Decisions

1. Blueprint generation does not move to service-side test runs. A run needs a
   published and enabled workflow, costs credits, has a 75-second window and gates
   its output behind a capability that is unconfirmed. Document interpretation moves
   to the helper agents of [AD-0015](AD-0015-service-first-hosting.md), and the
   browser adapter keeps serving it until then.
2. The authoring grants, when they are added, are `validate`, `list`, `search`,
   `get_definition` and `create` on `manage_workflows`, each with exact-scope
   confirmation for `create`. Nothing destructive is granted.
3. The workflow editor's model field is still unknown at the definition level. The
   next probe step is to read the definition of one existing draft that has a model
   chosen, so the model is written the way the service stores it.
4. The next probe run should also read inventory and one definition, which needs
   grants for `list` and `get_definition`, added only when code uses them.
5. **Environment model list vs. workflow-editor picker (#40):** When connected via
   MCP, the environment's live authoring-guidance model list (`get_copilot_studio_skills`)
   governs preflight availability and retiring-soon warnings through the explicit
   catalog-ID ↔ series mapping (`app/src/domain/environment-models.ts`). When the
   browser workflow-editor transport is used, the editor's picker remains a narrower
   subset that is still verified during browser authoring; the Composer never silently
   substitutes `Auto` or another model when an environment or picker does not offer
   the chosen series, and falls back to the static catalog only when offline.
   Reopening a retained draft (`retained: true`) stays tolerant of models that have
   since left the environment list or retired.

## Amendment: Separate exact-scope approvals for publish, enable, test, and evaluation (#41)

Testing and evaluation spend Copilot Credits and can invoke connected systems, and
`manage_workflows` `test` executes only an already-published and enabled workflow
(waiting at most 75 seconds and returning an unknown run when it cannot match the
started run). The Composer therefore requires **four separate, single-use,
time-bounded, exact-scope approvals** (`app/src/domain/service-evaluation.ts`),
each bound by SHA-256 hash to `{ operation, environmentId, workflowId,
serviceRevision, blueprintId, blueprintVersion, approvedAt, expiresAt, note }`:

1. `publish-workflow` — authorizes publishing one exact revision only (does not enable or test).
2. `enable-workflow` — authorizes enabling one exact published revision only (does not publish or test).
3. `run-workflow-test` — authorizes one bounded (`<= 75s`) `manage_workflows` `test` execution of an already-published, already-enabled revision. Consumed atomically in SQLite before dispatch; `expectedRevision` is forwarded on dispatch and checked against the returned executed revision (plus post-dispatch readback) so a concurrent publication reports `revision-mismatch` rather than `matched`. An unmatched/unknown run outcome locks further test starts for that workflow until explicitly reconciled.
4. `run-evaluation-suite` — authorizes saving/running an agent evaluation suite (capped at 25 cases and 6 turns per case). Rule-based case generation (`POST /api/studio/mcp/eval-cases`) stays local and review-only (`saved: false`, `executed: false`).

No approval transfers across operations, workflows, environments, or service
revisions. Default `authoringGrants` remain non-destructive and add only read-only
run diagnostic actions (`get_run`, `list_run_actions`, `inspect_run`), imported as
measured `native-node-test` evidence (`AD-0007`) kept separate from modeled
projections. `manage_workflows` `test` stays isolated in opt-in
`approvedTestExecutionGrants`.

## Amendment: Confirmed publish of a reviewed draft (#83)

The first of the four approvals above, `publish-workflow`, is now built. The live
service (`@microsoft/copilot-studio-mcp` 1.0.2, read in a Sandbox on 2026-12-17)
documents `manage_workflows` `publish` as publishing the persisted workflow and
requesting enablement. One call takes a draft to `Activated`, which is published and
enabled, and the call takes only `workflowId`. There is no separate step that turns it
on, so a publish approval is also the approval to turn that workflow on. The
`enable-workflow` approval stays reserved for turning a published workflow on or off
later, and nothing in the app uses it yet.

How it is enforced (`app/server/studio-mcp/publish.ts`, `POST /api/studio/mcp/publish`):

1. The request carries what the person saw and confirmed: process and blueprint
   revisions, workflow, environment, workflow name and service revision. The route
   refuses unless every one of them equals what the Composer recorded for a
   **service-verified** draft of the current blueprint revision. A link a person typed
   in, a changed name or revision, or another environment is refused before any call.
2. It reads the draft back and compares it with the plan retained from creation. A
   draft that no longer matches, or is at another revision, is refused.
3. The request becomes one exact-scope `publish-workflow` approval that expires after
   five minutes. The publisher verifies it and reads the lifecycle state (`Draft` only) and
   the revision, which gives an early and precise refusal. The session sends calls one at a
   time, and the publish can wait behind another call, such as an environment listing, for as
   long as that call takes. So the checks that decide are made when the publish has its turn
   and not when it was requested. At its turn, in a callback the session runs while it holds
   the turn, the publisher reads the state and the revision again, and a draft that was
   edited or published meanwhile refuses the publish. Immediately after that, with nothing
   asynchronous before the send, the route rechecks the process, the blueprint and the
   link, so a save made while the call waited refuses it too. The approval is verified a
   last time and consumed in SQLite together with the in-flight lock, so neither a repeat
   nor a restart can reuse it. A refusal at the turn sends nothing and spends nothing.
4. It calls `publish` once, with `{ workflowId }` and nothing else, and reads the state
   back up to six times, four seconds apart. `Activated` is success. The route then reads
   the workflow back and compares it with the plan again. A workflow that no longer
   matches is reported as `published-needs-review` and is not recorded as verified. A
   catalog that changed while the workflow was being published (its link removed in
   another tab, for example) cannot be updated. The route then reports the published
   outcome as `published-needs-review` as well, and does not replace it with an error.
   The bridge caches reads for up to a minute, so every read that a decision depends on
   (the state, the revision, both comparisons with the plan, and the recovery reads) is
   preceded by the bridge's local `copilot_studio_clear_read_cache`. It is a session-effect
   tool and never reaches the service. When the bridge reports that it could not clear
   the cache, the read is not made, so the decision fails closed.
5. Only an explicit `failed` or `notStarted` answer from the service is a definitive
   refusal. It is a failure and not an uncertain write, and the approval stays spent. The
   bridge reports a lost connection, a timeout and an oversized answer as plain tool
   errors that say a write may have completed, so any other tool error is uncertain too.
   So is a timeout or a lost connection after the approval was spent, and an `accepted`
   answer where the workflow does not read `Activated`. All of these are reported as
   `STUDIO_WRITE_UNCERTAIN`, and the call is never retried on its own.
6. One record describes an unconfirmed publish: the row in `studio_uncertain_test_starts`
   under the key `publish:<environment>/<workflow>`, written in the same transaction that
   spends the approval. It survives a restart and concerns that workflow only. A publish
   does **not** close the session-wide uncertain-write latch that a timed-out `create`,
   `test` or `delete` closes. Publishing still waits while that latch is closed, and
   answers `STUDIO_WRITE_BLOCKED`, which is not offered as this workflow's recovery,
   without sending or spending anything. The reason is scope. A latch that only a read of
   one workflow can release stays closed when that workflow can no longer be read or
   attributed (its link removed, the workflow deleted, a second publish refused by the
   first one's latch), and meanwhile it blocks writes that have nothing to do with it.
7. The record frees by one rule, for a retry and for the read-only check alike: the
   workflow reads as `Activated`, whatever revision it is at, or it reads as `Draft` and
   ten minutes have passed since that attempt. Any other state keeps the block, however old
   the attempt is. The ten minutes are not proof that the service never finishes a request it
   accepted. The call is cancelled when it times out at ninety seconds, and the limit below
   bounds what a late completion can do, because the content is compared after every
   publish. The record is also freed when the service answers with its own not-found code
   (`workflow_not_found` or `flow_not_found`, never free text that reads like it): nothing is
   left that a publish could complete, and the answer is `missing`. Any other failed read keeps
   the record. `POST /api/studio/mcp/publish/reconcile` applies this by reading only and needs
   no approval. It works without a tracked link while a record exists, and answers only what
   the service reports then: `aligned` is `null` and `recorded` is `false`. A workflow that is
   still linked and still matches the plan is recorded as published. The answer also says
   whether a block still stands (`blocked`) and whether the catalog was updated (`recorded`).
8. The panel does not hold the recovery. The record is on the server, and
   `GET /api/studio/mcp/publish/unresolved?environmentId=` lists it from storage, with every
   process that links the workflow (the one that created and verified it first) and its
   name. The panel asks when it opens, when the environment or the process changes, and after
   every attempt and every check, and it shows only the answer to the last question asked. It
   offers a check in each process that links the workflow, and in all of them when none does,
   so a reload, an environment switch, a refused retry or a removed link cannot lose it. The
   panel also offers the same read-only check for every tracked draft, with or without a
   record and whatever blueprint revision it was made for, because a publish can go through
   without the catalog learning of it (the comparison afterwards could not be made, and the
   workflow now sits at another revision, so another attempt is a conflict). The publish
   route also answers `STUDIO_WRITE_UNCERTAIN` for a workflow with a record before it
   compares any revision, so a conflict that the unconfirmed attempt itself caused, such as
   the revision it published, cannot hide it. The person checks first. That frees a stale
   draft, records a published workflow, or drops a missing one, and only then is another
   attempt considered.
9. A draft can move to another revision without its content changing, for example when it
   is opened and saved in Copilot Studio to be reviewed. A publish names the revision on
   record, so it would be refused for good. `POST /api/studio/mcp/reverify` is the way back.
   It reads the draft fresh with the same drift check that a publish runs first and records
   the revision the draft is at now only when all of the following hold: the link is a
   service-verified draft, no unconfirmed publish of the workflow is on record (that comes
   first, as it does for a publish), the request names the revision that is on record, the
   draft is aligned with the plan retained for it, and the revision that the service reports
   can be held by the process record. The record changes in one transaction that compares
   the revision again, so a second request that names the old revision is a conflict, and
   when the revision differs it adds one process revision that says what moved. It publishes
   nothing, makes no approval
   and takes no part in one: the person confirms a publish afterwards, and that approval
   names the new revision as it names any other. The panel clears a ticked confirmation whenever
   it verifies again, whatever the answer is, so that the person confirms after seeing the result.
   It also ties a ticked confirmation to what it names (the draft, its revision, the environment
   and the revisions of the process and the blueprint), so the confirmation clears when any of
   them changes: when this panel verifies again, and also when another tab did and this one
   refreshes the process.

When test execution is routed in the app, it must also refuse to start while the same
workflow has a publish record. Nothing routes it today.

Known limit: the service's `publish` takes only the workflow id and cannot be pinned to a
revision. The Composer verifies the revision at the turn of the call, which is the last
moment it controls, and the content afterwards, but a change made in Copilot Studio in
the round trip between that read and the service acting on the call cannot be excluded by
this contract. It is detected after the fact and reported, never accepted silently, and
the workflow is not recorded as verified. If Microsoft adds a revision precondition to
`publish`, the call should use it.

`approvedPublishGrants` is `authoringGrants` plus `manage_workflows` `publish` and the
bridge's local `copilot_studio_clear_read_cache`. The
app's bridge session uses it. The probe and the CLIs keep `authoringGrants`. `set_enabled`,
`delete`, `update` and `test` stay denied, and `approvedTestExecutionGrants` stays
opt-in and unrouted. Nothing here runs a workflow. `publish` is a durable effect that
waits for the session latch and is left out of the effects that close it.

## Amendment: Bridge 1.0.4 and the sign-in policy (#80)

The pinned bridge moved from 1.0.2 to 1.0.4. This records what changed, how it was checked, and
the decision on the one change that touches the promises above. It was read offline from the
package first, and then checked live on 19 December 2026 in the Sandbox `Example-Sandbox`.

- **Replacing a sign-in.** `copilot_studio_connect` gained an optional `reauthenticate`, which
  replaces an existing sign-in, and the bridge now marks the tool destructive because of it. The
  Composer never sets it, and the policy refuses a call that does, whatever the grants say, so
  that a signed-in session is reused and never replaced implicitly holds in the policy and not
  only in its callers. The tool is still granted by name as a `session` tool, and an annotation
  still grants nothing.
- **Remembering a sign-in.** From 1.0.4 the bridge keeps the sign-in by default in an encrypted
  per-user cache (DPAPI, the login Keychain or libsecret) under `~/.copilot-studio-mcp/auth`,
  unless `COPILOT_STUDIO_PERSIST_CREDENTIALS` is `0`. This record promises that credentials live
  in memory only, and the Composer keeps that promise by default: `bridgeEnvironment()` always
  sets the variable, to `0` unless the Composer's own environment sets
  `PBC_STUDIO_PERSIST_SIGN_IN=1`. The bridge's own variable is never forwarded from the
  Composer's environment, so a stray value there changes nothing. Remembering is therefore an
  explicit opt-in by the person who runs the API, who then does not sign in again after each
  restart and accepts a cache on their own computer. The bridge writes nothing before a sign-in
  whatever the setting is, and a live sign-in with the default left `~/.copilot-studio-mcp`
  absent.
- **Forgetting it.** A bridge that remembers a sign-in restores it as it starts, so a disconnect
  that finds no session, as after an API restart, starts the bridge and tells it to disconnect,
  and does not return early. The bridge answers a disconnect with `persistedCredentialsCleared`,
  which is `true` when nothing remembered is left (it was `true` in both modes with nothing
  remembered) and `false` when the removal failed. A `false` is an error of its own
  (`STUDIO_SIGNOUT_INCOMPLETE`), because a sign-in that is out of memory but still on disk comes
  back with the next start: the Composer is signed out all the same, and the panel says what is
  left, shows the signed-out state even when it cannot read the state again, and tells the
  person to delete the folder or to sign in and
  disconnect again. The failure is reported even when the refresh of the tools after the
  disconnect fails too, because it is the one that outlasts a restart.
- **Everything else.** The other local tools, the protocol and the status shape are the same, and
  so are the online tools: the contract probe against the live service with 1.0.4 reported no
  added, removed or changed online tool against the baseline that was recorded with 1.0.2 the
  same day.

Live checks with 1.0.4: sign-in, environment selection and the contract check; `validate` for all
16 templates (all valid); a drift read of all 16 published workflows (all aligned); capacity and
inventory reads; and a draft made from one of the sample documents, created and read back
(`service-verified`, then aligned).

Only 1.0.4 is supported. `SUPPORTED_BRIDGE_VERSIONS` is `['1.0.4']`, the fake bridge imitates its
local tools, and a test compares the two with the installed package. After pulling, run
`npm run studio:install --prefix app -- --force` to replace an older bridge.

## Evidence

See the [Copilot Studio MCP documentation](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/copilot-studio-mcp),
the [workflow agent node documentation](https://learn.microsoft.com/microsoft-copilot-studio/workflows-experience/agent-node-workflow),
the [transport foundation](../../../app/server/studio-mcp/), the existing
[browser adapter](../../../app/server/studio-author.ts) and
[AD-0005](AD-0005-capability-aware-generation.md).

### Windows desktop opt-in for connector 1.0.4

The installed launcher offers a separate Start menu command, **Composer Studio sign-in**.
The native dialog explains that the bridge cache is shared by compatible clients under
the same Windows account. Choosing Remember is explicit. Cancel leaves the setting
alone. A missing preference means session only. The launcher reads a single per-user
DWORD under its uninstall key and passes a fixed boolean through the Tauri launcher
or browser fallback. Quiet upgrades preserve the choice. Smoke tests always opt out.
No web request, blueprint, workspace file or restore can change this preference.

The preference allows the connector to use its cache. It does not certify that a
credential was saved. Show the connector's reported persistence separately. Disconnect
clears the connector sign-in and can affect other clients. Turning off the preference
or removing Composer alone does not erase an existing Microsoft cache. Keep account
selection and environment verification distinct from authorization for any write.

### Review inline handoffs before creation

Surface the inline roles, selected model series and input chain from the
compiled definition used for read-only MCP validation. Compare the trigger,
predecessor reference, source step, output contract and resolved model with
the plan before describing a handoff. Do not return prompts, connections or
the underlying service payload. Validation does not establish editor readback
or runtime behavior. The native browser adapter uses separate field references
and still needs its own live editor evidence.
