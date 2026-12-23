---
title: Portable Packs and Offline Automation Compatibility
description: Recorded offline pack and automation compatibility, deterministic extraction, safety limits, deferred optional BPM adapters, and remaining AD-0008 and AD-0009 criteria.
ms.date: 2026-09-11
---

## Delivery Boundary

The first offline slices of [AD-0008](../architecture/decisions/AD-0008-interoperable-process-packs.md)
and [AD-0009](../architecture/decisions/AD-0009-microsoft-automation-modernization.md)
provide pure portable-pack functions, deterministic extraction of supported supplied-file
snapshots and templates, automation preview, and local draft-import routes with
persistence. This records implemented offline slices, not either decision's full
acceptance criteria. Acceptance of the decisions themselves is recorded in their
Decision Records.

The domain and automation-adapter functions contain no network client, filesystem
write, expression evaluator, trigger invocation, credential lookup, or alternative
runtime. Import, template creation, proposals, and review-plan construction make zero
external calls. Local route/store integration does persist validated draft packs;
it does not change source systems, native workflows, or cloud services.

The canonical graph is explicitly an inspection procedure. The separate versioned
automation record retains the sanitized as-declared source structure. Source branches,
loops and failure paths are not relabeled as a successful linear business workflow.
Executable source-to-target coverage is zero. The only target projection is an isolated,
unpublished, tool-free Copilot Studio review plan.

## Local Intake Integration

[app.ts](../../app/server/app.ts) registers the intake handlers in
[workspace-routes.ts](../../app/server/workspace-routes.ts) under the existing
`localBoundary` middleware:

* `POST /api/packs/preview` validates a supplied portable pack and returns a new draft
  variant without persistence. Workspace collision checking is explicitly
  `not-performed`; this preview does not reserve IDs.
* `POST /api/automation/preview` validates a supplied base64-encoded JSON/ZIP snapshot
  and returns a sanitized pack, coverage, redactions, and unresolved dependencies.
  It does not persist the snapshot or start native authoring.
* `POST /api/packs/import` calls `BlueprintStore.importPack` in
  [store.ts](../../app/server/store.ts). It persists new draft blueprints and catalog
  processes, appends their immutable revisions, and stores pack lineage and allocated
  IDs. The final transaction rechecks collisions and idempotency; matching replay
  returns the stored result, while changed requests or occupied IDs are rejected.

Intake is an unauthenticated, editor-like local operation, matching the existing
blueprint/catalog writes. The boundary requires a loopback peer, an allowed Host and
Origin, and rejects Authorization and API-key headers. These checks are not user
authentication. `localOwner`, rights, and `suppliedSanitized` are caller declarations,
not verified identity, source permissions, or approval. Responses explicitly report
`declarationsAuthenticated: false`; imported revisions record a null actor. No
authenticated actor, approval record, organizational ACL, or retention policy is
supplied by intake.

Registered governance and agent-inventory routes have a separate principal gate.
Their current resolver depends on `TEST_ONLY.workspace`, which the app rejects outside
tests. Registration does not establish production identity integration; without a
separate trusted identity provider, those governed operations fail closed.

## Public APIs

The domain implementation is [process-packs.ts](../../app/src/domain/process-packs.ts).
Its existing dependencies are the canonical blueprint validator, managed-process schema,
Zod, and platform Web Crypto. All functions return new data or validation results;
none persist, merge, replace, or approve records.

```typescript
validateProcessPack(input: unknown): ProcessPack
encodeProcessPack(input: unknown): string
decodeProcessPack(input: string): ProcessPack
importProcessPack(input: string, options: PackImportOptions): Promise<{
  pack: ProcessPack
  lineage: {
    packId: string
    revision: number
    hash: string
    blueprintIds: Record<string, string>
    processIds: Record<string, string>
  }
  authority: 'draft-only'
}>
createBlueprintTemplate(
  input: unknown, options: { id: string; createdAt: string }
): Promise<ProcessPack>
proposeAgenticVariant(
  input: Blueprint, options: AgenticProposalOptions
): Promise<AgenticProposal>
sourceOperationCheck(
  sources: readonly PackSource[], dependentSourceIds: readonly string[],
  at: string, requireFresh?: boolean
): { allowed: boolean; reasons: string[] }
comparePackSources(previous: readonly PackSource[], next: readonly PackSource[]): SourceChangeProposal
canonicalJson(input: unknown): string
parseBoundedJson(input: string): unknown
portableHash(input: string | Uint8Array): Promise<string>
assertPortableContent(input: unknown): void
portableTextIssue(value: string): 'secret' | 'environment' | undefined
portableSecretField(key: string, value: unknown): boolean
portableDeclarationType(value: unknown): boolean
requirePortablePath(value: string): void
```

`AgenticProposal` and `SourceChangeProposal` above describe inferred return types,
not additional exported type aliases. `PackImportOptions` requires `namespace`,
`localOwner`, `importedAt`, and `existingIds`; `allowedClassifications` is optional.
Callers must supply occupied IDs from their own storage transaction before persisting
the returned variant. An empty occupied-ID list does not inspect a workspace database.

`AgenticProposalOptions` requires `variantId`, `expectedBaselineHash`, `afterNodeId`,
`createdAt`, and `purpose` (`summarize-evidence` or `explain-exceptions`). Its result
contains `schemaVersion`, `baselineHash`, `variant`, `diff`, `bounds`,
`reviewRequired: true`, and `executable: false`. The diff includes added nodes/edges,
before/after edge changes, unchanged node IDs, retained approval IDs, and no removed nodes.
Source comparisons return `reviewRequired`, changes (`missing`, `added`, `changed`,
`ownership-conflict`, or `revision-conflict`), and `action: proposal-only`.

The server implementation is [automation-import.ts](../../app/server/automation-import.ts).

```typescript
importAutomationSnapshot(
  input: Buffer | string, options: AutomationImportOptions
): Promise<AutomationImportResult>
buildAutomationReviewProjection(
  input: unknown,
  options: AgenticProposalOptions & { processId: string; expectedPackHash: string }
): Promise<AutomationReviewProjection>
```

These two return names describe inferred types. `AutomationImportOptions` extends
`PackImportOptions` with an explicit supported `format`, relative `filename`, optional
ZIP `entry`, `mode: ingest | coexist`, optional `sensitivePointers`, and source metadata
excluding `system`, `locator`, and `contentHash`. The importer computes those three
fields. Identity, revision, owner and rights supplied by the caller are declarations,
not authenticated tenant observations.

The import result includes the draft pack and lineage, raw `sourceHash`, `selectedHash`,
`selectedPath`, `archiveParts`, complete construct `coverage`, and zero-valued
`externalCalls`/`sourceWrites`. Archive-part records contain only path, byte count, hash,
and selected-workflow/opaque-metadata disposition. The review-projection result includes
the proposal, `plan`, pinned pack hash, source ID, target blockers, `reviewOnly: true`,
`executableCoverage: 0`, `sourceDefinitionsUnchanged: true`, and
`upstreamApprovalTransferred: false`. It does not start an authoring job.

## Pack Contract and Encoding

The pack schema is `pbc.process-pack/v1`. Required fields are identity/revision/time,
mode, processes, canonical blueprints, sources, parameter contracts, references, and
extensions. Process records carry `sourceIds`, `sourceOwnership`, `sourceOwner`, and
`overlayOwner` separately from the locally managed process. Each source retains its
system, artifact identity, revision, content hash, relative locator, owner, read/reuse/
redistribution declarations and basis, classification, and freshness interval/state.

References retain source revision and locator with an explicit `reference-only`
authority. Kinds include revision, review, policy, dependency, catalog, agent-role,
fixture, and validation. A reference is not the referenced content, an approval record,
or a claim that a dependency was resolved. Missing source/blueprint dependencies and
duplicate IDs/references/parameters are rejected.

Exactly two known extensions are supported:

| Extension             | Payload version             | Content                                                      |
| --------------------- | --------------------------- | ------------------------------------------------------------ |
| `x-pbc-automation-v1` | `pbc.automation/v1`         | Adapter `1.0.0`, source structure, inventory and gaps        |
| `x-pbc-template-v1`   | `pbc.blueprint-template/v1` | Pinned source hash, parameterized document, binding contract |

Known extensions survive encode/decode and variant import. Local blueprint references
are remapped while original workflow pointers and source identifiers remain intact.
Unknown pack-envelope properties, extension names, extension versions, and WDL schema
versions fail closed. There is no catch-all extension passthrough.

Locators validate their relative path and optional fragment independently. A fragment
must be an empty or slash-prefixed JSON Pointer with valid `~0`/`~1` escapes. Dot
segments are rejected in both parts, including `a#../b` and `a#/../b`; percent-encoded
text, backslashes, extra fragment delimiters, and control characters are rejected
without decoding or normalization. Empty JSON Pointer tokens and valid escaped
property names remain intact. A locator is inert data, not a filesystem path evaluator.

Encoding recursively sorts object keys by JavaScript UTF-16 code-unit ordering,
preserves array order, emits compact ECMAScript `JSON.stringify` scalar representations,
and appends exactly one LF. Encode the returned string as UTF-8, without a BOM. Unicode
is not normalized; lone surrogates, non-JSON objects/accessors, sparse arrays, unsafe
integer values, and nonfinite numbers are rejected. Negative zero encodes as `0`.
This is a project-specific deterministic encoding, not a claim of universal JSON
canonicalization compatibility. Decode accepts ordinary JSON whitespace but rejects
duplicate decoded property names, including Unicode-escaped aliases, and prototype keys.

Pack hashes are SHA-256 of these exact UTF-8 bytes including the final LF. Source hashes
identify the exact supplied file/archive bytes; `selectedHash` identifies the selected
JSON entry bytes. Formatting-only source changes can therefore change source lineage
without changing behavior. A template baseline hash covers the sanitized source document
before placeholder insertion. Hashes are identities, not signatures, rights proof, or
evidence that two workflows are behaviorally equivalent.

## Ownership and Isolation

| Mode       | Source authority                    | Import behavior                                         |
| ---------- | ----------------------------------- | ------------------------------------------------------- |
| Standalone | Local source and process owner      | No BPM source/dependency required                       |
| Ingest     | Retained original source ownership  | A separate local draft/variant manages a permitted copy |
| Coexist    | Explicit external source authority  | Read-only source snapshot plus locally owned overlay    |

Import allocates namespace-scoped pack, process, blueprint, node, edge, and evidence
IDs, rejecting collisions with original identities and caller-supplied occupied IDs.
It resets local versions to 1, forces draft review status, clears workflow links, and
assigns only the local variant/overlay owner. Original source ownership and upstream
review references are not transferred or promoted. Repeating the same operation is
deterministic; replay into occupied IDs requires a new namespace. Persistence of lineage
and transactional duplicate checks are implemented by the current local store, including
idempotency replay of the original result. The pure importer alone does not inspect or
write storage. Authenticated actor attribution and approval records remain unimplemented
for local intake.

Read, reuse, and redistribution must all be explicitly declared. Unknown/restricted
classifications and revoked/deleted sources cannot enter a pack. Imports default to
public/internal classifications; confidential content requires an explicit caller
allowlist. These checks do not implement an organizational ACL or redistribution policy.

`sourceOperationCheck` examines only listed dependencies. Independent standalone work
with no dependencies remains available during an external outage. Freshness-sensitive
operations require a current observation whose interval includes the supplied time.
Permitted offline review may set `requireFresh: false`; this never bypasses revoked/
deleted sources, denied reuse/read rights, or disallowed classification. Source changes,
same-revision hash conflicts, missing sources and ownership changes produce proposals,
not synchronization, deletion of local content, or automatic ownership changes.

## Source Compatibility Matrix

| Source/input                                                    | Current support | Exact boundary                                                           |
| --------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------ |
| Power Automate solution workflow JSON                           | Offline slice   | `schemaVersion: 1.0.0.0`, `properties.definition`, connection references |
| Power Automate ZIP carrier of selected solution workflow JSON   | Offline slice   | Select `Workflows/*.json`; XML metadata is opaque, safety-checked only   |
| Logic Apps raw WDL definition JSON                              | Offline slice   | Explicit 2016-06-01 schema URI and four-part `contentVersion`            |
| ZIP carrier of selected raw WDL JSON                            | Offline slice   | Root JSON entry only; no project/deployment interpretation               |
| Power Automate non-solution/legacy package                      | Unsupported     | Separate packaging/identity/dependency adapter required                  |
| Logic Apps Consumption ARM resource/template                    | Unsupported     | No deployment-envelope extraction or expression interpretation           |
| Logic Apps Standard Stateful/Stateless workflow/project         | Unsupported     | Explicit kind/project envelopes rejected, not silently flattened         |
| Desktop/RPA, Dataverse business-process flow, custom assemblies | Unsupported     | No corresponding source adapter                                          |
| BPMN, DMN and Visio packages                                    | Unsupported     | No format compatibility claim                                            |
| Other third-party process-repository packages                   | Unsupported     | No live-repository compatibility claim                                   |

The accepted WDL URI is
`https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json`
with or without the final `#`. Hosting kind remains `unspecified` for raw definitions;
no Consumption/Standard or stateful/stateless behavior is inferred. Recognized envelope
and structural checks are not full service-side WDL/connector validation.

Power Automate archive carriers permit the selected workflow, additional explicitly
inventoried workflow JSON entries, and optional `solution.xml`, `customizations.xml`,
and `[Content_Types].xml`. Multiple workflows require an explicit selection and are
never merged. Unselected parts are syntax/safety checked but not semantically imported.
Solution hierarchy, package signatures, connection/environment component resolution,
and complete solution compatibility are not implemented.

Optional BPM adapter decision: `DEFER LIVE ADAPTERS`. This is a technical adapter
choice made while building the first slice. AD-0008 itself is accepted separately, in
its Decision Record. The existing standalone core and offline
pack/automation work continue without a BPM product, license or connection gate; the
remaining full-lifecycle criteria below still apply. Reconsider an optional
third-party repository adapter only with a permitted, owner-sanitized structured
fixture and verified license, authentication, read/reuse/redistribution rights, field
ownership and freshness semantics before integration. Preserve source identity,
controls and review boundaries; never replace authoritative source data with
generated answers. No third-party service was contacted and no live adapter was
exercised.

## Construct Compatibility Matrix

Every non-root JSON property value and array item, including containers, receives exactly
one inventory row with its original JSON Pointer. Trigger/action counts refer to the
recognized trigger/action containers; unknown nested metadata remains opaque inventory.
Package XML is inventoried at the part level, not as workflow constructs. Coverage is
reported independently of target executable coverage.

| Construct                                                          | Status/boundary                                                               |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Schema/version/type declarations                                   | Structurally mapped declarations; not executable proof                        |
| `runAfter`, including Succeeded/Failed/Skipped/TimedOut and joins  | Preserved; same-scope references, unique outcomes and acyclicity checked      |
| `If`/else, `Switch`/cases/default, `Scope`                         | Nested source structure retained opaque; no target branch/join implementation |
| `Foreach`, `Until`, concurrency and loop limits                    | Retained opaque, including body and expressions; no iteration occurs          |
| Compose and variable initialization/mutation                       | Deterministic declarations retained opaque, never replaced or evaluated       |
| ParseJson, Select, Query, Join, Table                              | Retained opaque; no schemas, expressions or transformations executed          |
| Response, Terminate, Wait                                          | Retained opaque; source termination/timing are not target controls            |
| Request/Recurrence and recognized connector triggers               | Inert declarations; no callback, polling or subscription creation             |
| OpenApiConnection, ApiConnection, HTTP and webhook variants        | Binding required; connector/operation identity retained when not sensitive    |
| Workflow, Function, ServiceProvider                                | Unresolved child/connection dependency; no retrieval or invocation            |
| Approvals exposed through connector operations                     | Retained as declared operations with unresolved reviewers/expiry/bindings     |
| Expressions, references, filters, retries, pagination, async flags | Preserved opaque unless security requires redaction; no expression evaluation |
| Secure parameters and secured runtime inputs/outputs               | Redacted values, retained type/configuration, binding review required         |
| Unknown actions, JavaScriptCode and custom constructs              | Explicit unsupported construct plus inert/redacted metadata                   |
| Unknown ordinary properties                                        | Preserved opaque and inventoried; never silently promoted to executable logic |

The four inventory statuses are `mapped`, `opaque`, `binding-required`, and
`unsupported`. A parent construct's status does not erase its children's individual
findings. Missing/unknown runAfter outcomes, scope-crossing references, dependency cycles,
malformed control containers and duplicate Switch cases fail intake. Other richer
runtime constraints are not fully validated; opaque retention is deliberately not a
claim that the source would deploy successfully.

## Redaction and Parameterization

Before returning or exporting an import, the sanitizer replaces values with
`[redacted]` while retaining structural keys, positions and a reason/pointer inventory.
It removes secured parameter defaults/allowed values, secured runtime inputs/outputs,
authentication fields, known secret fields/patterns, headers, connection/environment
identifiers, URLs and email-like values, metadata/descriptions/code, tracked properties,
static results, parameter defaults, and literal request bodies/queries/connector inputs.
Safe expression strings in ordinary logic are retained but never evaluated.

Secret-like names such as `token1`, `accessTokenHint`, `privateKey`, `hmacSignature`,
and `signature2` are checked at every nesting level. A secret-named parameter/property declaration
retains only a recognized type label; its other contents, including unknown nested
fields, are redacted. Scalar fields and non-declaration objects receive no blanket
`parameters`/`properties` exemption. The export validator independently rejects
unredacted sensitive contents and accepts sanitized declarations and parameter
placeholders. Known numeric token-count/limit/budget fields and contract enums such as
`binding: secret` remain valid; string or object values do not inherit the numeric
metric exception.

Key-name matching is finite and case-insensitive. `private.?key` and `hmac` match
substrings; `authorization`, `authentication`, `cookie`, `signature`, and `sig` match
prefixes. Prefix matching is conservative: benign names such as `signal` are also
redacted.

Caller `sensitivePointers` handle additional classified content. These pointers must
resolve; invalid or redundant selections hidden by a parent redaction are rejected.
The finite key-name dictionary and value patterns can miss labelled, unlabelled, or
encoded secrets. Supplied content must be sanitized/approved by its owner, with additional sensitive
locations explicitly identified. This implementation is not a general DLP scanner or
an access-controlled source archive. Raw automation input is not persisted or passed
to a model. Local pack import persists the validated portable representation, not the
original automation file.

Typed pack parameters carry source pointers and input/environment/secret binding classes,
never environment values or credentials. Template creation inserts exact
`{ "$pbcParameter": "parameter-name" }` placeholders at existing redacted locations
or declared parameter defaults, preserving the as-declared automation record separately.
It cannot replace arbitrary deterministic values. Parameter references must resolve to
the same source. The parameterized document is a non-executable blueprint template, not a
deployable Power Automate/Logic Apps definition.

## Proposal and Target Boundary

A proposal inserts exactly one advisory agent after an existing read/rule node with
one unconditional continuation. No original node or approval branch is removed or
rewritten. It records the single rerouted edge and added input edge and revalidates the
canonical graph. The caller pins the entire baseline blueprint hash; the isolated
automation projection additionally pins the pack hash. Changed source or overlay content
requires a fresh review rather than replaying an older proposal.

The proposal has zero tools and requests a 4,000-character review brief. This is a
proposed instruction budget, not a verified native output quota. No model is invoked.
`buildAutomationReviewProjection` calls the existing pure
[buildStudioDraftPlan](../../app/src/domain/studio-draft.ts) with a new process/blueprint
variant. Its one advisory agent retains the existing structured review output with
`executionState: not-executed` and `requiresHumanReview: true`. Source-control, integration,
and approval mappings remain explicit blockers/unconfigured nodes. Nothing saves,
reopens, runs, publishes, or transfers upstream approval.

## Exact Limits

All limits reject the input; none silently truncate. Source JSON and the final expanded
pack/template must each fit their bounds, so an input near a source limit may still
exceed the final artifact limit after inventory is added.

| Boundary                           | Limit/rule                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| JSON or encoded pack               | 2,097,152 UTF-8 bytes                                                         |
| JSON depth                         | 32 below the root, independently checked at input and final artifact          |
| JSON values / string               | 50,000 visits / 200,000 UTF-16 code units                                     |
| Pack collections                   | 20 processes, 20 blueprints, 100 sources, 4,000 parameters, 200 references    |
| Known extension arrays             | 20 automation records and 20 template records                                 |
| Pack identity / import namespace   | 100 / 40 ASCII identifier characters                                          |
| Common metadata / source pointer   | 1,000 characters                                                              |
| Relative locator path              | 500 characters before its fragment; 1,000 total                               |
| Supplied ZIP                       | 5,242,880 bytes                                                               |
| ZIP entries                        | 64, including directories                                                     |
| Expanded ZIP                       | 2,097,152 bytes per entry; 8,388,608 bytes aggregate                          |
| ZIP compression ratio              | Expanded bytes at most 100 times max(1, compressed bytes), per entry          |
| ZIP names                          | 240 ASCII characters; no traversal, normalization, case collisions or aliases |
| ZIP features                       | STORE/DEFLATE, single disk, version-needed at most 2.0; UTF-8 flag only       |
| Unsupported ZIP features           | Encryption, data descriptors, ZIP64, symlinks/devices, alternate-name extras  |
| Accepted ZIP extra fields          | Timestamp `0x5455` and NTFS `0x000a`, bounded by their declared lengths       |
| ZIP integrity                      | Matching local/central metadata and names, exact extents, actual sizes, CRC32 |
| XML                                | UTF-8; depth 32; 20,000 elements; no DOCTYPE, PI or external relationships    |
| Workflow structure                 | 200 actions, 10 triggers, 8 action-container levels                           |
| Construct/redaction inventories    | 4,000 each; 4,000 unresolved dependency records                               |
| Caller sensitive pointers          | 100 unique pointers                                                           |
| Trigger/action names and types     | 120-character identifier subset / 100-character alphanumeric type             |
| Advisory proposal                  | One added agent per call; at most four total review agents                    |
| Existing review compiler           | One to four agents, acyclic canonical graph, 60,000 source JSON characters    |

Generated parameter contracts and template parameter names share the 4,000-parameter
bound. The 2 MiB, depth, and value-visit bounds remain independent constraints; the
collection ceilings do not promise that every maximum-size combination fits. Regression
fixtures import 120 HTTP actions with 480 redactions/parameters and 200 HTTP actions
with 600. Each includes literal URI, header, and body redactions. More detailed inputs
can exceed the final artifact budget even below 200 actions.

The exported `PortableLimitError` class exposes a `code` for caller translation.
Pack bounds use `PACK_BYTE_LIMIT`, `PACK_DEPTH_LIMIT`, `PACK_VALUE_LIMIT`,
`PACK_STRING_LIMIT`, `PACK_PARAMETER_LIMIT`, or `PACK_SCHEMA_LIMIT`. Workflow bounds
use `AUTOMATION_ACTION_LIMIT`, `AUTOMATION_TRIGGER_LIMIT`, `AUTOMATION_NESTING_LIMIT`,
`AUTOMATION_CONSTRUCT_LIMIT`, or `AUTOMATION_REDACTION_LIMIT`. Limit errors do not
include supplied payload values. These codes propagate through both store and
route wrappers, with [HTTP regression coverage](../../app/server/workspace-routes.test.ts).
Typed limit failures are not collapsed into `INVALID_PACK` or `INVALID_AUTOMATION`;
those generic content failures remain distinct. Limit handling does not change
authentication or the public/internal draft-only intake policy.

Canonical blueprint constraints are also enforced unchanged, including at most 512
nodes, 512 evidence sources, 2,048 edges and 100 assumptions per blueprint, exactly
one start, valid evidence references, reachable termination, labeled approval/decision
outcomes, and no action path bypassing approval. These graph safeguards apply to the
review blueprint, not as a proof of source workflow approval semantics.

## Validation and Remaining Criteria

Synthetic inline tests in [process-packs.test.ts](../../app/src/domain/process-packs.test.ts)
and [automation-import.test.ts](../../app/server/automation-import.test.ts) cover exact
encoding/hashes, standalone operation, replay collisions, original IDs, ownership,
rights/classification, outages, source changes, unknown versions, duplicate decoded keys,
malformed inputs, traversal, duplicate ZIP names, encryption, checksum/size lies, actual
bounded inflation, ZIP bombs, DOCTYPE/PI, secure parameters/runtime content, nested
secret-field export canaries, independent forged-pack rejection, legitimate token
metrics, JSON Pointer fragments, connector-heavy bounds, coded limit failures, injection,
failure/skipped/timeout dependencies, branches/loops/joins, templates, advisory diffs,
and isolated review plans. The Power Automate fixture uses the official solution JSON
shape with synthetic Dataverse/approval operations; the Azure-oriented fixture is raw
WDL. Neither fixture was exported from a live tenant or executed.

Related offline tests in [agent-inventory.test.ts](../../app/server/agent-inventory.test.ts)
verify that failed and denied retrievals hide existing-agent mappings consistently from
current, history, and reverse-impact views. Stored history remains intact for a later
authorized observation; independent non-agent proposals remain available. These are
isolated service checks, not a claim of authenticated production route availability.

The [catalog-release tests](../../app/server/catalog-release.test.ts) verify
strict append-only release storage, hierarchy/deprecations, source hashes and rights,
plus the complete standalone fixture through real local import, immutable revisions,
actual governance-service review, release acceptance and isolated author/link completion.
The independent reviewer is a trusted test principal, not a production identity or
actual human acceptance. Catalog-release API routes are not implemented. Public/internal
local intake remains unauthenticated, with caller-declared rights and null actor
attribution.

Remaining criteria outside these slices:

* Add production request-scoped identity, actor attribution, organizationally
  authenticated review, private-overlay storage, organizational ACLs and retention.
  Transactional draft import, immutable lineage and isolated review do not implement
  those production policies.
* Integrate catalog-release API/UI access only behind separately reviewed authority;
  service-level release validation does not expose a production release endpoint.
* Add authorized real-export fixtures and full connection/environment/child dependency
  contracts before claiming complete solution or connector compatibility.
* Add separate fixtures/adapters for non-solution Power Automate, ARM, Standard
  stateful/stateless projects and additional interchange formats.
* Implement target control-flow semantics or continue stopping at review-only artifacts.
  Native save/reopen fidelity, execution, evaluation, cutover, duplicate-trigger
  prevention, rollback and deployment/business approvals remain separate future gates.
* Implement policy-specific redaction and controlled original-source retention before
  handling customer data beyond owner-sanitized supplied snapshots.

## Official Format References

Consulted on 2026-09-11:

* [Power Automate solution export and Workflows JSON layout](https://learn.microsoft.com/power-automate/export-flow-solution)
* [Official clientdata envelope and connectionReferences example](https://learn.microsoft.com/power-automate/manage-flows-with-code)
* [WDL schema, parameters and expression representation](https://learn.microsoft.com/azure/logic-apps/workflow-definition-language-schema)
* [Trigger/action schemas, runAfter, branches, scopes and loops](https://learn.microsoft.com/azure/logic-apps/logic-apps-workflow-actions-triggers)

The archive reader adapts the existing private
[catalog archive validation](../../app/server/catalog.ts) pattern: JSZip metadata,
bounded `inflateRaw`, actual-size checks, CRC32 and saxes rejection of DTDs/entities.
It adds central/local-header and duplicate-name checks before JSZip can normalize or
overwrite entries. The private catalog helper and existing public APIs are unchanged.
