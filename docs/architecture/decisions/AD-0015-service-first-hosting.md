---
title: "AD-0015: Service-First Hosting on a Persistent Copilot Agent Host"
description: Run the Composer as a headless local service with interchangeable shells, and run helper agents on a persistent Copilot agent host that keeps running when VS Code and the Agents app close.
ms.date: 2026-11-05
status: Accepted
---

## Decision Record

- Human decision owner: Solution architect and product owner
- Decision status: Accepted by Sean Galliher (project owner) on 2026-11-05
- Reviewed revision: commit 28e07ec, file blob ab3cab678dbc
- Reason: Accepted as the project's architectural direction for the open-source
  0.1 developer preview. Acceptance records intent. It does not verify the
  implementation or authorize tenant access, live execution or production use.
- Recorded by: an AI coding assistant, at the owner's explicit instruction
- Delivery status: In progress
- Priority: P1
- Dependencies: AD-0003 human authority; AD-0014 Copilot Studio MCP transport

## Context

The Composer is a React workbench over a local Node API with a SQLite store. Two
questions were open: should it run stand-alone or inside VS Code, and should any
Composer-owned agents run on the GitHub Copilot host so that no editor has to stay
open.

A first version of this record concluded that the VS Code host dies with VS Code
and chose a Composer-owned child runtime instead. That misread the intent. The
requirement is a host that keeps running after VS Code and the Agents app exit,
and such a host exists.

Verified on 2026-11-04 in the VS Code, GitHub and Agent Host Protocol documentation
and on a Windows machine with VS Code 1.143.0:

- The VS Code Agent Host is a separate process that owns agent sessions and speaks
  the open Agent Host Protocol (AHP). A VS Code window can start its own copy as a
  utility process, which stops with that window. The command `code agent host`
  starts a standalone copy instead. It detaches as a supervisor, reuses a
  compatible running host, and never stops by itself unless `--idle-timeout` is
  set. `code agent ps` and `code agent kill` manage it.
- GitHub's Copilot host, `copilotd`, is the same idea. GitHub documents it for
  Linux machines and codespaces and states that closing a client connection does
  not stop the host. Its install script says Windows builds are a manual download,
  which was not verified here.
- Each local host that VS Code starts, whether in a window or standalone, publishes
  an entry in a per-user registry under the VS Code user data directory, with its
  process id, endpoint and a connection token. A standalone host listens on a
  loopback TCP port. An editor host listens on a named pipe or Unix socket. The
  registry format is specified in the VS Code repository.
- AHP is JSON-RPC over WebSocket. The root, session and chat channels are marked
  stable. A client authenticates by pushing a token for each protected resource
  the agent declares, creates a session, starts turns by dispatching actions, and
  answers every tool confirmation. A client can also contribute its own tools,
  which exist only while that client stays attached.
- The official TypeScript client `@microsoft/agent-host-protocol` is MIT licensed,
  has no dependencies and runs on Node 21 and later. Hosts accept the 1.x protocol
  line and the 0.9 line.
- A standalone host started with `code agent host` on this machine published a
  `standalone` entry with a loopback TCP endpoint and a token and negotiated AHP
  1.0.0 with that client. The first run listed one agent, `copilotcli`, named
  Copilot, which requires a GitHub credential for `https://api.github.com`. A second
  run also listed a `claude` agent whose credential is optional. Neither listed any
  model until a credential is supplied, so the agent list varies and a client must
  choose a provider from what the host reports, not by name. The first start
  downloaded about 200 MB and took about 90 seconds.
- A host's answer to `authenticate` is not proof that a credential works. Verified
  against the same host: it answers `{}` at once whatever the token, then, between
  half a second and four seconds later, either announces the agent's models or
  sends an `auth/required` notification with the reason `expired`. A resource it did
  not advertise is refused with error -32007, and an empty token revokes: the host
  answers `{}` and the models go away, which a second client saw within 20
  milliseconds of the answer in two runs. With a personal GitHub CLI login the
  Copilot agent listed one model, `auto`, and none again after the revoke. The
  credential belongs to the host, not to a connection, so a revoke removes it for
  every client.
- A standalone host is a supervisor process plus a server child. The supervisor
  stays running and keeps its registry entry, but the server child exits after a few
  idle minutes and starts again on the next connection, so the first connection after
  a pause waits for that start.
- The agent is the Copilot CLI agent, whose default tools include shell and file
  access. Nothing found so far lets a protocol client remove them. The session
  configuration a host advertises (auto-approval, isolation, mode, permissions)
  may narrow them and must be verified. Until then the only control is to answer,
  or refuse, the confirmation requests that gate them. The same agent also reads
  customizations such as instructions and MCP servers from the person's home
  directory and workspace, so a helper session on a host that shares the person's
  home might inherit them. That has not been measured.
- The GitHub Copilot SDK (`@github/copilot-sdk`, MIT) bundles the Copilot runtime as
  a child process that an application owns. Its `empty` mode, tool allowlists and
  permission handler give a tighter sandbox, but its lifetime is the application's.

Two different kinds of agents exist in this product and must not be confused.
Target agents are the inline agents inside generated Copilot Studio workflows; they
run in Copilot Studio and are authored through AD-0014. Helper agents are
Composer-owned agents that assist authors, for example by drafting a blueprint from
documents. Only helper agents are in question here.

## Proposed Decision

1. Make the Composer a headless local service: the API, store and Copilot Studio
   client. The React UI is a client of that API. All capability and policy live in
   the service; a shell adds no domain behavior.
2. Support two shells on the same service. The stand-alone shell is the default:
   start the service and open the UI in a browser or app window. The VS Code shell
   is an extension that starts or attaches to the service and hosts the same UI in
   a webview. Neither shell may fork domain logic or add a second API.
3. Bind the service to loopback and keep the host and origin allowlists. A shell
   attaches with a per-launch token. Never expose the service beyond loopback in
   this decision.
4. Run helper agents on a persistent Copilot agent host that the service attaches
   to as an AHP client. Persistent means the host is its own process, started by the
   person, that outlives the Composer, VS Code and the Agents app. The first
   supported host is a standalone `code agent host`. A host the person names by
   loopback endpoint is also allowed, for example `copilotd` once it is verified.
   Sessions live in the host. The service stores only session references with the
   process and revision they belong to, and reattaches after a restart. It chooses
   the agent provider from what the host reports and requires, never from a
   hard-coded name. No editor, Agents window or Copilot app needs to be running, and
   sessions started by the Composer can also be seen from clients that attach to the
   same host.
5. Attach conservatively. Discover hosts through the registry, treat every entry as
   untrusted input and skip entries whose process is gone. Use only a standalone
   host on a loopback TCP port. List an editor host but never use it, because it
   stops with its window. Keep the connection token out of every property, log,
   error and response. Never start, stop or register a host, and never create a
   tunnel or a GitHub environment, unless the person asks for that action.
6. Treat the credential as a loan, not a setting. The person names where it comes
   from, either the `AGENT_HOST_GITHUB_TOKEN` variable or the GitHub CLI login of
   one exact account, and there is no default and no search, so a work login that
   happens to be the CLI's default is never picked up. The Composer reads it only
   after the person agrees to a disclosure of the source, the host and the
   resources. It offers it only for required resources on `https://api.github.com`,
   never to a resource a host names on another origin, and never when the host
   already lists models, because that would replace a sign-in someone else made, and
   never on the older protocol line, where a revoke is not known to work. It treats
   the host's answer as receipt only, waits for the host to say whether the credential
   works, reads what it needs, and takes the credential back before it leaves, on every
   path it controls: a rejection, a silent host, a failure, the output it writes to
   going away, code failing with nothing to catch it, and the person pressing Ctrl+C or
   the system asking the process to end. When it is stopped before the host
   has decided, it first gives the host a few seconds to decide, because a host that
   signs in just after the revoke would keep the credential. Every wait is bounded and
   none can outlast the revoke. After every revoke it counts the credential as gone
   only when the host acknowledged it and then lists no models for the credential,
   which it did not before the offer, and it reports anything less loudly. The token
   lives in a private field that cannot be logged or
   serialized, is never put in a URL, an argument, a file or a message, and is hidden
   from any host text that echoes it. Prefer a fine-grained token with only the Copilot
   Requests permission over a GitHub CLI token, which usually carries more.
7. Treat helper-agent use as a data-handling and cost choice. Content sent to a
   helper agent goes to GitHub Copilot model endpoints under the account whose
   credential the host uses, not to the customer's Copilot Studio tenant, and it
   consumes that account's Copilot entitlement. Make it opt-in per workspace,
   disclose both at the point of use, and let the person choose the credential
   source. Never reuse an identity silently. Keep a Copilot Studio governed path for
   customers who require tenant-only processing. Session transcripts are customer
   data and follow the same retention rule as sources.
8. Contain every helper agent in the Composer rather than trusting the host to. Use
   an empty sandbox directory as the working directory, no automatic approval, and a
   deny-by-default permission handler that answers every confirmation request and
   approves only Composer-defined tools on an allowlist. Helper agents propose; the
   deterministic service validates and a person approves. Content-bearing turns stay
   disabled until a containment test proves that no built-in tool runs, nothing
   outside the sandbox is read or written, and none of the person's own
   customizations are loaded. A dedicated host with its own data directories and home
   is the first mitigation to try for the last of these.
9. Keep Composer-defined tools short, idempotent and propose-only, because they
   exist only while the Composer is attached and the host fails their in-flight
   calls when it leaves. A turn that needs a tool while the Composer is away must
   end cleanly rather than wait.
10. Degrade in order. First the persistent host. Then, as an optional adapter, a
    Composer-owned runtime built on the GitHub Copilot SDK in `empty` mode, for
    customers who need a stricter sandbox than the host can offer; its lifetime is
    the service's. Then no helper agents, because the product must work fully without
    them. A fake adapter keeps every feature testable without a host.

## Alternatives

- A Composer-owned SDK runtime as the primary choice. It has the strongest sandbox
  but stops with the service and is invisible to other Copilot clients, so it fails
  the persistence requirement. It is kept as the fallback in item 10.
- The host that a VS Code window starts. It stops with the window and is refused.
- VS Code only. It excludes non-developer users and ties the product to an editor.
- A desktop wrapper now. It adds packaging and update burden before the service
  contract is stable. Revisit after the service API settles.
- Registering the host as a GitHub environment or exposing it through a tunnel. It
  would let remote clients reach the machine, which this product does not need.
- A hosted multi-user service. It needs organizational identity and tenancy that
  this product does not implement.

## Consequences

- One service contract serves both shells, and a regression in either shell cannot
  change business behavior.
- Helper-agent sessions survive a Composer restart and a VS Code exit, and they can
  be inspected from other clients on the same host.
- The host's agent has built-in tools that the Composer may not be able to remove.
  Safety rests on the Composer's permission handler and sandbox, which makes the
  containment test a release gate, not polish.
- Helper agents add a second model path with different data residency and billing.
  The opt-in and disclosure requirements are part of the feature.
- A host is a long-running process with the person's privileges. The person must
  start it, keep it current and stop it. The first start downloads a large server
  bundle.
- The attach uses Node.js's global WebSocket. A connection that is still being made
  can be abandoned, and every wait on a host is bounded, but a socket that is
  already closing cannot be destroyed, so a frozen host leaves one half-closed
  socket until the process exits. The global WebSocket also cannot reach the named
  pipe an editor host uses. A long-lived attach needs a transport that can do both.
- A person who sends Node.js traffic through a proxy must exempt the loopback host
  with `NO_PROXY`, spelled exactly as the host is addressed, or the attach refuses to
  connect rather than hand the token to the proxy. The refusal is a prediction of
  what Node.js will do and cannot see every way an application can apply a proxy.
- The credential is host-wide. Lending one to a host that an editor or another client
  also uses can replace a sign-in that client made, and revoking it removes the
  credential for all of them. The Composer sends nothing when the host already lists
  models, but it cannot see a client that signs in during the loan, so the first
  supported setup is a host dedicated to the Composer.
- A GitHub CLI token usually carries wider permissions than Copilot needs. The
  environment variable source exists so a person can supply a fine-grained token
  with only the Copilot Requests permission, which GitHub documents for the Copilot
  CLI. What the host does with a token beyond checking it with GitHub has not been
  verified, only that it drops its models when the credential is revoked.
- A credential that is on the host when the Composer is killed outright, dies of a
  fault in the runtime itself or an out-of-memory abort, or loses power stays there
  until the host is stopped, because nothing can run a revoke in those cases. Code
  that throws is not one of them, because the probe winds down through the revoke. The
  window is the few seconds of the loan. Stopping the host with
  `code agent kill` ends it, but whether a host keeps a credential anywhere other than
  its memory has not been verified, so a host dedicated to the Composer should also
  have its data directories removed. Two mitigations are not taken yet and are listed
  below: offering the credential with a short lifetime that the protocol defines, and
  reopening a connection to revoke after one dropped. Neither has been shown to work
  against a real host.
- A host can still end up holding a credential it validates late. A host decided
  between 0.3 and 4 seconds after it took a credential, the Composer waits 20 seconds
  for the verdict by default and never less than 5, and when it is told to stop it
  waits up to 5 more before it revokes. A host that decides after that, and after the
  Composer has checked the host's state following the revoke, keeps the credential
  until the host is stopped. In one live run a revoke sent 0.2 seconds after the offer,
  before the host had decided, was answered 2.3 seconds later and the host never
  listed models in the 12 seconds that followed, so that host did not sign in after a
  revoke it had received. One run does not show why, and does not rule out another
  build or other timing. The check after a revoke can also warn when it should not, if
  something else signs the host in during the loan.
- The Composer holds the signals that ask a process to end only while a credential
  may be on the host, because a handler replaces the default of ending on them. Where
  winding down still runs past a deadline, the command ends the process itself.
- The first connection after the host's server child went idle waits for that child
  to start. The attach budget is 30 seconds by default and `--timeout` changes it. A
  host started moments earlier answered its first connection after 48 seconds on a
  busy machine, so a first probe of a new host needs `--timeout 90`.
- A VS Code shell can later contribute the service as MCP and language model tools
  for Copilot Chat. That exposes write-capable commands to a model and needs its own
  review under AD-0003 before it ships.

## First Implementation Slice

- [x] Discover standalone hosts through the registry. Parse each entry as untrusted
      input, accept it only from the file name VS Code derives for it, skip stale
      ones, and refuse editor hosts, named pipes and non-loopback addresses.
- [x] Attach read-only: handshake and root state only, with no credential, session
      or turn, through `npm run host:probe`.
- [x] A fake host, a real-socket test host and tests that prove the attach sends
      nothing that could write, that no token reaches a property, log, error or
      report, and that a mute, refusing or frozen host never holds up a time limit
      or the command's exit.
- [x] Refuse to connect when Node.js proxy settings would carry the token to a proxy,
      and drop host frames that are not well-formed JSON-RPC before the protocol
      client can echo them.
- [x] Confirm the attach against a live standalone host on Windows with VS Code
      1.143.0.
- [ ] Confirm the attach on macOS and Linux, and against `copilotd`.
- [ ] Replace the global WebSocket with a transport that can destroy a closing
      connection, reach a named pipe and use an explicit direct dispatcher, so that
      no prediction of proxy behaviour is needed, before any long-lived attach.
- [ ] Document and test that the service starts and serves every route with no shell
      attached and with no host available.
- [ ] Add a per-launch attach token for shells, with tests for rejection without it.
- [ ] Define the agent runtime port and report host status to the UI, with tests that
      features degrade cleanly when no host is present.
- [x] Supply a credential the person chose, with consent, and read the model list:
      `--authenticate-with env|gh:<account>`, a disclosure and a question before
      anything is read, an offer only for required GitHub resources in their exact
      spelling, no replacement of an existing sign-in, no loan on the older protocol
      line, a wait for the host's verdict, bounded waits, and a revoke that runs on
      every path the process controls and is checked after every revoke against the
      host's model list. A stop before the host has decided waits briefly for the
      decision before it revokes.
      Confirmed once against a live host on Windows, which listed a model and
      acknowledged the revoke. Interruption was checked on Windows with real console
      events against a stand-in host that never decides, which exited with 130 and 149
      after the settling time and left the credential revoked, and a build without the
      handlers left it on the host.
- [x] Measure how long a host's server child takes to restart after an idle stop and
      set the default attach budget from that: 3 seconds on an idle machine and over
      15 on a busy one, so the default is 30 seconds. A host started moments earlier
      took 48 seconds on a busy machine, which is why a first probe needs `--timeout 90`.
- [x] Confirm against a live host that a revoke is followed by the host dropping its
      models soon enough for the check the Composer makes: a second client saw them
      go 9 and 21 milliseconds after the host answered the revoke, in two runs.
- [x] Try stopping within the first moments of a loan against a live host. A revoke
      sent 0.2 seconds after the offer was answered 2.3 seconds later and the host
      never listed models afterwards. With the settling wait, a host that decided 1.5
      seconds after the offer ended the wait at once and the revoke emptied its
      models. Why the host did not sign in late, and whether it never does, is not
      known.
- [ ] Find out whether a host keeps a credential anywhere other than its memory, so
      that stopping the host is known to remove one that could not be revoked.
- [ ] Find out whether a host drops a credential that was offered with the short
      lifetime the protocol allows, so that a killed Composer cannot leave one behind.
- [ ] Reopen a connection to revoke when the one that carried the credential dropped.
- [ ] Try a dedicated host with its own data directories and home, and measure
      whether the person's instructions and MCP servers reach its sessions.
- [x] Run the containment test in an empty sandbox with the deny-by-default
      permission handler before any content-bearing turn (`#28` — verified on
      Windows AHP `1.0.0` / `copilotcli` on `2026-12-14`: 4/4 probes passed,
      4 tool calls denied, 0 approved, 0 canary side effects via
      `npm run host:containment --prefix app`).
- [x] Add Composer-defined propose-only tools (`#44`: `list_blueprints`,
      `get_blueprint`, `list_processes`, `propose_blueprint_edit` over loopback
      HTTP `POST /api/mcp` and stdio `npm run mcp:serve --prefix app`, backed by
      SQLite `mcp_proposals` human review queue; see
      [composer-mcp-server.md](../../implementation/composer-mcp-server.md)).
- [ ] Add session reattach after restart.

## Amendment: Propose-Only Composer MCP Server (#44)

External agents (GitHub Copilot CLI, VS Code, or helper agents) may interact with
Process Blueprint Composer only through a narrow, typed, **propose-only MCP tool
allowlist** (`list_blueprints`, `get_blueprint`, `list_processes`,
`propose_blueprint_edit`). No generic SQL, no arbitrary URL fetch, and no
unreviewed write tool is exposed. Every `propose_blueprint_edit` call is validated
as untrusted input (strict schema + `validateBlueprint` + `hasUnsafeNarrative`),
persisted in `mcp_proposals` with its originating tool name, and leaves the saved
blueprint untouched until a person explicitly applies or rejects it through the
Composer review endpoints (`/api/mcp/proposals/:id/decide`). The HTTP MCP
endpoint (`POST /api/mcp`) inherits all existing loopback, `Host`, and `Origin`
boundary checks.
- [ ] Offer a person-initiated start of `code agent host` from the UI.
- [ ] Spike the SDK adapter in `empty` mode as the strict-isolation fallback.
- [ ] Spike the VS Code shell as a thin extension that attaches to the service and
      opens the UI in a webview, with no new API.

## Validation and Reconsideration

Verify that the same scripted scenario passes through both shells and through the
API alone. Verify that a helper session cannot read or write outside its sandbox,
cannot run a built-in tool, and cannot call any tool the service did not define.
Verify that no connection token or credential appears in logs, errors, responses or
stored transcripts, and that after every use, including one that was interrupted, the
host holds no credential the Composer lent. Reconsider the primary adapter if the
host runs a built-in tool without a confirmation request, if its permission model
cannot enforce the allowlist, if its transcripts cannot be isolated or purged, if the
host keeps a credential after a revoke, or if customers cannot accept the data path
even as opt-in. In that case prefer the SDK adapter or disable helper agents.

## Evidence

See the [Agent Host Protocol](https://microsoft.github.io/agent-host-protocol/),
its [authentication](https://microsoft.github.io/agent-host-protocol/specification/authentication.html)
and [client-provided tools](https://microsoft.github.io/agent-host-protocol/guide/customizations.html)
sections, the VS Code [local endpoint registry](https://github.com/microsoft/vscode/blob/main/src/vs/platform/agentHost/LOCAL_ENDPOINT.md),
the [VS Code Agent Host announcement](https://code.visualstudio.com/blogs/2026/08/26/agent-host-architecture),
[remote agent sessions](https://code.visualstudio.com/docs/agents/run/remote-agent-sessions),
GitHub's [custom environment for agents](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/create-a-custom-environment),
the [GitHub Copilot SDK](https://github.com/github/copilot-sdk), and
[AD-0014](AD-0014-copilot-studio-mcp-transport.md).
