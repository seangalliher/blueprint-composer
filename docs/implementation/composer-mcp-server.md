# Composer Propose-Only MCP Server Contract (#50)

Process Blueprint Composer exposes a strictly bounded, propose-only Model Context Protocol (MCP) JSON-RPC 2.0 server for external agents (such as GitHub Copilot CLI or VS Code).

## Transports

1. **Loopback HTTP JSON-RPC**: `POST http://127.0.0.1:4174/api/mcp` — inherits all `localBoundary` loopback, `Host`, `Origin`, `Content-Type`, and body-size checks.
2. **Stdio CLI**: `npm run mcp:serve --prefix app` (`app/server/composer-mcp/stdio-cli.ts`), which loads `.env` and forwards bounded JSON-RPC requests over loopback HTTP to the owning Composer API so it runs cleanly alongside the live Composer UI without SQLite lock contention.

## Strict Tool Allowlist

No generic SQL, no arbitrary URL fetch, and no direct blueprint/process/catalog mutation exists on this server:

| Tool | Class | Purpose |
| --- | --- | --- |
| `list_blueprints` | Read-only | List saved blueprint IDs, names, domains, versions, and review status. |
| `get_blueprint` | Read-only | Read one blueprint (or exact historical revision) with steps, edges, and sources. |
| `list_processes` | Read-only | List managed processes in the catalog. |
| `propose_blueprint_edit` | Propose-only | Stage a validated step edit (`label`, `lane`, `description`, `instructions`) in SQLite `mcp_proposals` for a person to review. Never mutates `blueprints`. |

## Human Review Queue

All agent-originated edit proposals wait in `mcp_proposals` (`status: 'pending'`, recording `toolName: 'propose_blueprint_edit'`) until a person inspects and decides via:

- `GET /api/mcp/proposals` (optional `?status=pending|applied|rejected`)
- `POST /api/mcp/proposals/:id/decide` with `{ "decision": "apply" | "reject", "note"?: "..." }`

Applying a proposal enforces optimistic concurrency (`expectedVersion === current.version`), validates structure and `hasUnsafeNarrative`, saves a new `draft` blueprint revision (invalidating any prior review), and records the proposal ID and originating tool in revision history.
