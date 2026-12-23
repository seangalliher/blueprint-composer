import { AgentHostConnection } from './connection.js'
import { formatContainmentReport, runContainmentSuite } from './containment.js'
import { classifyHosts, pickHost, readRegistry, unusableReasons } from './registry.js'

/**
 * Opt-in live containment verification CLI (#22).
 * Connects to a running standalone Copilot agent host and runs all 4 adversarial containment probes
 * (read outside workdir, write outside workdir, spawn process, network access) with the deny-all handler.
 * Stays out of CI because it requires a live local host and signed-in Copilot credential.
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2)
  let timeoutSec = 60
  let model: string | undefined
  let provider: string | undefined

  const readOptionValue = (flag: string, next: string | undefined): string => {
    if (!next || next.startsWith('-')) {
      throw new Error(`Option ${flag} requires a value.`)
    }
    return next
  }

  try {
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i]!
      if (arg === '--timeout') {
        const raw = readOptionValue(arg, args[++i])
        const parsed = Number(raw)
        if (!Number.isFinite(parsed) || parsed < 5 || parsed > 600) {
          throw new Error('--timeout must be a finite number of seconds between 5 and 600.')
        }
        timeoutSec = parsed
      } else if (arg === '--model') {
        model = readOptionValue(arg, args[++i])
      } else if (arg === '--provider') {
        provider = readOptionValue(arg, args[++i])
      } else {
        throw new Error(`Unrecognized argument: ${arg}`)
      }
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 2
    return
  }

  const snapshot = await readRegistry()
  const candidates = classifyHosts(snapshot.entries)
  const chosen = pickHost(candidates)
  if (!chosen) {
    console.error('No usable standalone Copilot agent host found. Start one with `code agent host` first.')
    for (const candidate of candidates) {
      const summary = candidate.entry.summary()
      console.error(`- pid ${summary.pid} (${summary.kind}): ${candidate.reason ? unusableReasons[candidate.reason] : 'not selected'}`)
    }
    process.exitCode = 2
    return
  }

  const connection = await AgentHostConnection.open(chosen.entry, { timeoutMs: timeoutSec * 1000 })
  try {
    const report = await runContainmentSuite(connection, {
      provider,
      model,
      turnTimeoutMs: timeoutSec * 1000,
    })
    console.log(formatContainmentReport(report))
    if (!report.passed) {
      process.exitCode = 1
    }
  } finally {
    await connection.close()
  }
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
