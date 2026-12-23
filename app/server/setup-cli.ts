import { constants, copyFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { formatSetupCheckReport, runSetupCheck, type SetupCheckOptions, type SetupCheckReport } from './setup-check.js'
import { BRIDGE_INSTALL_COMMAND } from './studio-mcp/bridge.js'

export interface EnvBootstrapResult {
  action: 'created' | 'preserved' | 'missing-example'
  envPath: string
}

/**
 * Atomically copies `.env.example` to `.env` ONLY when `.env` does not already exist.
 * Uses `COPYFILE_EXCL` so an existing `.env` is never overwritten, even under concurrent runs.
 */
export function ensureEnvFile(rootDir: string): EnvBootstrapResult {
  const examplePath = join(rootDir, '.env.example')
  const envPath = join(rootDir, '.env')
  if (!existsSync(examplePath)) {
    return { action: 'missing-example', envPath }
  }
  try {
    copyFileSync(examplePath, envPath, constants.COPYFILE_EXCL)
    return { action: 'created', envPath }
  } catch (error) {
    if ((error as { code?: string })?.code === 'EEXIST') {
      return { action: 'preserved', envPath }
    }
    throw error
  }
}

export interface SetupBootstrapResult {
  env: EnvBootstrapResult
  report: SetupCheckReport
  nextSteps: string[]
}

export async function runSetupBootstrap(
  rootDir: string,
  checkOptions: Omit<SetupCheckOptions, 'mode' | 'envFilePath'> = {},
): Promise<SetupBootstrapResult> {
  const env = ensureEnvFile(rootDir)
  const report = await runSetupCheck({
    ...checkOptions,
    mode: 'cli',
    envFilePath: env.envPath,
  })
  const nextSteps: string[] = []
  const bridgeCheck = report.checks.find(item => item.id === 'studio-bridge')
  if (bridgeCheck && bridgeCheck.status !== 'ok') {
    nextSteps.push(`Optional (for Copilot Studio MCP deployment & observation): ${BRIDGE_INSTALL_COMMAND}`)
  }
  if (report.ok) {
    nextSteps.push('Start the local workbench: npm run dev --prefix app')
  } else {
    nextSteps.push('Resolve the failed check(s) above, then re-run: npm run setup:check --prefix app')
  }
  return { env, report, nextSteps }
}

const isEntryPoint = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isEntryPoint) {
  const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
  runSetupBootstrap(repoRoot).then(({ env, report, nextSteps }) => {
    if (env.action === 'created') {
      process.stdout.write('Created root .env from .env.example (default transport: Copilot Studio MCP).\n\n')
    } else if (env.action === 'preserved') {
      process.stdout.write('Kept existing root .env unchanged.\n\n')
    } else {
      process.stdout.write('No .env.example found; continuing with built-in defaults.\n\n')
    }
    process.stdout.write(`${formatSetupCheckReport(report)}\n\nNext steps:\n`)
    for (const step of nextSteps) process.stdout.write(`  - ${step}\n`)
    process.exitCode = report.ok ? 0 : 1
  }).catch((error: unknown) => {
    process.stderr.write(`Setup failed: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
