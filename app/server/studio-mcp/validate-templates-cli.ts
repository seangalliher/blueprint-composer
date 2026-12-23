/**
 * Opt-in CLI to validate all 16 October 2026 BPC launch templates against a live Copilot Studio
 * Sandbox/Developer environment via the Copilot Studio MCP server (`manage_workflows` `validate`).
 * Templates are compiled the way the app validates and creates drafts: binary decisions included and the
 * environment's own model list when it can be read.
 *
 * Usage: npm run studio:validate-templates --prefix app -- [--sign-in] [--environment <id-or-name>] [--types sandbox,developer]
 * Never prints tenant identifiers or secret tokens.
 */
import { createInterface } from 'node:readline/promises'
import { join } from 'node:path'
import dotenv from 'dotenv'
import { createConfiguration, DEFAULT_ENVIRONMENT_TYPES, parseEnvironmentTypes } from '../config.js'
import { DetailedApiError } from '../errors.js'
import { DEFAULT_ENV_PATH } from '../paths.js'
import { getSeedBlueprints } from '../../src/domain/seeds.js'
import { buildStudioDraftPlan } from '../../src/domain/studio-draft.js'
import type { ManagedProcess } from '../../src/domain/process-catalog.js'
import { StudioMcpWorkflowAuthor } from './author.js'
import { BRIDGE_SERVER_NAME, bridgeProblem, bridgeSetupHelp, bridgeStatus, createBridgeTransport, SUPPORTED_BRIDGE_VERSIONS } from './bridge.js'
import { StudioConnection } from './connection.js'
import { loadLatestSnapshot } from './contract.js'
import { StudioMcpObserver } from './observe.js'
import { authoringGrants } from './policy.js'
import { StudioMcpSession } from './session.js'

const usage = `Validate all 16 October 2026 BPC launch templates against Copilot Studio MCP.

Usage: npm run studio:validate-templates --prefix app -- [--sign-in] [--environment <id-or-name>] [--types sandbox,developer]

  --sign-in        Open the Microsoft sign-in prompt when not signed in. Complete it in your browser.
  --environment    Select this environment (exact id or unique name). Without it, lists environments
                   and prompts when running in an interactive terminal.
  --types          Allowed environment types. Default: ${DEFAULT_ENVIRONMENT_TYPES.join(',')}.

Requires an approved contract snapshot (run "npm run studio:probe --prefix app -- --sign-in --environment <env>" first).
Validates compiled definitions via manage_workflows (validate) only — never creates, modifies, or publishes workflows.
Each template is compiled like the app does (binary decisions included, the environment's live model list when readable).`

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

async function main(): Promise<number> {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(`${usage}\n`)
    return 0
  }

  const bridge = bridgeStatus()
  if (bridge.state !== 'ready') {
    process.stderr.write(`${bridgeProblem(bridge)}\n`)
    for (const line of bridgeSetupHelp()) process.stderr.write(`${line}\n`)
    return 1
  }

  dotenv.config({ path: DEFAULT_ENV_PATH, quiet: true })
  const configuration = createConfiguration(process.env)
  const types = parseEnvironmentTypes(option(args, '--types') ?? process.env.COPILOT_STUDIO_ENVIRONMENT_TYPES)
  const baseline = await loadLatestSnapshot(join(configuration.dataDirectory, 'studio-contract'))
  if (!baseline) {
    process.stderr.write('No approved Copilot Studio contract snapshot found. Run "npm run studio:probe --prefix app -- --sign-in --environment <env>" first.\n')
    return 1
  }

  const connection = new StudioConnection({
    allowedEnvironmentTypes: types,
    openSession: () => StudioMcpSession.open({
      transport: createBridgeTransport(),
      grants: authoringGrants,
      expectServer: { name: BRIDGE_SERVER_NAME, versions: SUPPORTED_BRIDGE_VERSIONS },
    }),
  })

  try {
    let status = await connection.status()
    if (!status.signedIn) {
      if (!args.includes('--sign-in')) {
        process.stderr.write('Not signed in to Copilot Studio. Re-run with --sign-in (or set COPILOT_STUDIO_TRANSPORT=mcp in the app) to sign in via your browser.\n')
        return 1
      }
      status = await connection.connect()
    }
    if (!status.signedIn) {
      process.stderr.write('Copilot Studio sign-in did not complete.\n')
      return 1
    }

    let requestedEnv = option(args, '--environment')
    if (!requestedEnv && !status.environment) {
      const rows = await connection.listEnvironments()
      if (!rows.length) {
        process.stderr.write('No environments were returned for this account.\n')
        return 1
      }
      rows.forEach((env, index) => {
        process.stdout.write(`  ${index + 1}. ${env.name} | ${env.type ?? 'type unknown'} | ${env.location ?? 'location unknown'}\n`)
      })
      if (!process.stdin.isTTY) {
        process.stderr.write('Run again with --environment <id-or-name> to select a Sandbox or Developer environment.\n')
        return 1
      }
      const prompt = createInterface({ input: process.stdin, output: process.stdout })
      try {
        const answer = (await prompt.question('Choose an environment number (Enter to stop): ')).trim()
        requestedEnv = rows[Number(answer) - 1]?.id
      } finally {
        prompt.close()
      }
      if (!requestedEnv) return 1
    }

    if (requestedEnv) {
      status = await connection.selectEnvironment(requestedEnv)
    }
    if (!status.environment) {
      process.stderr.write('No Copilot Studio environment selected.\n')
      return 1
    }

    const author = new StudioMcpWorkflowAuthor(connection, async () => baseline)
    const observer = new StudioMcpObserver(connection, async () => baseline)
    const modelsResult = baseline.onlineTools.some(tool => tool.name === 'get_copilot_studio_skills')
      ? await observer.readEnvironmentModels()
      : undefined
    const environmentModels = modelsResult?.status === 'live' ? modelsResult.list : undefined
    const blueprints = getSeedBlueprints()
    const results: { id: string; bpcArea: string; ok: boolean; agents?: number; decisions?: number; error?: string }[] = []

    for (const blueprint of blueprints) {
      const processRecord: ManagedProcess = {
        id: `process-${blueprint.id}`,
        version: 1,
        name: blueprint.name,
        businessArea: blueprint.bpc?.bpcAreaTitle ?? blueprint.domain,
        ownerRole: 'Process owner',
        blueprintId: blueprint.id,
        outcome: {
          description: `Validate ${blueprint.name}`,
          metric: 'Template validation readiness',
          direction: 'maintain',
        },
        ...(blueprint.bpc ? { bpc: blueprint.bpc } : {}),
        workflows: [],
      }
      try {
        const plan = buildStudioDraftPlan(processRecord, blueprint, { includeDecisions: true, environmentModels })
        const check = await author.validateDraft(plan)
        results.push({
          id: blueprint.id,
          bpcArea: blueprint.bpc?.bpcAreaTitle ?? blueprint.domain,
          ok: check.valid,
          agents: plan.agents.length,
          decisions: plan.decisions?.length ?? 0,
          ...(check.valid ? {} : { error: check.findings.map(finding => finding.message).join('; ') }),
        })
      } catch (error) {
        results.push({
          id: blueprint.id,
          bpcArea: blueprint.bpc?.bpcAreaTitle ?? blueprint.domain,
          ok: false,
          error: error instanceof Error ? error.message : 'Validation failed',
        })
      }
    }

    const passed = results.filter(r => r.ok).length
    process.stdout.write(`${JSON.stringify({
      environmentType: status.environment.type ?? 'unknown',
      modelSource: environmentModels ? 'environment' : 'catalog',
      total: results.length,
      passed,
      failed: results.length - passed,
      results,
    }, null, 2)}\n`)
    return passed === results.length ? 0 : 1
  } catch (error) {
    process.stderr.write(`${error instanceof DetailedApiError ? error.detail : error instanceof Error ? error.message : 'Validation failed'}\n`)
    return 1
  } finally {
    await connection.close()
  }
}

main().then(code => { process.exitCode = code })
