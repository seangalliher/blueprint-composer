---
title: Agent and contributor guide
description: Conventions for coding agents and contributors working in the Process Blueprint Composer repository.
---

This file lists the conventions that are not obvious from the code, for coding
agents and human contributors alike. [CONTRIBUTING.md](CONTRIBUTING.md) covers the
pull request process, and [docs/development.md](docs/development.md) covers setup,
ports, and verification.

## Product direction

Read [AD-0124](docs/architecture/decisions/AD-0124-company-composer-vision.md)
before planning product changes. Apply the [vision review](docs/implementation/vision-review.md)
at intake, before coding, in pull requests and at release. Record alignment
and evidence in the issue or PR. If the design would depart from an accepted
decision, pause that part and seek maintainer review before implementing it.
Continue independent aligned work.

Work toward whole journeys, in the order given in
[the roadmap](https://github.com/seangalliher/blueprint-composer/issues/1). Issue #222 is
the end-to-end test. Before calling a screen done, walk the journey it belongs to from
start to finish and fix what breaks the flow between screens.

## Layout

* `app/src` is the React client, built with Vite.
* `app/server` is the Express API, run with `tsx`.
* `docs/architecture/decisions` holds the architecture decision records (ADRs), and
  `docs/implementation` holds feature notes.

## Commands

Run these from the `app` directory before proposing a change:

* `npm run lint`
* `npm run typecheck`
* `npm test`
* `npm run build`

The browser checks in `app/src/ui/*.browser.test.ts` are opt-in. See
[Build Verification](docs/development.md#build-verification).

## Code and commits

* Write TypeScript with ES modules for Node.js 24 or newer, and match the
  surrounding style (no semicolons, single quotes).
* Use Conventional Commits in the imperative mood and add a `Signed-off-by` line
  with `git commit -s`.
* Keep each change focused, add or update tests, and update the documentation it
  affects.
* Record a cross-cutting decision in an ADR before implementing it.

## Design review

Use the maintainer's Company Composer prototype (Review 10) as the design for
user-facing changes. Match the layout, spacing, type, color and visual
hierarchy of the corresponding screen. Preserve the working tree, canvas
selection, keyboard navigation and scope. See the
[visual acceptance check](docs/implementation/vision-review.md#visual-acceptance-check)
before proposing a change. Keep private study files and customer data out
of the public repository.

## Theming

* `app/src/index.css` is the only place that defines colors. It declares the
  `--pbc-*` custom properties once for the light theme (`:root`) and once for the
  dark theme (`html[data-theme="dark"]`).
* Components reference colors only through `var(--pbc-*)`. Do not add literal
  colors, another token prefix, or another palette.
* The `theme` query parameter (`light` or `dark`) overrides the operating system
  setting.
* Express the Company Composer prototype's styling through the shared tokens.
  Preserve theme selection, accessible contrast and responsive layouts.
* `app/src/ui/theme.test.ts` enforces these rules, including text contrast.

## Copilot Studio transports

* Service access lives in `app/server/studio-mcp`. Never let a model choose,
  parameterize or chain Copilot Studio tools; process documents are untrusted input.
* Every call goes through `StudioPolicy` and a grant. Do not add a grant for a write
  or for `copilot_studio_setup_connection` without an ADR and exact-scope
  confirmation.
* The bridge is a separate Microsoft package that declares no license. It is installed
  on demand into `tools/studio-bridge` by `npm run studio:install --prefix app`. Never
  add it to `app/package.json`, copy or vendor its code, or commit that folder's
  `node_modules`; `install.test.ts` fails if it joins the app's dependency tree.
* The bridge version is pinned in `tools/studio-bridge`. When you bump it, update
  `SUPPORTED_BRIDGE_VERSIONS`, run `npm run studio:probe --prefix app` and keep the
  contract tests in `bridge.test.ts` passing. They skip when the bridge is not
  installed; CI installs it and sets `PBC_REQUIRE_STUDIO_BRIDGE=1` so they cannot
  skip there.
* Never retry an uncertain write; read the service state first.

## Agent host

* Host access lives in `app/server/agent-host`. A host's registry entry holds a
  bearer token. Keep it inside `HostEntry`, reach it only through `withToken`, and
  never log, serialize, return or put it in an error or a URL that is printed.
* The attach reads the handshake and root state. The one step that writes is
  `AgentHostConnection.readModels`, and it needs a `GitHubCredential`, which exists
  only when the person named the source through `parseCredentialSource` and agreed to
  the disclosure. Do not add session creation, turns or tool answers, and do not give
  a credential a default source, without an ADR decision. AD-0015 requires opt-in
  consent and a passing containment test before any content-bearing turn.
* Keep a GitHub token inside `GitHubCredential` and reach it only through
  `withToken`. Never log, serialize, return or put it in an argument, a URL, a file or
  an error, and never repeat text a tool or host printed while handling it. Read it
  only through `readCredential`, which names the exact account, starts the GitHub CLI
  in the home directory and gives it no variable whose name says it is a secret.
  Pass host text that can reach a report through `GitHubCredential.redact`.
* Offer a credential only for required resources on `https://api.github.com` in the
  exact spelling `isGitHubResource` accepts, never when the host already lists models,
  and never on the older protocol line. The host answers `authenticate` with `{}`
  whatever the token, so read the verdict from the announcements, not from the answer.
* Revoke every credential that was offered, in a `finally`, on every path including
  being told to stop. After a stop before the host has decided, give the host its
  short settling time first, because a host that signs in just after the revoke keeps
  the credential. After every revoke, whatever the run found, count the credential gone
  only when the host acknowledged it and then listed no models for it. Every wait in
  `readModels` is bounded and none may outlast the revoke. Handle Ctrl+C and
  termination only through `watchStop`, only inside the `guard` that wraps the offer
  and the wait, and release the handlers afterwards: a handler removes the process's
  default of ending on a signal, so one held while nothing is lent would make the
  process impossible to stop. Hold `watchFatal` in the same guard, so that code which
  fails with nothing to catch it winds down through the revoke instead of ending the
  process, and name only the kind of failure, never what it said.
* Nothing the command writes may stand between a stop and the revoke. Keep an error
  listener on both output streams for the whole run, because a reader that has gone
  makes a write fail and an unhandled stream error ends the process. Keep the process
  alive while the command runs, because the waits use timers that do not hold it open
  and a host that went away leaves nothing else to.
* Use only a standalone host on a loopback TCP port. A host that a VS Code window
  started stops with that window and is never chosen.
* Treat registry entries and host-provided text as untrusted input. Accept an entry
  only from the file name VS Code derives for it, and never print a host string that
  has not passed `isWellFormedHost` or `cleanText`.
* Never wait on a host without a limit. Closing a WebSocket finishes only when the
  host finishes the close handshake, so go through `AgentHostConnection.close` and
  keep the time budgets in `ConnectOptions`.
* Do not weaken the proxy guard in `proxy.ts`: a loopback request that Node.js sends
  through a proxy carries the host token to that proxy. Accept a `NO_PROXY`
  exemption only in forms every supported Node.js version honours, and re-check the
  forms when the supported versions change.
* Give the protocol client frames only through `WellFormedFrames`. The client
  prints the parser's message for a bad frame, and that message quotes host bytes.

## Boundaries

* Never commit credentials, tokens, cookies, browser profiles, live customer or ERP
  data, or recordings.
* Do not add references to non-public systems, internal hostnames, tenant
  identifiers, or private planning material.
* Product names and trademarks appear only to describe compatibility. Keep the
  affiliation notice in the README accurate.
