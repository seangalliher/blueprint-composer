---
title: Governed Lifecycle Offline Service
description: Integration contract for revision-bound review, source-change proposals, and isolated exact-action execution.
ms.date: 2026-09-11
---

## Scope

The offline slices implement
[human authority](../architecture/decisions/AD-0003-human-authority-and-review.md),
[source stewardship](../architecture/decisions/AD-0004-agent-operated-lifecycle.md),
and [bounded action](../architecture/decisions/AD-0006-bounded-agent-action.md).
The architecture decisions were accepted by the project owner on 2026-11-05.
Acceptance records direction, not production readiness. This implementation does
not approve organizational hosting, native execution, publication, or ERP operations.

The application service is
[GovernanceService](../../app/server/governance.ts), backed by
[strict domain schemas](../../app/src/domain/governance.ts) and an injected
[SQLite repository](../../app/server/governance-repository.ts).
The app registers review, source-proposal and isolated-action routes alongside
evidence and inventory routes. The reviewer UI is mounted in Decision Lab and
reports unavailable under the default resolver. Trusted request-local identity
composition is available only through TEST_ONLY fixtures; production denies by
default, and organizational authentication is not implemented.

## Composition Contract

Construct `GovernanceService(options)` with the following server-owned dependencies.
Do not expose repository primitives or adapter methods as application endpoints.

* `repository`: `new SqliteGovernanceRepository(database)` accepts an existing
  `DatabaseSync`. It owns only `governance_records` and its index, never opens or
  closes the connection, and does not modify blueprint or native-artifact tables.
* `currentRevision(workspaceId, processId, principal)`: a synchronous,
  permission-enforcing resolver returning `GovernedRevision` or `undefined`.
  The envelope contains `workspaceId`, `processId`, `revision`, and `blueprint`.
  The revision contains `blueprintId`, `revisionId`, `version`, and `contentHash`.
  Use `governanceHash(blueprint)` for the complete canonical JSON snapshot;
  object-key order is normalized and array order is preserved. Supply a stable
  immutable revision ID from the revision repository. A version counter alone
  or a `reviewStatus: reviewed` annotation is not an approval.
* `identity.current()` and `identity.lookup(id)`: trusted server callbacks returning
  `Principal` or no identity. Bind `current()` to the request using a server
  closure or request-local context, never a client header, body, or globally
  mutable user selection in shared hosting. `lookup` must reflect revocation.
* `mode: isolated-local`: explicit opt-in for local fixtures only. Both omitted
  mode and `production` deny all access. `organization` identities are rejected
  even when provided by a callback; organizational authentication is not
  implemented. Every accepted actor is recorded as `isolated-local`.
* `clock`: optional synchronous function returning a `Date`; tests inject it.
* `authorizationPolicy`: optional strict limits. Defaults require distinct maker
  and reviewer, a seven-day maximum review lifetime, and 100 pending reviews per
  process. Pending counts are computed in SQL, not from a truncated page.

The principal includes `id`, `kind` (`human` or `agent`), `authentication`, and
explicit workspace grants. Each grant lists `roles`, `processIds`, and
`sourceIds`; there are no wildcard grants. Roles are `reader`, `steward`,
`process-reviewer`, `deployment-reviewer`, `action-reviewer`, `action-proposer`,
`executor`, and `policy-admin`. Maker/reviewer separation and human decision
requirements remain enforced even if an agent has a reviewer role.

Use the same database connection as the owning store when integrating there.
Configure its durability and locking policy before injection, including
`synchronous=FULL` and a bounded busy timeout. Do not open another connection to
the existing store's exclusively locked file. Repository transactions use
`BEGIN IMMEDIATE` for outer work and savepoints for nested work, rolling back the
failed scope without committing its caller's transaction. Asynchronous callbacks
are rejected. Resolvers must be bounded local reads, not network calls.

## API Handoff

Every mutating method accepts `unknown` and validates its exported strict request
schema. Shared command fields are `workspaceId`, `processId`, `expectedRevision`,
`correlationId`, and `idempotencyKey`. Bodies must not contain `principal`,
`actor`, `reviewer`, role claims, approval records, or server-generated metadata.
The API layer supplies identity independently and returns the service result.

### Review And Source Methods

* `inspectProcess(input)` uses `inspectProcessSchema` and returns the permitted
  `GovernedRevision`. Inputs are workspace and process IDs; role is `reader`.
* `requestReview(input)` uses `requestReviewSchema` and returns `ReviewTask`.
  Add `scope`, `reason`, and `expiresAt` to the command. Scope is
  `process-acceptance` or `deployment-permission`; role is `steward`.
* `listReviews(input)` uses `listReviewsSchema` and returns `ReviewTask[]`.
  Inputs are workspace, process, and optional `limit`/`offset`; role is `reader`.
  Default page size is 25, maximum 100. Inspect/list/decision operations refresh
  superseded or expired tasks; there is no background queue worker.
* `inspectReview(input)` uses `inspectReviewSchema` and returns
  `{ task, decisions, proposal? }`. Add `reviewId` to workspace and process IDs.
  Role is `reader`, with source and affected-process access rechecked. Returned
  snapshots, semantic changes, exact passages, validation evidence, and unresolved
  conflicts can be displayed without editing the proposed content.
* `delegateReview(input)` uses `delegateReviewSchema` and returns `Delegation`.
  Add `reviewId`, `subjectHash`, `scope`, `delegateeId`, `reason`, and `expiresAt`.
  The grantor must be a currently authorized human reviewer. Delegation is only
  to another permitted human reader, for this exact task/hash/scope, without
  chaining. Neither maker nor executor may use delegation for self-approval.
* `decideReview(input)` uses `decideReviewSchema` and returns `ReviewDecision`.
  Add `reviewId`, `subjectHash`, `scope`, `outcome`, `reason`, `expiresAt`, and
  optional `delegationId`. Outcomes are `approved`, `rejected`, or
  `changes-requested`. The human needs `reader` and the scope-specific reviewer
  role, or a valid exact delegation. Decisions are immutable; a second command
  cannot replace a closed decision. Decision expiry cannot exceed task or
  delegation expiry. Current reviewer/grantor authority is rechecked on use.
* `proposeSourceChange(input)` uses `sourceChangeSchema` and returns
  `SourceChangeProposal`. Add `oldSource`, `newSource`, `reason`, `expiresAt`,
  and `budget`; role is `steward`. Each source reference contains `sourceId`,
  `revisionId`, and `contentHash`. The result includes `reviewId`.

Source changes require two more trusted callbacks: `sourceRevision` resolves an
exact permitted source revision, and `sourceImpact` returns permitted process
variants and workflow references with a truthful `complete` flag. Missing source
access or impact data denies the command. Referenced processes also require read
permission. Revoked source-revision access denies replay, inspection, and decision.

The source command compares full source hashes and changed line positions,
retains exact old/new passages, lists explicitly source-linked nodes, and keeps
the baseline and draft candidate. It replaces only the source snapshot; node
logic, agent instructions, and edges remain unchanged. Derived passages,
conflicting prose, and business semantics stay unresolved for human analysis.
Metadata-only changes remain inspectable in the baseline and candidate.
Both the existing server schema and canonical graph/source validators run.

Budget fields are `maxCharacters`, `maxChangedPassages`, `maxAffectedNodes`, and
`deadline`. Hard ceilings are 50,000 combined old/new characters, 100 changed
line positions, 120 affected nodes, 2,000 combined lines, and a deadline at most
30 seconds ahead. Exhaustion fails without truncating a proposal. No model,
prompt execution, URL fetch, browser, or external tool is involved. Treat source
text as untrusted display data when rendering; never turn it into instructions.

Proposal and review creation commit atomically. Identical generated proposal
content reuses the original proposal/task, including its original maker and
expiry. Approval accepts only that proposal hash against its base revision. It
does not install the candidate as the current revision. Adoption and subsequent
review of a new immutable revision belong to the main revision integration.

### Isolated Action Methods

* `observeActionState(input)` uses `observeActionSchema` and returns
  `ActionObservation`. Add `target`; role is `reader`. State comes from the
  injected adapter's separately authorized read identity, never the body.
* `createStandingPolicy(input)` uses `createStandingPolicySchema` and returns
  `StandingPolicy`. A human needs `policy-admin` and `action-reviewer`.
  Inputs pin `processApprovalId`, `executorId`, `readIdentityId`, `tool`, `target`,
  `versions`, `modes`, `reversible`, `bounds`, `reason`, and `expiresAt`.
  The referenced approval must accept the exact current revision, not a proposal.
  Policies are immutable version-one records; changed authority needs a new policy.
* `disablePolicy(input)` uses `disablePolicySchema` and returns `PolicyState`.
  Add `policyId` and `reason`; a human `policy-admin` can stop new effects even
  after the process changes. There is no automatic re-enable operation.
* `proposeAction(input)` uses `proposeActionSchema` and returns `ActionIntent`.
  Role is `action-proposer`. Inputs pin policy ID/version, executor ID, mode,
  tool, target, parameters, versions, observation ID/state hash, cost, reason,
  and expiry. The service supplies identities and policy/content hashes.
  Exact-approval mode also creates a business-action review task.
* `inspectAction(input)` uses `inspectActionSchema` and returns
  `{ intent, policy, observation, effect?, evidence? }`. Inputs are workspace,
  process, and intent IDs; role is `reader`. Combine this with `inspectReview`
  before asking a human to decide an exact action.
* `executeAction(input)` uses `executeActionSchema` and returns
  `Promise<ActionEffect>`. Add `intentId`, `intentHash`, and, for exact approval,
  `approvalId`. The caller must be the pinned executor with `executor` role.
* `reconcileAction(input)` uses `reconcileActionSchema` and returns
  `Promise<ActionEffect>`. Add `intentId`, `intentHash`, and `effectId`.
  It reads an existing receipt through authorized identities without issuing
  another effect. Supply the intent's original revision even if it is now stale.

Actions require `actionVersions(workspaceId, processId)` and `actionAdapter`.
Versions pin `capabilityVersion`, `bindingVersion`, and `adapterVersion`; the
process revision and immutable policy hash/version are checked separately.
The supplied `SqliteIsolatedActionAdapter` supports only `isolated.set-value` on
an `isolated-test-record` with one integer `value` parameter. Its `seed` method
initializes fixture state without overwriting it after restart. Its separate
state and receipt tables never touch an ERP record or native workflow.

Policy bounds cover the allowed value range, per-action cost, total cost budget,
effect count, evidence age, timeout, and reconciliation count. Cost is an explicit
fixture budget unit, not measured cloud spend or currency. Read and write
identities must differ and remain authorized. `observe` and `propose` modes
cannot execute. `standing` mode permits only explicitly reversible fixture work.
`exact-approval` requires an unexpired, independent human business-action decision
for that intent hash. Process review is never substituted for action approval.

## Durability And Recovery

Command receipts are keyed by workspace, trusted principal identity, and
idempotency key. Changed operation/body under the same key is rejected. Records
are separate for requests, decisions, policies, observations, intended effects,
attempts, and observed outcomes. Denials have bounded codes and audits; malformed
or unauthenticated bodies are not retained in the audit. Adapter exception text
is not returned or persisted.

Execution reserves the budget and a unique effect record in one transaction
before calling the adapter. An exact intent can be dispatched at most once by
the service. The SQLite fixture also atomically compares the expected state and
stores the effect receipt. Concurrent/repeated calls cannot multiply the effect.
Terminal or uncertain results replay as historical status, not renewed authority.
No amount of replay grants another attempt or refunds an uncertain reservation.

An ambiguous timeout or invalid result becomes `uncertain` with
`RECONCILIATION_REQUIRED`. An interrupted `attempting` record becomes uncertain
after its persisted attempt deadline when inspected or replayed. Reconciliation
is read-only, limited to three attempts at most, and allowed after approval expiry
or a process/binding change; the original adapter and read identity must remain
available. No receipt means unknown, not proof of non-execution. Operator
escalation is required when reconciliation is exhausted. There is no blind retry,
live compensation, or claim of exactly-once execution across external systems.

## Validation And Remaining Gates

[The focused tests](../../app/server/governance.test.ts) cover
wrong workspace/role, body spoofing, agent/self-approval, scope/hash mismatches,
delegation expiry/revocation/chaining, stale revisions, rejection, replay/body
conflicts, source ACLs, prompt injection, budgets, pinned versions, changed state,
missing evidence, disabled policies, concurrent calls, invalid readback, and
ambiguous timeouts. Temporary on-disk SQLite databases are closed and reopened
to verify proposal rollback, decisions, reserved budgets, interrupted actions,
and reconciliation without another effect.

Run `npm --prefix app test -- server/governance.test.ts --maxWorkers=2`.
The domain, service, repository and tests passed TypeScript checks. Registered
endpoint composition, revision/source access, error translation and actual HTTP
requests are covered by [workspace-route tests](../../app/server/workspace-routes.test.ts).
[Review-queue browser checks](../../app/src/ui/review-queue.browser.test.ts)
exercise the guarded presentation with isolated fixtures, not production sign-in.

Production request-scoped organizational identity, source ACLs and reviewed shared
hosting remain unimplemented. Route registration and local TEST_ONLY identities do
not satisfy those gates or supply a human architecture/business approval.

A native pilot additionally needs explicit owner approval for environment,
records, action, identities, and limits; verified least-privilege read/write
permissions; a capability and binding manifest; compare-and-set/idempotency
semantics; timestamped independent readback; recovery and stop evidence; and
reviewed retention/audit controls. Unsupported native guarantees must remain
proposal-only. No live adapter, cloud provisioning, credentials, publication,
or native business action is included in this slice.
