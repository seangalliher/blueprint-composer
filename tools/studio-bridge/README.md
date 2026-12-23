---
title: Copilot Studio bridge install project
description: Pins the optional Microsoft Copilot Studio MCP bridge that the Composer's MCP transport launches.
---

This folder pins one package, `@microsoft/copilot-studio-mcp`, which is Microsoft's
local bridge to the
[Copilot Studio MCP server](https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/copilot-studio-mcp).
It is a separate project from the Composer on purpose.

- The bridge is not part of Process Blueprint Composer and is not covered by its
  Apache-2.0 license. The pinned version declares no license of its own, so use it
  under the terms that apply to Copilot Studio. This repository does not contain or
  redistribute its code, and the Composer's own dependency tree does not include it.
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

The Composer checks the installed version against the versions it has verified. After
changing the pinned version, update `SUPPORTED_BRIDGE_VERSIONS` in
`app/server/studio-mcp/bridge.ts` and run `npm run studio:probe --prefix app` so the
contract is re-checked first.
