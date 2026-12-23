import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import dotenv from 'dotenv'
import { DEFAULT_ENVIRONMENT_TYPES, parseEnvironmentTypes, resolveConfiguredDataDirectory } from '../config.js'
import { DetailedApiError } from '../errors.js'
import { DEFAULT_ENV_PATH } from '../paths.js'
import { BRIDGE_SERVER_NAME, bridgeProblem, bridgeSetupHelp, bridgeStatus, createBridgeTransport, SUPPORTED_BRIDGE_VERSIONS } from './bridge.js'
import { StudioConnection } from './connection.js'
import { probeGrants } from './policy.js'
import { runProbe, type ProbeResult } from './probe.js'
import { StudioMcpSession } from './session.js'

const usage = `Read-only Copilot Studio contract probe.

Usage: npm run studio:probe -- [--sign-in] [--environment <id-or-name>] [--types sandbox,developer]

  --sign-in        Open the Microsoft sign-in prompt when not signed in. Complete it in your browser.
  --environment    Select this environment (exact id or unique name). Without it the probe lists
                   environments; in a terminal it then asks you to choose one.
  --types          Environment types where the probe may run. Default: ${DEFAULT_ENVIRONMENT_TYPES.join(',')}.

The probe reads tool lists, skills (static files are digest-verified) and a short, named list of
documented read operations. Any other service tool is listed in the snapshot but never called.
It never creates, changes, publishes or runs anything. Snapshots go to local-data/studio-contract/.`

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

async function chooseEnvironment(result: Extract<ProbeResult, { stage: 'needs-environment' }>): Promise<string | undefined> {
  const rows = result.environments
  if (!rows.length) {
    process.stdout.write('No environments were returned for this account.\n')
    return undefined
  }
  rows.forEach((environment, index) => process.stdout.write(`  ${index + 1}. ${environment.name} | ${environment.type ?? 'type unknown'} | ${environment.location ?? 'location unknown'} | ${environment.id}\n`))
  if (!process.stdin.isTTY) {
    process.stdout.write('Run again with --environment <id-or-name> to choose one. Only sandbox and developer types are allowed by default.\n')
    return undefined
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = (await prompt.question('Choose an environment number (Enter to stop): ')).trim()
    const chosen = rows[Number(answer) - 1]
    return chosen?.id
  } finally {
    prompt.close()
  }
}

async function main(): Promise<number> {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(`${usage}\n`)
    return 0
  }
  const status = bridgeStatus()
  if (status.state !== 'ready') {
    process.stderr.write(`${bridgeProblem(status)}\n`)
    for (const line of bridgeSetupHelp()) process.stderr.write(`${line}\n`)
    return 1
  }
  dotenv.config({ path: DEFAULT_ENV_PATH, quiet: true })
  const types = parseEnvironmentTypes(option(args, '--types') ?? process.env.COPILOT_STUDIO_ENVIRONMENT_TYPES)
  const connection = new StudioConnection({
    allowedEnvironmentTypes: types,
    openSession: () => StudioMcpSession.open({
      transport: createBridgeTransport(),
      grants: probeGrants,
      expectServer: { name: BRIDGE_SERVER_NAME, versions: SUPPORTED_BRIDGE_VERSIONS },
    }),
  })
  const directory = join(resolveConfiguredDataDirectory(process.env.PBC_DATA_DIR), 'studio-contract')
  const log = (line: string) => process.stdout.write(`${line}\n`)
  try {
    let result = await runProbe({ connection, directory, signIn: args.includes('--sign-in'), environment: option(args, '--environment'), log })
    if (result.stage === 'needs-environment') {
      const chosen = await chooseEnvironment(result)
      if (chosen) result = await runProbe({ connection, directory, environment: chosen, log })
    }
    if (result.stage === 'needs-sign-in') {
      log('Not signed in. Run again with --sign-in; a browser window will open for your Microsoft work account.')
      return 0
    }
    if (result.stage === 'needs-environment') return 0
    const { snapshot } = result
    log(`Bridge ${snapshot.bridge.version}, protocol ${snapshot.bridge.protocol ?? 'unknown'}, ring ${snapshot.ring}, environment type ${snapshot.environment?.type ?? 'unknown'}.`)
    log(`Local tools: ${snapshot.localTools.length}. Online tools: ${snapshot.onlineTools.length} (${snapshot.onlineTools.map(tool => tool.name).join(', ')}).`)
    for (const call of snapshot.calls) log(`  ${call.outcome.padEnd(10)} ${call.tool} ${JSON.stringify(call.arguments)}${call.reason ? ` (${call.reason})` : ''}`)
    if (snapshot.skills?.supported) {
      const files = snapshot.skills.skills.flatMap(skill => skill.files)
      log(`Skills: ${snapshot.skills.skills.length} (${snapshot.skills.skills.map(skill => skill.name).join(', ')}). Files read and verified: ${files.filter(file => file.outcome === 'read' && file.verified).length} of ${files.length}${snapshot.skills.incomplete ? '; the capture is incomplete' : ''}.`)
      for (const file of files.filter(entry => entry.outcome !== 'read')) log(`  ${file.outcome.padEnd(10)} ${file.uri} (${file.reason ?? 'no reason recorded'})`)
    }
    if (snapshot.skillsError) log(`Skills could not be read: ${snapshot.skillsError}.`)
    log(`Snapshot saved to ${result.path}`)
    log('The snapshot is local and git-ignored. Review it before sharing; it holds service tool descriptions and limited result text.')
    return 0
  } catch (error) {
    const detail = error instanceof DetailedApiError ? `${error.code}: ${error.detail}` : error instanceof Error ? error.name : 'unknown error'
    process.stderr.write(`Probe failed. ${detail}\n`)
    process.stderr.write('Nothing was created, changed, published or run. Share the line above, which holds no environment or account names, if you want help.\n')
    return 1
  } finally {
    await connection.close()
  }
}

process.exitCode = await main()
