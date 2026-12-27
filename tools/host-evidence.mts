// Run from app with node --import tsx. Only fixed verdicts and version numbers leave this tool.
import { classifyHosts, readRegistry } from '../app/server/agent-host/registry.js'
import { runHostProbe } from '../app/server/agent-host/probe.js'

export async function evidence(args: string[], discover = readRegistry, probe = runHostProbe) {
  const pid = Number(args[0])
  if (args.length !== 1 || !/^[1-9]\d{0,9}$/.test(args[0]) || pid > 2147483647)
    return { status: 'expected-one-process-id', exit: 64 }
  try {
    const { entries } = await discover()
    const matches = classifyHosts(entries).filter(host => host.entry.pid === pid)
    if (!matches.length) return { status: 'no-matching-local-entry', exit: 2 }
    if (matches.length !== 1) return { status: 'ambiguous-local-entry', exit: 2 }
    const [match] = matches
    if (!match.usable) return { status: 'unsupported-local-entry', exit: 2 }
    // Pass the same classified entry to the probe. Never fall back to a different running host.
    const report = await probe({ target: match.entry, connection: { timeoutMs: 90000 } })
    const version = report.connection?.protocolVersion
    if (report.status === 'connected' && !report.credential && typeof version === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version))
      return { status: 'local-handshake', protocol: version, exit: 0 }
    return { status: 'handshake-unconfirmed', exit: 1 }
  } catch {
    return { status: 'probe-failed', exit: 1 }
  }
}

if (import.meta.main) {
  const timer = setTimeout(() => process.exit(1), 105000)
  const result = await evidence(process.argv.slice(2))
  const line = JSON.stringify({ os: process.platform, arch: process.arch, node: process.versions.node, ...result })
  process.stdout.write(line + '\n', () => {
    clearTimeout(timer)
    process.exit(result.exit)
  })
}
