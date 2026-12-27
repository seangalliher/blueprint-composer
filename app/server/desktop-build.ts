import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { REPO_ROOT } from './paths.js'

const version = z.string().max(48).regex(/^\d+\.\d+\.\d+-alpha\.\d+$/)
const counter = z.string().regex(/^[1-9]\d{0,18}$/)
const metadata = z.discriminatedUnion('source',[
  z.strictObject({source:z.literal('local'),version,unsigned:z.literal(true)}),
  z.strictObject({
    source:z.literal('actions'), version, unsigned:z.literal(true),
    repository:z.literal('seangalliher/blueprint-composer'),
    commit:z.string().regex(/^[0-9a-f]{40}$/), runId:counter, attempt:counter,
    tag:z.string().max(90).optional(),
  }),
])

// A support reference, never an assertion of authenticity or an update source.
export function buildReference(root=REPO_ROOT) {
  try {
    const file = readFileSync(join(root,'composer.build.json'),'utf8')
    if (file.length>2048) return
    const record = metadata.parse(JSON.parse(file))
    if (record.version!==readFileSync(join(root,'composer.install'),'utf8')) return
    const label = 'Blueprint Composer '+record.version+' · Windows x64 · Unsigned'
    if (record.source==='local') return {version:record.version, label:label+' · Local build'}
    if (record.tag!==undefined) {
      const start = 'checks/windows/'+record.version+'/'
      if (!record.tag.startsWith(start) || !counter.safeParse(record.tag.slice(start.length)).success) return
    }
    return {version:record.version, commit:record.commit, label:label+' · '+(record.tag ? 'Verification build · ' : '')+
      'GitHub run '+record.runId+' · Attempt '+record.attempt+' · Commit '+record.commit}
  } catch { return }
}

export function desktopBuild(root=REPO_ROOT) {
  return buildReference(root)?.label
}

export const connectorSetup = 'Save your work, close Composer and rerun the same Windows Setup with “Include Copilot Studio for sandbox testing” selected. Internet access is required.'
