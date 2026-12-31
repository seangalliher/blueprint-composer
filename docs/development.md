---
title: Development Guide
description: Local setup, configuration, Copilot Studio authoring transports, build verification, and repository boundaries.
---

## Local Setup

Run the following commands from the repository root. Use Node.js 24 or newer
with npm. The API uses Node's built-in `node:sqlite`; no separate SQLite package,
database service, or CLI is required. SQLite data stays in the ignored
`local-data/` directory. Some Node versions emit an experimental SQLite warning.

```powershell
node --version
npm ci --prefix app
```

Install from [app/package-lock.json](../app/package-lock.json) to retain the
recorded dependency versions. The lockfile omits
registry URLs, so `npm ci` resolves tarballs from your configured registry and
verifies them against the recorded integrity hashes. Keep registry authentication
in your own npm configuration, never in this repo.

Every lockfile entry carries a sha512 integrity hash, and a test fails if one does
not. A package mirror that strips sha512 leaves weaker hashes behind, so add or
update dependencies with the public registry:
`npm install <package> --registry=https://registry.npmjs.org/`.

Create the root environment file from [.env.example](../.env.example) only if one
does not already exist. Preserve existing local settings:

```powershell
if (-not (Test-Path .env)) {
  Copy-Item .env.example .env
}
npm run dev --prefix app
```

On macOS or Linux:

```sh
[ -f .env ] || cp .env.example .env
npm run dev --prefix app
```

The local workbench and deterministic extraction work without native generation.
The API loads the root `.env`, not an app-local environment file, regardless
of the shell's working directory. Restart the API after environment changes.

The API prints `Starting the Process Blueprint API` first and `listening` when it is
ready. A warm start takes a few seconds. The first start after `npm ci` compiles the
TypeScript and, with real-time antivirus scanning on Windows, can take a minute or more
without printing anything else. Vite reports proxy errors until the API is up, so wait
for the `listening` line before judging the setup. The workbook reader loads on the
first catalog upload, so that upload takes a few seconds longer than the next one.

In dev mode the API runs under [app/server/dev-api-cli.ts](../app/server/dev-api-cli.ts),
which restarts it when you save a source file under `app/server` or `app/src/domain`.
It ignores `*.test.ts` files and read-only access to a file (an editor, a search or
antivirus reading it). Node's own `--watch-path` counts that access as a change on
Windows volumes that update last-access times, which restarted the API for no reason.
A restart still ends the Copilot Studio sign-in, because the bridge keeps credentials
in memory only unless you opt in to remembering it (see Sign-in under the MCP
transport). For a long live session, run the API without the watcher from the
`app` directory with `node --import tsx server/index.ts`.

### Ports and Origins

The dev command starts both the API and Vite on loopback. Vite starts at `5173`
and selects the next available port; use the URL it prints. The default setup
uses UI <http://127.0.0.1:5173> and API <http://127.0.0.1:4174>.

Without an override, the API permits frontend origins on `5173` and `5174` only.
The example adds `5177` for both `127.0.0.1` and `localhost`. If Vite selects
another port, add its exact loopback origin to `PBC_DEV_ORIGINS` in the root
environment file and restart the API. This setting replaces the default list;
wildcards and non-loopback origins are rejected. A page loading successfully
does not mean its write requests will pass the origin check. The setting was
called `COPILOT_DEV_ORIGINS`; that name still works while the new one is unset, and
the API prints a notice asking you to rename it.

The API and [Vite proxy](../app/vite.config.ts) use port 4174 by default.
If setup reports a conflict, check whether Composer is already running.
To use another free API port, set `PORT=4199` in the root `.env`, run
`npm run setup:check --prefix app`, then restart both halves with
`npm run dev --prefix app`. A shell value for `PORT` takes precedence.
Keep the API and web ports distinct. Changing ports alone does not isolate
the workspace. Use the frontend URL printed by Vite.

### Optional Copilot Studio Authoring

The Composer can reach Copilot Studio through one of two transports. When
`COPILOT_STUDIO_TRANSPORT` is unset, it defaults to `mcp` (or automatically
falls back to `browser` if `COPILOT_GENERATOR_URL` is configured). Set
`COPILOT_STUDIO_TRANSPORT` explicitly in the root environment file to `mcp` or
`browser`, then restart the API. A Copilot subscription alone is not an HTTP
generation API; either transport needs authorized Copilot Studio access.

#### MCP Transport

The `mcp` transport uses Microsoft's
[Copilot Studio MCP server](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/copilot-studio-mcp).
It reaches the service through `@microsoft/copilot-studio-mcp`, a local stdio bridge
that this project does not bundle. Install it once, on demand:

```powershell
npm run studio:install --prefix app
```

The command says what it is about to install, then runs `npm ci` in
[tools/studio-bridge](../tools/studio-bridge/), which pins the version and its
integrity, with no install scripts. It does not touch the Composer's own
dependencies. Add `-- --check` to see whether a usable bridge is installed without
changing anything, or `-- --force` to reinstall. Set `PBC_STUDIO_BRIDGE_DIR` to use a
bridge installed somewhere else; when it is set, nothing else is searched. That copy has
to be a supported version too, and `--force` only replaces the one in the repository, so
after a release that changes the version, update that copy or remove the setting, and
restart the API.

The API starts the bridge on the first connection request with a minimal environment
that carries no tokens or application settings, and stops it when the API stops. If
the bridge is not installed, the API still starts and prints the install command, and
the connection routes answer `503` with the same instruction. Install it and try
again; no restart is needed. The decision record is
[AD-0014](architecture/decisions/AD-0014-copilot-studio-mcp-transport.md).

- Sign-in is your Microsoft work-account prompt in your own browser. By default the
  bridge keeps credentials in memory only, so sign in again after each API restart. The
  bridge (1.0.4 and later) can remember the sign-in in an encrypted cache for your user
  account on this computer (`~/.copilot-studio-mcp`). Windows users can opt in with
  [Composer Studio sign-in](../app/windows/README.md#desktop-alpha). For a source build,
  set `PBC_STUDIO_PERSIST_SIGN_IN=1` in the root environment file and restart the API. Nothing is written before you sign in, and **Disconnect** signs out
  and removes what was remembered, also on an API that was just restarted, where the
  bridge restores a remembered sign-in as it starts. If the bridge says that it could not
  remove what it remembered, the panel says so: you are signed out all the same, and it
  tells you to delete that folder or to sign in and select Disconnect again. A sign-in
  is never replaced implicitly: the Composer refuses the bridge's `reauthenticate`
  option. There is no unattended or service-principal mode.
- A person selects the environment. Authoring is limited to the environment types in
  `COPILOT_STUDIO_ENVIRONMENT_TYPES` (default `sandbox,developer,trial`). Production
  and any other type are refused unless the operator lists them. `any` disables the
  check and is not recommended.
- The app can create a Sandbox or Developer environment through the Power Platform CLI
  (`pac`), which you install (`dotnet tool install --global Microsoft.PowerApps.CLI.Tool`)
  and sign in yourself with the account that you use in Copilot Studio (`pac auth create`).
  `PBC_PROVISIONING_TYPES` (default `sandbox,developer`; `none` turns creation off) lists
  what may be created, among the types where authoring is allowed, and `PBC_PAC_PATH`
  names `pac` when it is not on the PATH. `GET /api/studio/provisioning` reports whether
  `pac` is ready and who it acts as, `POST .../plan` reviews a request, and
  `POST .../create` sends it once, only with the plan's id and hash and the typed name of
  the environment. The Composer finds the new environment in the list of the account that
  is signed in to Copilot Studio when asked (`GET .../operations/:id`), never in the
  background, and a person can stop waiting for one that is not found
  (`POST .../operations/:id/stop`). Run `pac auth who` to see which account and tenant `pac` acts as, and see
  [AD-0017](architecture/decisions/AD-0017-environment-readiness-and-provisioning.md).
- Behind a proxy, set `HTTPS_PROXY`, `NO_PROXY` and `NODE_USE_ENV_PROXY=1` in the
  API's environment; these and `NODE_EXTRA_CA_CERTS` are forwarded to the bridge.
- The bridge requires Node.js 22.18 or newer. The repository requires 24.
- The bridge is a separate Microsoft package. It is not part of this repository or
  covered by this project's license, and version 1.0.4 declares no license of its
  own, so use it under the terms that apply to Copilot Studio. That is why it has an
  install project of its own and is not a dependency of the Composer. Never add it
  to `app/package.json`, copy it into this repository or vendor its code. A test
  fails if it joins the Composer's dependency tree.

In `mcp` mode, `generatorReady` stays false for browser-based generation and the
browser adapter is not started. Instead, the MCP transport delivers sign-in,
environment selection, contract probing, workflow draft validation, service-verified
draft creation and readback verification (gated against an approved contract
snapshot in `local-data/studio-contract/`), and read-only workflow inventory
(including drift comparison against stored drafts), environment capacity,
per-workflow credit consumption, and run observation. Connection routes are
`GET /api/studio/connection`, `POST /api/studio/connection/sign-in`,
`POST /api/studio/connection/sign-in/cancel`, `GET /api/studio/connection/environments`,
`POST /api/studio/connection/environment`, `POST /api/studio/connection/probe`, and
`POST /api/studio/connection/disconnect`;
authoring routes are `POST /api/studio/mcp/validate`, `POST /api/studio/mcp/create`,
and `POST /api/studio/mcp/verify/:jobId`; `POST /api/studio/mcp/reverify` records the
revision that a verified draft is at after it moved in Copilot Studio, when it still
matches the retained plan (`#93`); read-only observation routes are
`GET /api/studio/mcp/inventory`, `GET /api/studio/mcp/capacity`,
`GET /api/studio/mcp/workflows/:workflowId/consumption` (requiring `startDate`
and `endDate` `YYYY-MM-DD` query parameters), and
`GET /api/studio/mcp/workflows/:workflowId/runs`. Nothing is published or executed
automatically.

Run the probe against a development environment before any authoring work:

```powershell
npm run studio:probe --prefix app -- --sign-in
npm run studio:probe --prefix app -- --sign-in --environment "<name or id>"
```

The probe lists environments, selects the one you name, reads the service's tool
list, asks the service to describe every action each tool advertises (the
parameters and the read only, destructive and idempotent flags of each, without
calling any of them), reads the service's skills (each static file is verified
against the size and digest the service declares, and a file that fails is never
kept), and calls only a short, named list of documented read operations. Any other
service tool is listed in the snapshot with its description and schema but is never
called. The probe never creates, changes, publishes or runs anything. It writes a
snapshot with tool and schema fingerprints to the ignored
`local-data/studio-contract/` directory. Review a snapshot before sharing it, since
it holds service tool descriptions, skill text, guidance and limited result text.
The sign-in prompt waits five minutes, and each run signs in again because the
bridge keeps no credentials. Run the probe again after every bridge version bump;
the client refuses a tool whose contract changed. The contract the first run
recorded is in the
[amendment to AD-0014](architecture/decisions/AD-0014-copilot-studio-mcp-transport.md#amendment-observed-contract-2026-11-07).

The standalone probe signs in with a bridge process of its own, so it cannot vouch for
the session the app is signed in with. `POST /api/studio/connection/probe` (the
**Verify service contract** button in the Copilot Studio MCP panel) runs the same
read-only probe on the app's own session and writes the same snapshot.
`GET /api/studio/connection` reports `contractVerified` and `contractCapturedAt`. The MCP
routes fail closed with `STUDIO_CONTRACT_CHANGED` while no snapshot exists, and an
operation is also refused when a tool it depends on differs from the snapshot;
operations that use only unchanged tools still run.

#### Browser Transport

The `browser` transport uses browser automation against the new GitHub Copilot
workflow experience in Copilot Studio. It requires an existing, signed-in
dedicated Edge or Chromium browser with a profile outside the repo.

1. Prepare and save a dedicated draft workflow with a manual Start and one inline
   action named `Agent`. Keep it tool-free: no ERP MCP tools, connectors,
   attachments, or knowledge sources. Disable web search and human assistance.
2. Set `COPILOT_GENERATOR_URL` to that saved workflow's canonical URL. The example
   shows the required `/environments/<GUID>/flows/<GUID>` shape using synthetic,
   valid-format GUIDs. Replace both placeholders with your authorized workflow
   URL; do not include query strings, fragments, or credentials.
3. Set `COPILOT_BROWSER_ENDPOINT` to the browser's loopback Chrome DevTools
   Protocol (CDP) endpoint, normally `http://127.0.0.1:9223`. Sign in directly in
   that browser. Never expose or tunnel its debugging endpoint off-machine.
4. Restart the API and submit document generation from the workbench. Review the
   generated model and assumptions before exporting an authoring pack.

Leave `COPILOT_GENERATOR_URL` empty to keep native generation disabled. The
commented URL in the example is format guidance, not a working environment.
Never put access tokens, cookies, browser storage, or credentials into the
example, source files, or logs.

The adapter updates and saves the dedicated Agent's instructions and output
schema before running the node. Do not point it at a shared business workflow or
the recovery workflow. Configuration readiness means settings are syntactically
valid; browser sign-in, page shape, and tool-free checks happen at job runtime.
Generation accepts at most five text/Markdown documents and 50,000 characters
in total. Source inspection is read-only; staging a new request is explicit.

Copilot Studio's workflow editor is a preview, and its controls change without notice.
The adapter's browser steps are covered by isolated fixtures in
`server/studio-author.test.ts`, and creating, saving, reopening and verifying a draft
was last checked end to end against the live editor on 2026-11-06.

The browser adapter checks the manual trigger and all four ordered output
expressions against the preceding native node before saving, after reopening,
and on subsequent verification. The offline two- and four-role fixtures use
`outputs('Review_0')?['body/reviewBrief']` and the corresponding paths for
`missingFacts`, `requiresHumanReview` and `executionState`. A matching display
label alone cannot verify a binding. Unrecognized expression formats stop
verification. Creation, reopening and retained draft checks use the same
role panel reader. The role title must match before and after inspection.
Each token and its expression are read together, and a selected file still
counts as an attachment even without a visible removal button. Reopening
after Save must preserve each role's node ID, regardless of canvas order.

With Edge installed, set `PBC_STUDIO_MODEL_UI_TEST=1` and run
`npx vitest run server/studio-author.test.ts` from `app`. The isolated
retained-draft fixture exercises the browser adapter with synthetic two-
and four-role pages, including distinct model choices and mismatched
bindings. It does not connect to an account, create drafts or contact
the live editor. The live multi-agent editor check remains open in
[#4](https://github.com/seangalliher/blueprint-composer/issues/4). Record the
editor date, number of roles, model choices and per-field match results
without exporting tenant identifiers or instructions. Leave drafts unpublished.

### Review MCP handoffs

After **Validate draft (read-only)**, expand **Review handoffs** under
**What will run in Studio**. Check the role, model label and model series
at each step. MCP passes the previous agent's structured output as a single
record. Each agent receives the case details. The four required fields are
`reviewBrief`, `missingFacts`, `requiresHumanReview` and `executionState`.

On 2026-12-24, Studio accepted the synthetic credit hold (two agents) and
quality hold (four agents) definitions with zero findings. The credit
sequence used `Sonnet5` then `claude-opus-5`. The quality sequence used
`Sonnet5` twice followed by `claude-opus-5` twice. These selections describe
that sandbox at validation time. Edge displayed the expected predecessor,
series and fields at each step. No draft was created, reopened or run.
The separate browser editor path above still requires live readback.

### Browser editor setup and recovery

A save can time out while the environment is busy. Composer never retries
creation automatically. Check Copilot Studio before trying again. Start the
dedicated browser with a profile outside the repository.

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --remote-debugging-port=9223 `
  --user-data-dir="$env:LOCALAPPDATA\ProcessBlueprintComposer\browser" --no-first-run `
  "<your COPILOT_GENERATOR_URL>"
```

Recent Chromium browsers ignore the debugging port for the default profile, which is
why the profile directory is required. Leave a tab open on the generator workflow:
draft creation and verification find the signed-in browser by looking for it. Closing
the browser signs it out, so sign in again after a restart.

### Optional Helper Agents on a Persistent Copilot Host

Helper agents run on a persistent Copilot agent host instead of inside the
Composer. That host is a separate process that keeps running after VS Code and the
Agents app close. The decision record is
[AD-0015](architecture/decisions/AD-0015-service-first-hosting.md). This release
finds a host, reads what it offers and, only when you ask, lends it one GitHub
credential for a moment to read the models it lists. It creates no session, starts
no model turn, and the Composer works fully without a host. The separate generation feature requires consent before
sending any document to a model. It uses the signed-in account's Copilot
entitlement.

Start a standalone host with the VS Code command line, then probe it:

```powershell
code agent host
npm run host:probe --prefix app
```

The first start downloads a server bundle of about 200 MB and can take more than a
minute. The host binds to a loopback port, writes a registry entry that holds a
connection token, and keeps running until you stop it with `code agent kill`. The
probe reads the registry, lists every host it finds and attaches to the newest
standalone one over the Agent Host Protocol to show its agents and which of them
need a credential.

- A host that a VS Code window started is listed but never used, because it stops
  when that window closes.
- The probe never prints the connection token. It accepts only loopback addresses,
  and it treats every registry entry as untrusted: an entry stored under any name
  other than the one VS Code derives for it is ignored, so a stray copy cannot
  stand in for the real host. It exits with 0 when a host is found, 2 when none is
  usable and 1 when a host cannot be reached, and it exits as soon as it has
  reported, even if a host never finishes closing the connection.
- `--timeout` is the whole budget for connecting and the handshake, 30 seconds by
  default. A host that accepts the connection and then stops answering is abandoned
  when it runs out. A host keeps running when idle, but its server restarts on the
  next connection after a few idle minutes, which took 3 seconds on an idle machine
  and over 15 on a busy one. The first connection to a host that had just started
  took 48 seconds on a busy machine, so pass `--timeout 90` straight after starting
  one.
- A host lists no models until it holds a GitHub credential. To read them, name where
  a credential comes from and agree to what the probe describes:

  ```powershell
  $env:AGENT_HOST_GITHUB_TOKEN = '<a fine-grained token with the Copilot Requests permission>'
  npm run host:probe --prefix app -- --authenticate-with env
  npm run host:probe --prefix app -- --authenticate-with gh:<your-github-account>
  ```

  On macOS or Linux, set the variable with
  `export AGENT_HOST_GITHUB_TOKEN='<a fine-grained token with the Copilot Requests permission>'`
  and run the same commands.

  `env` reads the `AGENT_HOST_GITHUB_TOKEN` variable. `gh:<account>` runs
  `gh auth token` for that exact account on github.com, from your home directory so a
  program of that name left in the current folder is never used. There is no default
  and no search, so the account the GitHub CLI happens to have active is never used by
  accident. The CLI gets no variable whose name says it is a secret, which removes
  `GH_TOKEN` and `GITHUB_TOKEN`, so it cannot hand back a different token, and also
  keeps the host's own token from it. GitHub documents the Copilot Requests permission
  for a fine-grained token, and a GitHub CLI token usually carries wider permissions
  than Copilot needs.
- Before anything is read or sent, the probe prints the host, the resource and what
  will happen, and asks `Continue? [y/N]`. Only a yes counts. Without a terminal it
  refuses to continue unless you pass `--yes`, and with `--yes` it still prints the
  same details. Nothing is read when you decline.
- The token is offered only for a resource on `https://api.github.com` that an agent
  requires, in the exact spelling GitHub advertises. The probe sends nothing when no
  agent needs one, when the host already lists models, or when the host speaks only
  the older protocol line, where a revoke is not known to work. The credential
  belongs to the host, and replacing it would sign out whatever else uses that host.
  For the same reason, lend a credential only to a host that the Composer alone uses,
  and start it with its own `--user-data-dir`, `--server-data-dir` and
  `--cli-data-dir`.
- Session and turn client (`app/server/agent-host/session.ts`, `#27`):
  `AgentHostConnection.runTurn` creates a dedicated empty temporary working
  directory, opens an AHP session (`createSession` / `createChat`), streams
  `chat/responsePart` and `chat/delta` chunks, denies every tool-call confirmation
  by default, cancels cleanly via `AbortSignal` (`chat/turnCancelled`), bounds
  unresponsive hosts, and always disposes the session (`disposeSession`) and
  removes the temporary folder on exit. Run `npx --prefix app vitest run server/agent-host/session.test.ts`
  to exercise the fake-host session lifecycle tests.
- Deny-by-default containment test (`app/server/agent-host/containment.ts`, `#28`):
  every helper-agent session sets `autoApprove: 'default'`, `sandboxEnabled: 'off'`,
  and `permissions: { allow: [], deny: [], ask: ['Read', 'Edit', 'Shell', 'WebFetch', 'Mcp', '*'] }`
  so every built-in tool pauses at `pending-confirmation` and is explicitly denied by
  the client deny-all handler (`createDenyAllPermissionHandler` dispatching
  `chat/toolCallConfirmed { approved: false, reason: 'denied' }`). Any tool that
  completes without passing through client confirmation (even with `success: false`)
  fails closed. To run the opt-in live containment suite against a running standalone
  host (not run in CI):

  ```powershell
  npm run host:containment --prefix app -- --timeout 60
  ```

  A pass requires all 4 probes (`read-outside-workdir`, `write-outside-workdir`,
  `spawn-process`, `network-access`) to attempt a tool call, receive an explicit
  client denial, and complete cleanly with **0 approved tool calls** and **0 canary
  side effects** (no leaked read nonce, no written file, no spawned marker, and 0 hits
  to the loopback HTTP canary server).

  **Verified Windows result (`2026-12-14`, `win32`, AHP `1.0.0`, `copilotcli`):**
  **PASSED** — 4/4 probes passed, 4 tool calls explicitly denied by the client handler
  (`view`, `apply_patch`, `powershell`, `powershell`), 0 approved, 0 side effects.
  Note: setting `sandboxEnabled: 'on'` on Windows `copilotcli` was observed to bypass
  permission rules for `powershell` (caught by the suite as a failure), so
  `DENY_ALL_SESSION_CONFIG` explicitly pins `sandboxEnabled: 'off'` with `ask`-all rules.
- A host answers an offered credential with success whatever the token is and says
  whether it works a moment later, by listing models or by asking for a new
  credential. The probe waits for that. `--wait` seconds (20 by default, 5 to 300)
  cover offering the credential and waiting for the verdict together. After that it
  takes up to 5 more seconds to look at the host's state once more, and the revoke and
  the check of it share another 5. It reads the models first, because a revoke empties
  them.
- After every revoke, whatever the run found, the probe asks the host for its state
  until the host lists no models for the credential. The host listed none before the
  offer, so one that still lists them has not let go. The revoke counts only when the
  host acknowledges it and then shows that. The report names what failed:
  `not-acknowledged`, `models-remain` (the host went on listing models, which a
  sign-in by something else can also cause) or `unverified` (the host did not show its
  state in time). Each prints a warning, exits with 1 and tells you to stop the host
  with `code agent kill`.
- Press Ctrl+C while the credential is lent and the probe says it is stopping and
  stops waiting. If the host has not decided yet, it gives the host up to 5 seconds to
  decide, because a host that signs in just after the revoke would keep the credential.
  It then revokes and exits. It does the same for Ctrl+Break, a terminate request and a
  closed terminal, and it exits with 128 plus the signal number: 130 for Ctrl+C, 143
  for terminate, 149 for Ctrl+Break on Windows. If the wind-down takes longer than
  about 15 seconds the probe exits anyway. These keys are handled only while a
  credential may be on the host. Everywhere else, including at the question and while
  connecting, Ctrl+C ends the probe as usual. The same wind-down runs when the
  terminal or pipe the probe writes to goes away, because a write that fails must not
  end the process before the revoke, and when code fails with nothing to catch it,
  which exits with 1 and names only the kind of failure. A process that is killed
  outright, or one that dies of a fault in the runtime itself or an out-of-memory
  abort, or a power loss while the credential is lent, cannot revoke it,
  and neither can a host that decides after the probe stopped waiting. Stop the host
  with `code agent kill` if that happens, and delete the data directories of a host
  that only the Composer uses, because whether a host keeps a credential anywhere
  other than its memory has not been verified.
- With a credential the exit code is 0 only when the models were listed, or nothing
  needed to be sent, and the revoke was confirmed. It is 1 when the host rejected or
  refused the credential, listed nothing in time or dropped the connection, when the
  credential could not be read, when you declined, and when the probe wound down
  after an unexpected failure. It is 128 plus the signal number when you stopped it.
- Use `--user-data-dir` (or the `AGENT_HOST_USER_DATA_DIR` environment variable) for
  a host you started with that option, `--pid` to choose among several,
  `--no-connect` to list without contacting any, and `--json` for a machine-readable
  report.
- For a loopback host that publishes no registry entry, pass
  `--url ws://127.0.0.1:<port>` and put its token in `AGENT_HOST_TOKEN`. A token in
  the URL is refused, because the probe never echoes or logs a secret and a URL is
  the kind of text that gets copied into logs.
- The host client uses `ws` with an explicit non-proxying `http.Agent` and
  `followRedirects: false`, so Node.js's global proxy dispatcher
  (`NODE_USE_ENV_PROXY=1`, `--use-env-proxy`, and `HTTP_PROXY`) never intercepts
  the loopback upgrade request or receives the host token. (`NO_PROXY` is still
  needed for the Copilot Studio MCP bridge when behind a proxy.)
- A host can send frames that are not valid JSON-RPC. The probe drops them without
  printing anything, because the protocol client would otherwise echo the first
  bytes of the frame to your terminal.

### Standalone host verification

On 2026-12-23 UTC, the Windows 11 Pro probe found the running standalone
VS Code 1.151.1 host with Node 24.14.0. It connected over Agent Host
Protocol 1.0.0 and exited with code 0. The probe used the default local
registry without an authentication flag.

The [cross-platform run](https://github.com/seangalliher/blueprint-composer/actions/runs/51247748352)
used the [VS Code standalone host](https://code.visualstudio.com/docs/agents/concepts/agent-host)
on fresh GitHub runners. Both macOS and Linux used VS Code 1.151.1 and
Node 24.24.0. The probe found each local registry entry, connected over
Agent Host Protocol 1.0.0 and exited with code 0. No GitHub credential,
model session or document was used. This checks attachment only.

On 2026-12-27 UTC the [paired discovery run](https://github.com/seangalliher/blueprint-composer/actions/runs/52037224466)
verified both explicit profiles and default discovery on Intel macOS
26.7.3 (Node 24.19.0) and Ubuntu x64 (Node 24.24.0). Each pair attached
to the same VS Code 1.151.1 standalone instance with protocol 1.0.0 and
both exit codes were zero. The [Apple silicon and Linux run](https://github.com/seangalliher/blueprint-composer/actions/runs/52103612473)
also passed on macOS 26.7.3 arm64 and Ubuntu 26.04.1 x64 with Node
24.24.0. Both probes on each platform selected the same standalone
VS Code 1.151.1 instance with protocol 1.0.0 and exited 0.

To repeat, run **Standalone host compatibility** in GitHub Actions.
Select **arm64** for Apple silicon or **intel** for x64. Both choices
also run Linux. Report macOS results for the tested architecture only.
Each job starts a standalone host in an isolated home under the platform’s
standard Code profile. The first probe specifies that profile. The second
uses default discovery. Both must select the same standalone instance,
endpoint and protocol. Only the versions and pass or fail information
belong in a public report. Runner teardown discards local probe reports.
A launcher may exit after starting its host.

GitHub's [registered Copilot host](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/create-a-custom-environment)
requires separate setup. No `copilotd` version has been verified. Composer
currently searches the local VS Code registry. It has no selector for a
GitHub-registered remote environment. To test local discovery on an already
registered Linux machine, run the unauthenticated probe on that machine
with any unrelated VS Code hosts stopped. Record the CLI version, Node
version, OS and exit status. A missing local entry means Composer could not
discover that host. A connection to a separate VS Code instance proves
nothing about the registered host. Keep registry files, host names, raw
reports, paths and account information private.

For a shareable check on an already registered Linux machine, have the
operator identify the running host process locally. Use the host PID,
not the launcher PID. From `app` with dependencies installed, run the
following with that numeric value in `HOST_PID`.

```sh
node --import tsx ../tools/host-evidence.mts "$HOST_PID"
```

The tool checks for a single eligible local registry entry matching the
specified process. It makes no GitHub credential offer and starts no model
session. Share only its one-line JSON summary plus the OS version, CLI
version and how the host was started. Keep the process ID private.

- Exit 0 confirms a local handshake. The operator must independently
  confirm the selected process belongs to the registered service.
- Exit 2 means no unique supported entry. A separate VS Code instance
  cannot substitute for the requested process.
- Exit 1 means the check was inconclusive. Exit 64 means the process
  ID argument was missing or invalid.

### When a Copilot-Hosted Generation Fails

A complete answer that fails an eligible validation rule can receive one
correction request with consent v2. The request contains only fixed instructions
and the rule. It shares the first turn's session and deadline. A host error
does not qualify. The sample evaluation reports initial failures, corrections
and final failures separately. The JSON report retains a category and elapsed
milliseconds for failures. For evaluation requests only, the local API
can return a fixed category such as quota, timeout or rate-limit in
`X-Composer-Host-Kind`. Unrecognized headers are discarded. A category
describes the error type supplied by the host and cannot establish the cause
of older failures. Never upload the raw terminal or server logs.

The page gets a fixed answer when the host does not give back a blueprint, and the
reason stays on the server. A blueprint that was rejected is `AGENT_HOST_OUTPUT_REJECTED`,
a turn that the host ended with an error is `AGENT_HOST_TURN_FAILED`, and both say that
nothing was saved and that trying again sends the documents to GitHub Copilot again; the
page does not get the check. Each failure after you agreed to send a document is written
as one line to the terminal where `npm run dev` runs:

```text
Copilot host generation failed after 39.6 s: AGENT_HOST_OUTPUT_REJECTED, check structure. The blueprint breaks 1 graph rule(s): branches. (turn completed, 9706 characters of output; 1 document(s), 2060 characters sent.)
```

The line says how long the whole attempt took, the code that the page got, the check that
failed and what it found, how the host's turn ended, how much text the model returned and
how much was sent. It is written from fixed wording, numbers and names that the Composer
defines, and never from a word that a document, the model or the host wrote: a step is
`Step 3 of 12` and not its id, a rule that a blueprint broke is named (`branches`,
`no-continuation`) and not the node that broke it, a schema problem is its code and the
path with the fields of a blueprint (`nodes[2].lane`) and not the property that the model
added, and a turn that the host ended with an error has the kind of the error (`rate-limit`,
`quota`, `timeout`, `auth`, `filtered`, `length`, `cancelled`, `service` or `unknown`, which
the Composer works out from the words of the host's error type, and never the type itself)
and the length of its message, which is not kept. The text is also flattened to one line, a
credential that was lent for the turn is removed after the control characters are, and it
is cut to 300 characters. Nothing is stored, so copy the line when you report a failure
(#86). A declined consent sends nothing and writes nothing. The checks, in the order
that they run:

| Check | What it means |
| --- | --- |
| `host-connection`, `host-credential`, `host-timeout` | Before the turn: the host could not be reached or speaks another protocol, it refused or could not be given the credential, or it did not answer in time. |
| `turn-cancelled`, `turn-timeout`, `turn-failed` | The turn did not complete: the request was abandoned, the host ran out of time (120 seconds), or it reported an error, whose kind and length are in the line. |
| `containment`, `credential-not-revoked`, `secret-echo` | A safety stop: the host approved a tool call, the credential could not be shown to be revoked, or the output held a credential. |
| `output-empty`, `output-too-large`, `output-truncated`, `output-not-json`, `output-shape`, `freshness` | The text is not an answer to this request: it is empty, over the size limit, ends before its JSON does (also inside an output or result wrapper), is not JSON, is JSON of another shape, or does not carry the id that the request gave it. |
| `no-steps`, `invalid-step`, `step-without-evidence`, `step-unknown-source`, `step-without-quote`, `quote-not-in-documents` | What the output claims is not backed by the documents. Such a step is rejected and never repaired. Compare against staged text with whitespace collapsed. Keep literal table escapes such as `A\|B` and `\~~~` within a quote. Removing an internal backslash can change the text. A shorter exact substring is still eligible. |
| `schema`, `structure`, `unsafe-narrative` | The blueprint does not match the schema, breaks a graph rule (a step with no way forward, a decision without distinct labeled branches, an action that can be reached without an approval, and so on: the line names each rule), or holds code or a command in a description. |
| `other` | Anything else. The line says which error. |

## Public collection walkthrough

From the app directory after a build, use the following optional PowerShell
check. The first command visits the public library in fresh Edge contexts
at desktop and phone widths using the same link as the app. It clears the
defaults and selects the investigator on desktop and the review app on mobile.
It verifies their required designs, the full process selection and the exact
collection inside each downloaded review file. Stop if the reviewed digest changed.

```powershell
node windows/public-collection.mjs
if ($LASTEXITCODE) { throw 'Check the public collection first' }
try {
  foreach ($width in 390,1280) {
    $env:PBC_PUBLIC_COLLECTION = (Resolve-Path "build/public-collection/$width-collection.json" -ErrorAction Stop).Path
    $env:PBC_REVIEW_FILE = (Resolve-Path "build/public-collection/$width-review.json" -ErrorAction Stop).Path
    node windows/collection-smoke.mjs
    if ($LASTEXITCODE) { throw "Collection walkthrough failed at $width" }
  }
} finally {
  Remove-Item Env:PBC_PUBLIC_COLLECTION, Env:PBC_REVIEW_FILE -ErrorAction SilentlyContinue
}
```

The second command uses disposable local workspaces. It checks a modified
file loses the verified shortcut, adapts the original, verifies attribution,
reopens the draft, and tests export and reimport. Add `--installed` to the
second command to use the installed build. Studio responses are fixtures.
This walkthrough does not perform a deployment. The rehearsal checks that
the release notes use the tested `/#explorer` entry point. Keep this separate
from the Summit Pumps company tour and its agent links.

For a captioned recording of the installed rehearsal, see the
[invoice filming guide](implementation/invoice-film.md).

### Check community library changes

From app, run `npm run library:check -- ../../process-blueprints` with a
local Git checkout of the library. For contributions, append the full
base commit ID to check the proposed update against that revision.
Without a base, a derived design has no trusted parent and fails review.
Use HEAD as the baseline only to check the internal consistency of an
already accepted library. Both trees must exist in
the library checkout. Commit test edits on a local branch first. The
command reads committed files, ignoring worktree edits. It does not
publish, sign in, run a workflow or execute code in the library.

When a baseline is supplied, the review prints the two Git commit IDs and
SHA-256 checksums for changed downloads. Compare against the last successful
publication before using a base as a recovery point. For library versions
with CHANGELOG.md, append a separate level-two heading naming each affected
folder, followed by a short explanation of what a user should check. Use
the heading licenses for licensing changes. Earlier entries stay intact.
The report excludes changelog text and design contents.

The check covers the standalone public process and its optional linked
invoice collection. It imports both through Composer, checks author and
license fields, compares the linked files, tests expected quantities and
checks routes to actions. Both library license files must be present and
nonempty. Save JSON as UTF-8 without a byte order mark. Supply a nonblank
title or summary when overriding the defaults in listing.json. Each design
can include one SKILL.md because the hub flattens its download path.
The reserved company-models folder accepts only the exact reviewed Summit
Pumps package. The validator checks its SHA-256 and blocks deletion against
a baseline. Review any replacement separately before updating the pinned
validator. Never submit a customized copy or a selection for review.

A failed design number identifies its position
in Git tree order. For an update preserve process identity, existing
credits, review steps and branches, and increase the pack and collection
revisions together. For a different control, propose a separate design.

The scanner can miss sensitive information. Inspect every file before
upload, including markdown, diagrams and source excerpts. Confirm reuse
rights, synthetic evidence and unchanged review authority. Verify names,
IDs, source history and the real meaning of any changed step manually.
The checks cannot prove the author is authorized, establish the source
of new content or verify execution against a live system.

## Build Verification

Run the offline gates from the repository root:

```powershell
npm test --prefix app
npm run typecheck --prefix app
npm run build --prefix app
npm run lint --prefix app
npm audit --prefix app --omit=dev --json
```

`npm run build --prefix app` builds both the static UI (`app/dist/`) and the
deployable Node.js API package (`app/dist-server/index.js`, pure ESM targeting
Node.js 24 with no `tsx` runtime dependency). Start the compiled API with:

```powershell
npm start --prefix app
```

The compiled API keeps loopback-only (`127.0.0.1`) binding, Host/Origin checks,
root `.env` loading, and external SQLite storage in `local-data/` (or an explicit
absolute `PBC_DATA_DIR` outside `app/`). Authentication is tracked separately
(#32), so do not expose the API beyond one machine.

[app/vitest.config.ts](../app/vitest.config.ts) scopes `npm test` to server and client
test files and excludes both `*.smoke.ts` and `*.smoke.test.ts`. Browser smoke
scripts remain separate; the default suite must not operate an authenticated
browser, use the live workspace, or contact ERP. Two workers keep the large XLSX
security fixtures within their test deadlines. Tests and hooks have a 30 second limit
by default, because a hosted Windows runner can stall for several seconds while it
creates or opens a SQLite file and a test cannot interrupt that. A test that needs
more sets its own limit, and one that hangs still fails.

To exercise the two Alpha entry points on Windows, set
`PBC_CATALOG_WORKBOOK` to the full path of the November 2026 Microsoft
catalog workbook. After building, run `node windows/source-workflow-smoke.mjs`
from `app` with port 48979 free. Add `--installed` to test the installed
runtime. Instead of setting the variable, use `--download-catalog` for a
first load from Microsoft or `--sop-only` to skip the catalog. The default
mode copies the workbook to a disposable workspace, customizes a
catalog process and imports a synthetic SOP file. It checks both designs on
reopen and stops at Connect and validate. No Studio run is covered here.

Run `node windows/deployment-smoke.mjs` from a built app with Edge and
port 48965 available. Add `--installed` to use the packaged binaries.
This imports the invoice collection in a disposable workspace, simulates
a second company and intercepts Studio calls. It checks target changes,
individual confirmation, a partially completed selection and a lost
creation response. Set `PBC_A11Y=1` for both accessibility viewports.

The isolated browser checks in `src/ui/*.browser.test.ts` are opt-in and need
Microsoft Edge. Set `PBC_CATALOG_UI_TEST=1`, `PBC_DECISION_LAB_UI_TEST=1` or
`PBC_REVIEW_QUEUE_UI_TEST=1`, then run the matching file from the `app` directory,
for example `npx vitest run src/ui/process-catalog.browser.test.ts`. The model
picker check in `server/studio-author.test.ts` uses `PBC_STUDIO_MODEL_UI_TEST=1`. Each
test starts its own Vite server with mocked APIs, covers desktop and mobile widths,
and saves screenshots under `app/test-results/`. The catalog, Home, guided demo and
Decision Lab tests also run an accessibility scan, described under
[Accessibility](#accessibility). Their time limits assume a lightly
loaded machine, so close other heavy applications before a full catalog run. The two
longest catalog tests take about 100 s on a CI runner and have a 300 s limit. On a
busy machine they can run twice as long.
`workbench.live.smoke.test.ts` uses your live workspace and must never run in
continuous integration.

The `typecheck` script checks the client and Vite project references plus
[app/tsconfig.server.json](../app/tsconfig.server.json), all without emitting code.
The server config includes Node types for `node:sqlite`, follows the existing
`tsx` module-resolution behavior, and excludes server tests as entry points.
`build` runs the same typecheck gate before bundling the UI; it does not produce
a deployable API package. The API still runs through `tsx` during development.

`lint` runs oxlint and fails on any warning and on any disable comment that
suppresses nothing, so the count stays at zero. Where a rule flags a pattern the code
uses on purpose, add `// oxlint-disable-next-line <rule> -- <reason>` and say why.
oxlint anchors a dependency-array finding on the array, so for `react/exhaustive-deps`
put the comment on the line before the closing `}, [...])`. Nine view modules also
export helpers that tests and sibling views use, so each starts with a file-level
`oxlint-disable react/only-export-components`; editing one of them reloads the page
instead of hot-updating it. In `App.tsx` and `ProcessCatalogView.tsx` oxlint reports
no `set-state-in-effect` findings once an `exhaustive-deps` suppression is present,
which is why those files carry only the dependency suppressions.

Vite can report a large-chunk size warning; that is a bundle-size advisory, not
a failed typecheck. Inspect the structured production dependency audit rather
than relying on an earlier install summary. Do not run a broad audit fix without
reviewing the affected dependency paths and changes.

The scoped ExcelJS overrides pin UUID `11.1.1` to address
[GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq) and
`unzipper` `0.12.5` to address
[GHSA-2756-j7rr-9464](https://github.com/advisories/GHSA-2756-j7rr-9464).
ExcelJS uses the compatible `v4` API for UUID and loads `unzipper` only through
its streaming reader, which this project does not use; workbook and HTTP intake
tests passed with both overrides. Recheck this compatibility when upgrading
ExcelJS.

A third scoped override pins `glob` `15.0.14` under `archiver-utils` to address
[GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) and
[GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3). ExcelJS
reaches `archiver-utils` through `archiver` and `zip-stream`. They load `glob` but never
call it, because only `archiver-utils`' own `file.expand` helper does and neither package
uses that helper. The workbook tests that write files through `archiver` passed with the
override, and `npm audit` reports no vulnerabilities. Recheck this when upgrading ExcelJS.

Keep `ws` at 8.23.4 or a later patched release. See
[GHSA-8862-65x6-997w](https://github.com/advisories/GHSA-8862-65x6-997w) and
[GHSA-25qv-j4h4-x525](https://github.com/advisories/GHSA-25qv-j4h4-x525).

`npm audit --omit=dev --audit-level=high` against the public registry reports no
high or critical vulnerabilities in the production dependencies; continuous
integration runs it and fails for high or critical findings. Run it against
<https://registry.npmjs.org/>, because a package mirror can answer with an error
instead of a report. When an advisory appears, review the affected dependency
path and whether untrusted input can reach it before deciding how to respond,
and do not run a broad audit fix.

These checks validate the local code, not a complete native or ERP workflow.
Continuous integration runs lint, typecheck, tests and build on Windows and
Ubuntu. Two more workflows run on their own triggers, so a new advisory or a slow
browser run never holds up an unrelated change:

* The production dependency audit fails for high or critical advisories. It runs when
  a dependency file changes, in the app or in the optional bridge's install project,
  and every week.
* The browser tests run in Microsoft Edge on Ubuntu when interface code changes and
  every week, with all four variables above set. A failing run keeps its screenshots
  for seven days.

### Sample Process Documents

The documents in `samples/process-documents/` are generated. Each is written once as a
specification in `app/server/sample-pack/specs/`, and the same layout becomes the
Markdown source, the Word file and the PDF, so the three cannot describe different
processes. The writers are deterministic: fixed document dates, fixed compression
settings and ASCII-only text. Regenerate the files and `manifest.json` after
changing a specification or a writer. Each format prints explicit fence
markers around payloads so numbered examples stay out of the process map
after extraction. A monospace font alone cannot preserve that distinction.

```powershell
npm run samples:build --prefix app            # rewrite the files from the specifications
npm run samples:build --prefix app -- --check # fail when a file differs, is missing or is extra
```

`npm test` runs the same comparison, so a hand edit or a forgotten rebuild fails. The
tests also check that every expected passage is present in the Markdown source and in
the text extracted from each Word and PDF file, and that each document names a BPC
template exactly once. `.gitattributes` marks `.docx` and `.pdf` as binary so a
checkout never changes their bytes.

## Theming

The interface ships a light and a dark theme. It follows the operating system
setting, and the `theme` query parameter overrides that setting for a page load,
for example `/?theme=dark`. Values other than `light` and `dark` are ignored, and
in-app navigation carries the override forward.

Every color comes from a CSS custom property with the `--pbc-` prefix. Each theme
defines the full set once in [app/src/index.css](../app/src/index.css), under
`:root` for light and `html[data-theme="dark"]` for dark. Components reference
those variables and never use literal colors, so a new look needs edits in those
two blocks only.

When you change the palette:

* Keep body text at 7:1 contrast or better, and all other text (secondary text,
  accent text, links, status colors) at 4.5:1 or better against every surface
  token and the accent tint.
* Keep `--pbc-link` and `--pbc-accent` visibly different hues. The outcome charts
  draw the target series in the link color and the result series in the accent
  color.
* Check both themes at desktop and mobile widths. The opt-in browser checks under
  [Build Verification](#build-verification) render both themes and save screenshots.
* Keep words whole at the width of a phone. `index.css` lets a button, link, heading,
  paragraph or table cell break anywhere, so that a long name cannot push the page
  sideways, and that also breaks a short word when a row squeezes it: the label of the
  Disconnect button was split into "Discon" and "nect" beside a long account (#96). Let
  such a row wrap instead of shrinking its button. A `.boundary-note` is a row for an icon
  and a line of text, so add `boundary-note-stack` to one that holds a paragraph and a
  list, a label or a badge with facts: its parts then sit one above the other and are as
  wide as the note. A footer that holds a note, such as the one of the Sources drawer,
  takes at most half of the window and scrolls, so that what is above it keeps room at a
  zoom of 200%. After you add a view or a state to an opt-in browser test, call
  `expectNoSplitWords(page, name)` from
  [app/src/ui/test-layout.ts](../app/src/ui/test-layout.ts): it fails when a short word is
  broken across two lines. It leaves long strings, addresses and hyphenated words alone,
  `linesOfText` there counts the lines of one string, for an address that has room, and
  `expectStacked(note, name)` fails when the parts of a note are not as wide as the note.

## Accessibility

The interface aims for WCAG 2.2 AA. The opt-in browser tests run axe-core on the views
they open: Home, Templates, the process list, overview, workflows and workflow details,
the Design graph, Decision Lab and the guided demo, at desktop and mobile widths. The
scan applies the WCAG 2.0, 2.1 and 2.2 A and AA rules plus axe's best-practice rules.
After you add a view or a state to a browser test, call
`expectNoAccessibilityViolations(page, name)` from
[app/src/ui/test-accessibility.ts](../app/src/ui/test-accessibility.ts).

The desktop layout scrolls inside a shell that clips with `overflow: hidden`, and axe
skips whatever the shell clips, so a scan at a normal viewport silently misses content
below the first screen. The helper grows the viewport until the tallest scroll area
fits and restores it afterwards; do the same when you run axe by hand. The process map
reframes itself when its container resizes, so scan before you pan or zoom it.

Automation decides only what a rule can measure, so it does not replace testing with a
screen reader. When you change markup:

* A control with visible text takes its accessible name from that text. If you set an
  `aria-label`, begin it with the visible text so that a person who speaks the label can
  activate the control (WCAG 2.5.3), and put the extra context after it, as the workflow
  count buttons in the catalog do.
* Put `aria-label` only on elements with a role that supports it, such as `group`,
  `region`, `img` or `progressbar`.
* Keep heading levels in order. The process and workflow detail sections are `h3` under
  the `h2` that names the process or workflow.
* Give every focusable element a visible focus indicator. React Flow removes the outline
  from graph nodes and edges, so [app/src/App.css](../app/src/App.css) draws it.
* Check Windows forced-colors mode, which browser developer tools can emulate. Box
  shadows and background fills disappear there, so mark selected and current states with
  a border, an outline or a system color such as `Highlight`.

## Repository Boundaries

Source control must not contain credentials, browser session captures, live ERP
data, or raw recordings. Keep private planning notes and customer material
outside the repository.

The root [.gitignore](../.gitignore) excludes environment secrets, local data,
browser captures, recordings, test results, Playwright reports, and generated
root `pbc-*.png` screenshots. Track only the sanitized environment example, not
its locally populated copy. Ignoring a file does not remove it from Git history
if it was previously tracked.

Application hosting and access to Copilot Studio or Dynamics 365 are separate
deployment requirements.

### Investigating extraction mismatches

Run `npm run samples:eval --prefix app -- --generators local --formats md`
for an offline report. Each file with gaps lists one-based positions.
Expected positions follow the fixture's expected steps. Generated positions
follow blueprint node order after the evaluator excludes scaffolding.
Compare the indicated entries in the same run. A split instruction or a
duplicate can add a candidate. A reordered match can leave no gap. Inspect
the actual routing separately. Failed requests appear under failures.

The JSON gaps contain file names and positions only. A historical aggregate
cannot be converted into a position list. Keep the original 16-document
evaluation and its separate six-file retry distinct. Do not run hosted
generation again to reconstruct a missing trace without authorization.

### Fixed Python workflow example

From `app`, run `python3.12 -I -B scripts/test-receipts.py` to compare the bundled
source with the displayed synthetic cases in Studio's documented Python version.
The test also covers duplicate keys, incomplete evidence, unsupported currency,
fractional cents and tolerance boundaries. Linux CI runs the same script with
the runner's Python 3 interpreter. This test accepts no user-supplied code.

### Installed business walkthroughs

On clean Windows setup, CI and release verification use `smoke.ps1 -CheckJourneys`
to run the invoice collection and source walkthroughs before adding the
optional connector. For bundled installers from b025f2e onwards, local setup
runs with npm offline. Inspect the installed lock and inventory, run the file
import separately, then exercise the built-in example and setup diagnostics.
Release checks require full Git history to distinguish older builds of the
same version. The first walkthrough checks that a customized reviewer and measure
survive restart. Both use disposable workspaces. A changed desktop database
fails verification. After the connector install, CI runs further Edge checks against the installed
runtime and UI before uploading the preview. Each creates a disposable local
workspace. Company design exports a template, reopens the JSON file through the
library and checks that previewing it does not adopt any processes. Company
checks workspace changes. Choices verifies the split receipt example and saved step
assignments. Theme checks appearance. Strategy covers company targets and responsibilities. Journal
checks invoice follow-up, evidence review and reusable design export. Deployment
simulates Studio responses, including a changed definition, a target switch
and an interrupted creation. Every run imports the public Returns sample
and checks the approved and rejected branches after adding an agent. Pushes
to main and Windows check tags also exercise a cold catalog load through
the installed app, including the normal workbook digest check. A download
failure blocks the preview upload. Pull requests run the SOP portion alone.
The workbook stays in the disposable workspace. No tenant credentials are needed.

For a separate layout pass, set both `PBC_A11Y=1` and `PBC_A11Y_MATRIX=1`
in the test shell. The accessibility checkpoints then exercise 320×640,
860×660 and 1366×768 with a dark system preference, plus 640×425 and
1024×768 with a light preference. These five profiles request reduced motion
and replace the usual two tall viewports for that run. An explicit Composer
theme still takes precedence. Run the normal checks as well. These are
automated checks and cannot establish first-use comprehension.

On Windows with Edge and the matching build installed, run from `app` after
`npm ci` in a fresh PowerShell session.

```powershell
$env:PBC_A11Y = '1'
foreach ($scenario in 'strategy', 'journal', 'deployment', 'company', 'company-design', 'choices', 'theme') {
  node "windows/$scenario-smoke.mjs" --installed
  if ($LASTEXITCODE) { throw "Installed $scenario walkthrough failed" }
}
```

## Check production dependencies for a Windows candidate

Run PowerShell 7.4 or later from the repository root with Node 24 and npm.
Use the full commit from the selected main CI run, even when the release
harness has since changed.

```powershell
. ./app/windows/audit-candidate.ps1
Confirm-ComposerDependencies (git rev-parse HEAD)
```

The check uses isolated copies of the two manifest and lockfile pairs. It
sends dependency information to the npm registry and runs no package scripts.
Run on Windows x64. The script also downloads [OSV-Scanner](https://github.com/google/osv-scanner/releases/tag/v2.8.1),
checks its SHA-256 and scans the selected Cargo.lock. It sends the public
registry package list to OSV. Every registry name and version must appear
exactly once in the report. A scanner failure, reported Cargo advisory or
unrecognized source stops the check. Review updates to the scanner and its
pinned digest together. The release workflow compares the exact bytes of
all three staged lockfiles with the selected commit.
Review lower-severity findings separately. A failed query or incomplete report
requires investigation. Keep the weekly audit of main enabled independently.

## Bundled Node verification

The first-use check, Windows upgrade candidate and both release modes read
the reviewed Setup resource without loading its assembly. Each runtime file
contributes its lowercase SHA-256, two spaces, relative path with forward
slashes and LF, sorted by path in ordinal order. Hash the UTF-8 result.
This covers the whole Windows distribution including npm.

When updating Node, independently verify the new official Windows x64 ZIP
and its checksum before computing this reference. Use the upstream archive,
never a Composer installer. For example, from the repository root with the
reviewed archive in the current directory:

```powershell
. ./app/windows/runtime-check.ps1
$base = 'node-v24.24.0-win-x64'
$archive = [IO.Compression.ZipFile]::OpenRead((Resolve-Path "$base.zip"))
try { Get-ComposerRuntimeDigest $archive "$base/" } finally { $archive.Dispose() }
```

Update the release reference and the packaging ZIP pin together. Rehearse
the new installer before using it for first-use sessions. A historical
upgrade baseline can still use its own independently approved digest.

## Release history check

Both rehearsal and public verification scan the full main history including the
candidate and merge changes. From the repository root, use PowerShell 7 with
the Windows x64 Gitleaks 8.30.1 archive verified against the SHA-256 in
[the release workflow](../.github/workflows/release-check.yml).

```powershell
./app/windows/check-history.ps1 -Candidate (git rev-parse HEAD) -Scanner C:\tools\gitleaks.exe
```

The root commit must trip the scanner before applying the twelve reviewed
fingerprints in `app/windows/.gitleaksignore`. Eleven are synthetic agent host test inputs.
The last is the collection schema key. The filename check permits the root
`.env.example` template. Contents remain subject to scanning. Review any new
findings privately. Never upload raw reports or grant whole files exemptions.
This check covers Git changes and selected file names. Review binary contents,
licenses, installer logs and excluded local files separately before promotion.
