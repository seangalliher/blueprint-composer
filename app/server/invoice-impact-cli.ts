import { readFileSync } from 'node:fs'
import { invoiceImpact } from '../src/domain/invoice-impact.js'

try {
  if (process.argv.length !== 3) throw Error()
  const report = invoiceImpact(JSON.parse(readFileSync(process.argv[2], 'utf8')))
  console.log(JSON.stringify(report, null, 2))
  if ([report,...report.followUps].some(r=>!r.pooled || r.reference?.gaps.length)) process.exitCode = 2
} catch {
  console.error('Supply one readable invoice impact JSON file following samples/invoice-impact.json.')
  process.exitCode = 1
}
