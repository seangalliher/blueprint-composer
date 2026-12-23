import { formatSetupCheckReport, runSetupCheck } from './setup-check.js'

const json = process.argv.includes('--json')

const report = await runSetupCheck({ mode: 'cli' })
const output = json ? JSON.stringify(report, null, 2) : formatSetupCheckReport(report)
process.stdout.write(`${output}\n`, () => {
  // A host that never finishes closing its WebSocket would keep this process alive after the report is written, so leave explicitly.
  process.exit(report.ok ? 0 : 1)
})
