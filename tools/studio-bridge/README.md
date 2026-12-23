---
title: Copilot Studio bridge install project
description: Pins the optional Microsoft Copilot Studio MCP bridge that the Composer's MCP transport launches.
---

This folder pins one package, `@microsoft/copilot-studio-mcp`, which is Microsoft's
local bridge to the
[Copilot Studio MCP server](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/copilot-studio-mcp).
It is a separate project from the Composer on purpose.

- Composer's Apache-2.0 license covers the install project. Microsoft publishes
  the separate connector. The [Microsoft repository](https://github.com/microsoft/copilot-studio-mcp/blob/5f9cecdceeda4047515ee3bb042eabbd92b862a2/README.md#license)
  lists MIT and links to the npm package. The 1.0.4 npm archive contains no
  standalone license file or package license field. We have no verified mapping
  from that archive to a specific source revision. Keep the connector separate
  under [AD-0014](../../docs/architecture/decisions/AD-0014-copilot-studio-mcp-transport.md).
  [Studio access](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/copilot-studio-mcp-configure)
  requires its own entitlements and environment permissions.
- Install it only if you want the `mcp` transport. Everything else in the Composer
  works without it.

From the repository root:

```powershell
npm run studio:install --prefix app
```

The command runs `npm ci` here, which verifies the downloaded package against the
integrity hash in `package-lock.json`, and runs no install scripts. Add `-- --check`
to see whether a usable bridge is installed without changing anything, or `-- --force`
to reinstall. Set `PBC_STUDIO_BRIDGE_DIR` to use a bridge installed somewhere else.

The Composer checks the installed version against the versions it has verified. Windows packaging
checks both application manifests, allows only the two npm manifests in the
connector folder and compares the version and SHA-512 digest with the reviewed
pin. When changing versions, inspect the npm archive and upstream terms, then
update `app/server/verify-connector-package.ts` and `SUPPORTED_BRIDGE_VERSIONS` in
`app/server/studio-mcp/bridge.ts` and run `npm run studio:probe --prefix app` so the
contract is re-checked first.
