# Discover what is already built

A process owner asks which parts of a supplier invoice exception are automated.
Start with a selected workflow. Let the owner inspect the configured path,
identify likely business records and fill in missing handoffs. The resulting
model should be useful even when there are no execution logs.

## Provider review

The [Microsoft directory](https://learn.microsoft.com/en-us/mcp-servers/reference/microsoft)
includes connectors whose operations differ from those on the product servers.
Treat each as a separate integration. Names below identify candidates for
contract review. None grant access.

| Source | First useful read | Evidence it can support | What stays outside the read |
| --- | --- | --- | --- |
| Copilot Studio | Composer already uses `manage_workflows` with `list` and a separately selected `get_definition` | A specific environment and workflow, trigger and configured relationships | Runtime coverage, user activity and downstream ERP effects |
| [Dataverse MCP](https://learn.microsoft.com/en-us/power-apps/maker/data-platform/data-platform-mcp-faq) | Verify current metadata `search` and `describe` schemas | Candidate table, app and schema references | `search_data`, queries and record contents |
| [Dataverse directory connector](https://learn.microsoft.com/en-us/mcp-servers/reference/m/commondataserviceforapps/) | No table inventory route assumed | None until a metadata contract is verified | Listing rows to infer a schema |
| [Dynamics 365 ERP MCP](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/copilot/copilot-mcp) | Resolve a candidate with `data_find_entity_type`, then inspect `data_get_entity_metadata` | Entity identity and schema | Form interactions, record reads, SQL and changes |
| [Fin & Ops Apps connector](https://learn.microsoft.com/en-us/mcp-servers/reference/f/dynamicsax/) | Inspect availability of the `GetTables` operation for the selected instance | Which entities are exposed | Row contents, legal entity configuration and business event subscriptions |
| Agent 365 | For now, permission-filtered synthetic inventory under AD-0010 | A possible second source for a registered agent | Automatic identity joins, execution authority and activity claims |

The Dataverse server changed the meaning of `search`. Test provider identity,
version, input and response schemas together. A tool name or read-only flag is
insufficient. Decline unknown versions, including older data-search signatures.
Do not fall back to a record query on a missing metadata tool. The existing
ERP legal entity check reads a specific record and is a separate operation.

## Acceptance walkthrough for new adapters

1. Start offline with a synthetic workflow. Choose one company's process
   and the step that handles receipt differences. Display the intended
   tenant, environment, provider, read scope and fields before the read.
2. Verify the approved contract and the current principal's permission for
   that scope. A connector can include write operations. Do not request a
   broader role or call those operations. A denied or missing tool means
   unavailable. Preserve earlier evidence separately with its timestamp.
3. Offer a candidate table and ERP entity with similar labels. Show the
   logical identifiers and source. Require the owner to confirm the
   relationship to the step. Do not infer a buyer approval, legal entity,
   successful posting or actual usage.
4. Change company, environment, user or process revision during the read.
   Discard the response. Test a repeated cursor, truncated list, oversized
   response, duplicate name, denied page and unexpected record payload.
   Never report a partial or failed read as complete or as zero results.
5. Reopen approved references offline. Keep source, scope, revision, time,
   completeness and owner decision, excluding connector settings and raw
   payloads. A removed permission must prevent new reads. Deleting a local
   association must leave the source unchanged.
6. Repeat with optional execution evidence disabled. The owner should still
   be able to identify what is configured and where a handoff is unknown.
   Only scoped, correlated case evidence can support an observed path.

## Work IQ · A question for the owner

[Microsoft's retrieve contract](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/work-iq/mcp/retrieve)
describes delegated `WorkIQAgent.Ask`, tenant policy, billing and discovery
through `tools/list`. The returned tool schema is authoritative. The narrower
candidate is `grounding` with one approved SharePoint location. Do not widen
the search to mail, people, Teams or connected sources when results are
missing. Access alone is insufficient justification for a query.

Run `npx vitest run src/domain/search-clues.test.ts` from `app`. The disconnected
fixture reads the `results` array under `structuredContent` for
`application/vnd.ms-workiq.retrieval`. It accepts only authored sample text
and one synthetic identity and scope. Two excerpts share a resource ID.
Only counts and an owner question reach the view. The fixture rejects legacy
responses, changed identities, unexpected sources, restricted content,
duplicate IDs and incomplete counts. Closing the case clears the exercise.
No search text, URL, author or retrieval result enters a process or export.

There is no live client or real consent mechanism here. Before any live pilot,
obtain organizational approval, define purpose, reviewer, source boundary,
data minimization, retention and credit limit, inspect the actual tool
schema, and verify effective user access before and after retrieval. Stop on
permission changes or missing protection evidence. Treat results as search
leads only. No employee scoring, inference of frequency, or cross-user reuse.

## Offline contract checks

Run `npx vitest run server/metadata-review.test.ts` in `app`. The server
module is a disconnected test boundary with no approved contracts. A future
adapter would supply a separately reviewed endpoint, provider, version,
tool and input and output schema pins alongside its effective access. These
synthetic shapes are internal and cannot be sent to an MCP server.

The tests switch the principal, target and design between pages, revoke
access, simulate legacy and unexpected data responses, and repeat a cursor.
The projection discards all staged names on failure. It preserves same-name
objects with distinct identities and flags incomplete searches even with
zero candidates. A selected object has to match its type and logical ID.
Pages are limited to 100 entries and ten pages. The adapter must also limit
wire bytes before parsing. This check covers normalized input only.

The Studio projection and the Northwind reconciliation example are implemented
separately. The Dataverse and ERP discovery walkthrough above is a test plan,
not a completed tenant validation.
