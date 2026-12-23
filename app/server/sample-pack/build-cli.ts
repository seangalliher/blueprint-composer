/**
 * Builds the sample process documents under samples/process-documents/ from the specifications in
 * app/server/sample-pack/specs/.
 *
 * Usage: npm run samples:build --prefix app -- [--check]
 *
 *   --check   Change nothing. Fail when a file on disk differs from what the specifications produce,
 *             is missing, or is not part of the pack.
 */
import { relative } from 'node:path'
import { REPO_ROOT } from '../paths.js'
import { buildSamplePack } from './pack.js'
import { comparePack, PACK_DIRECTORY, writePack } from './pack-files.js'

async function main(): Promise<number> {
  const pack = await buildSamplePack()
  if (process.argv.includes('--check')) {
    const { missing, changed, extra } = await comparePack(pack)
    if (missing.length + changed.length + extra.length === 0) {
      process.stdout.write('The sample process documents match their specifications.\n')
      return 0
    }
    for (const path of missing) process.stderr.write(`missing  ${path}\n`)
    for (const path of changed) process.stderr.write(`changed  ${path}\n`)
    for (const path of extra) process.stderr.write(`extra    ${path}\n`)
    process.stderr.write('Run "npm run samples:build --prefix app" and commit the result.\n')
    return 1
  }
  await writePack(pack)
  process.stdout.write(`Wrote ${pack.files.length} files for ${pack.documents.length} documents to ${relative(REPO_ROOT, PACK_DIRECTORY)}.\n`)
  return 0
}

main().then(code => process.exit(code), error => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
