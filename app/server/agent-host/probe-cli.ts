import { runProbeCli } from './probe-main.js'

const code = await runProbeCli(process.argv.slice(2), {
  env: process.env,
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  interactive: Boolean(process.stdin.isTTY && process.stderr.isTTY),
  signals: process,
  hardExit: exit => process.exit(exit),
})
// A host that never finishes a close would keep this process alive after the report is written, so leave explicitly.
process.exit(code)
