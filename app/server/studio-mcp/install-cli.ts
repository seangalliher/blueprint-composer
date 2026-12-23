import { BRIDGE_DIRECTORY_VARIABLE, BRIDGE_PACKAGE, bridgeProblem, bridgeSetupHelp, bridgeStatus } from './bridge.js'
import { BridgeInstallError, installBridge } from './install.js'

const usage = `Install the Copilot Studio MCP bridge.

Usage: npm run studio:install --prefix app [-- --check] [-- --force]

The bridge, ${BRIDGE_PACKAGE}, is a separate Microsoft package that this project does not bundle, because
the version pinned here declares no license. This command installs that pinned version into tools/studio-bridge
with its integrity verified and no install scripts run. It does not change the Composer's own dependencies.

  --check   Say whether a usable bridge is installed and change nothing. Exit code 0 if it is, 1 if not.
  --force   Reinstall even when a usable bridge is already there.`

async function main(): Promise<number> {
  const args = process.argv.slice(2)
  const out = (line: string) => process.stdout.write(`${line}\n`)
  if (args.includes('--help') || args.includes('-h')) {
    out(usage)
    return 0
  }
  const unknown = args.find(argument => argument !== '--check' && argument !== '--force')
  if (unknown !== undefined) {
    process.stderr.write(`Unknown option ${JSON.stringify(unknown.slice(0, 40))}. Use --help to see the options.\n`)
    return 1
  }
  if (args.includes('--check')) {
    const status = bridgeStatus()
    if (status.state === 'ready') {
      out(`The Copilot Studio bridge ${status.version} is installed: ${status.entry}`)
      return 0
    }
    out(bridgeProblem(status))
    for (const line of bridgeSetupHelp()) out(line)
    return 1
  }
  try {
    const named = process.env[BRIDGE_DIRECTORY_VARIABLE]?.trim()
    if (named) out(`Note: ${BRIDGE_DIRECTORY_VARIABLE} is set, so the Composer uses the bridge in that folder and ignores the one installed here. Unset it to use this install.`)
    const result = await installBridge({ force: args.includes('--force'), log: out })
    out('To use it, set COPILOT_STUDIO_TRANSPORT=mcp in .env and restart the API. To read what the service offers, with nothing created or changed:')
    out(`  npm run studio:probe --prefix app -- --sign-in   (bridge ${result.version})`)
    return 0
  } catch (error) {
    process.stderr.write(`${error instanceof BridgeInstallError ? error.message : 'The bridge could not be installed.'}\n`)
    return 1
  }
}

process.exitCode = await main()
