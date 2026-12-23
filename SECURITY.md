---
title: Security Policy
description: How to report vulnerabilities in Process Blueprint Composer.
---

## Supported versions

Process Blueprint Composer is pre-release. Only the `main` branch receives
security fixes.

## Reporting a vulnerability

Do not open a public issue for a security problem. Report it privately:

1. Use GitHub private vulnerability reporting: open the repository's **Security**
   tab and choose **Report a vulnerability**.
2. If that option is not available, contact the maintainer through their GitHub
   profile, <https://github.com/seangalliher>, and share details only after a
   private channel is agreed.

Include the affected files or endpoints, reproduction steps, the impact you
observed, and a suggested fix if you have one. Reports are handled on a
best-effort basis.

## Security model

The workbench and API are designed to run on a single machine and bind to
loopback. Do not expose the API, the Vite dev server, or a browser's Chrome
DevTools Protocol endpoint beyond that machine. Optional native generation drives
an existing, signed-in browser profile; treat that profile as sensitive and keep
it outside this repository. Never put access tokens, cookies, or credentials in
the repository, the `.env` file's committed example, source files, or logs.

The optional Copilot Studio MCP transport starts Microsoft's published bridge as a
child process with a minimal environment that carries no tokens. The bridge is a
separate Microsoft package that this project does not bundle. You install it on
demand with `npm run studio:install --prefix app`, which checks it against the
integrity hash pinned in `tools/studio-bridge/package-lock.json` and runs no install
scripts. The bridge signs in through your own browser and keeps credentials in
memory only: version 1.0.4 can remember a sign-in in an encrypted per-user cache, and
the Composer always tells it not to, unless you set `PBC_STUDIO_PERSIST_SIGN_IN=1`. The API grants
access to the service by tool name only, and a tool's own annotations, such as a
read-only hint, never grant access. It always refuses connection setup, refuses
environment types you have not allowed (production by default), never answers a
service prompt on your behalf, and never retries a write whose outcome is
uncertain. The developer-run contract probe calls a short, named list of
documented read operations and reads the service's skills; any other service tool
is listed in its snapshot but never called. Probe snapshots stay in the ignored
`local-data/` directory and may contain service tool descriptions, skill text and
guidance, so review them before sharing.

The experimental sandbox process draft action sends the reviewed process
name, goal, ordered steps and selected workflow and standalone agent references
to Studio after explicit confirmation. Entering an agent ID and checking
coverage reads the saved agent's outline for identity and revision checks.
The review displays the supplied ID and a revision fingerprint. It does not
display the outline or request skill files. Creation requests an unpublished draft. A durable local reservation
blocks repeat creation for the same sandbox and local process. Check Studio
manually if the result is uncertain. Other workspaces do not share the
reservation. The action has been tested against a simulated bridge only.

The Composer can create a Sandbox or Developer environment, and only after you review a
plan and type the name of the environment to confirm it. It does that by running the
Power Platform CLI (`pac`) that you installed and signed in yourself, as the account that
you signed it in with: the Composer never sees or stores that sign-in. It runs `pac` for
two things only, to read who it is signed in as (`pac auth who`) and to send one request
to create the environment (`pac admin create`). Every value goes to it as one argument and
never through a shell, after it has been checked against a strict pattern, and the
program is the one on your PATH, or the one named by `PBC_PAC_PATH`. Who `pac` acts as is
read from the lines of `pac auth who` that are named exactly, so a name that someone gave
to a profile or an environment cannot stand in for the account, and the account, the
tenant and the directory identity are all part of the plan. The plan shows what will be
made, who makes it, in which tenant, and what could stop it, and its hash is what your
confirmation is bound to. A confirmation is single-use, expires after ten minutes, and is
checked against the plan again, and spent, just before the request is sent; the request
is sent once, so a request whose outcome is not known is shown as such and never repeated.
One confirmation is handled at a time: another that arrives meanwhile is turned away as busy
and is not queued, so nothing is run later for a page that has gone, and a page that has gone
before the confirmation is spent ends the request and nothing is sent. A failure of `pac`
after it started is not taken for a refusal, because it exits with an error both when it could
not send the request and when it could not read the answer to one that it sent; only what
is known to have sent nothing (it could not be started, or it did not act as the account and
tenant of the plan) is shown as refused, and the rest as an outcome that is not known.
`pac` cannot be told which profile to use, so it acts as whichever profile is active:
the Composer reads who that is immediately before it sends the request, sends nothing
when it is not who the plan names, and reads it again afterwards, and a change that is
still in place afterwards is reported as an outcome that is not known. Two reads cannot
see a profile that is switched away and back between them, and nothing in the Composer can
prevent it. The checks guard against running as the wrong profile by mistake, which is
the case that matters (a profile of another tenant is active), and they are not a defense
against another process of your own user account, which can use `pac` as you can. The plan
tells you not to select or add a profile while a request is being sent. Creation is
refused when `pac` acts as a different account or in a different tenant from the one the
Composer is signed in to Copilot Studio with, when the list of environments could not be
read completely, or when the name is in use, and nothing is ever deleted. The Composer's own
sign-in is read together with the list of environments, while holding the lock that sign-out
and environment changes take, and again after the list, so a plan, a confirmation and a look
for the new environment always compare the identity that the list was read as. When you ask
for the new environment, the Composer refuses to use a list that was read under another
account or tenant than the one that requested it. When the provider's answer labels exactly one
identifier as an environment's, only an environment with that identifier is called the new
one, and only when its type is not shown to be another than the one requested; another with
the name is not, even when it is the only one: it may be somebody else's, and the one that was
named may not be listed yet. When the answer labels several, none is taken for the one that was
made. Without a labeled identifier, an environment is only called the new one when it is the
only one with the name and the requested type, and then it says that it cannot prove it. A
name that has the shape of an environment's identifier is searched for by all of it but its
last character, because the service would look it up as an identifier. A request that is waited
for blocks another until it is found, until ninety minutes have passed, or until you stop
waiting for it, which says that the outcome is not known and sends nothing. A read of the
environments, a selection or a sign-out that does not get its turn on the connection within a
minute is refused as busy and is not run later. `PBC_PROVISIONING_TYPES=none` turns it off.

The optional agent host attach reads what a host offers and, only when you ask, lends it
one GitHub credential for a moment. A running agent host
publishes a registry entry that holds a bearer token. The Composer treats every
entry as untrusted input, keeps the token in a private field so no log, error,
report or serialized object can carry it, connects only to a standalone host on a
loopback address, and refuses a host started by a VS Code window, a named pipe, any
other address and any endpoint text that contains a credential. An entry stored
under a name other than the one VS Code derives for it is ignored, and a host name
that holds anything but address characters is dropped, so a stray or hostile file
can neither stand in for a real host nor put text in front of you. Host-provided
text is stripped of control characters before it is shown, and a frame that is not
valid JSON-RPC is dropped without being printed, because the protocol client would
otherwise echo its first bytes. When Node.js proxy settings (`NODE_USE_ENV_PROXY`
with `HTTP_PROXY`) would send the loopback request, and so the token, to a proxy,
the attach refuses to connect. That guard predicts what Node.js will do. It asks the
runtime whether it already proxies, accepts a `NO_PROXY` exemption only in the forms
every Node.js version honours, and cannot see a proxy that application code applies
some other way. It abandons a host that stops answering instead of waiting on it.

By default the attach performs the handshake and reads the root state. It never
creates a session or starts a model turn, and it signs in only when you ask it to.
With `--authenticate-with` you name where a GitHub credential comes from, either the
`AGENT_HOST_GITHUB_TOKEN` environment variable or the GitHub CLI login of one exact
account. There is no default and no search, so a work login that happens to be the
CLI's default is never picked up. The probe says what it will do and waits for your
yes before it reads anything. It then offers the token to the host, only for a
resource on `https://api.github.com` that an agent requires, only in the exact spelling
GitHub advertises, and never when the host already lists models, so it cannot replace
a sign-in that someone else made. It refuses a host that speaks only the older protocol
line, where a revoke is not known to work. It reads the model list and takes the
credential back before it exits.

Taking the credential back is the part to trust least blindly. The host answers an
offer with success whatever the token is, so the answer proves nothing. The probe
waits for the host to say whether the credential works, bounds every wait, and revokes
on every path it controls: when the host rejects the credential, when it never
decides, when it fails, when you press Ctrl+C or the process is asked to end
(`SIGINT`, `SIGBREAK`, `SIGTERM` or `SIGHUP`), when the terminal or pipe it writes to
goes away, and when code fails with nothing to catch it. A host decides a moment after
it takes a credential, so when you stop the probe before the host has, the probe gives
it a few seconds to decide before it revokes. A host that signs in just after the
revoke would otherwise be left holding the credential. After every revoke the probe
counts the credential as gone only when the host acknowledged it and then lists no
models for the credential, which it did not before the offer. If the host does not show
that in time, the probe exits with an error and a warning. The warning can be a false
alarm when something else signed the host in meanwhile. A host that decides later than
the probe is willing to wait can still keep the credential, and a process that is killed
outright, or that dies of a fault in the runtime itself or an out-of-memory abort, or a
power loss in the few seconds the credential is on the host, cannot take it back. Stop
the host with `code agent kill` if that happens, and for a host that only the Composer
uses delete its data directories too, because whether a host keeps a credential
anywhere other than its memory has not been verified.

The token lives in a private field, so a log, an error, a report or a serialized
object cannot carry it, and it is never put in a URL, an argument or a file. A host that
echoes the token back, for example in a model name, cannot get it into a report,
because every exact copy is hidden. The GitHub CLI is started in your home directory,
so a program of that name left in the folder you run the probe from is never used,
and without any variable whose name says it is a secret, so it never sees the host's own
token. Prefer a fine-grained token with only the Copilot Requests permission over a
GitHub CLI token, which usually carries wider permissions. The credential belongs to
the host, not to the probe, so use a host that only the Composer uses.

A host runs with your privileges and its agent has shell and file tools, so start
one only on a machine and account you trust.
