import { matchesRequirements, requirementFile } from './requirement-template.js'
import { financeTemplate } from './core-foundation.js'
import { z } from 'zod'
import { assertPortableContent, parseBoundedJson, validateProcessPack, PACK_LIMITS } from './process-packs'
import { templateLayers } from './template-layers'
import { collectionKey } from './collections'
import { originFor } from './lineage'

const title = z.string().trim().min(1).max(160)
export const companyFormat = 'composer.company-template/v1'
export const companyImport = z.strictObject({
  name:title, content:z.string().min(1).max(PACK_LIMITS.bytes), reviewed:z.literal(true),
  owners:z.array(title).min(1).max(50),
})

export function readCompanyFile(text: string) {
  const file = z.strictObject({
    format:z.literal(companyFormat), name:title, finance:financeTemplate.optional(),
    designs:z.array(z.strictObject({ required:z.boolean(), requirements:requirementFile.optional(), pack:z.unknown() })).min(1).max(50),
  }).parse(parseBoundedJson(text))
  assertPortableContent(file)
  const seen = new Set<string>()
  const designs = file.designs.map(({required,requirements,pack:raw})=>{
    const pack = validateProcessPack(raw)
    const key = pack.processes[0].process.name.trim().toLowerCase()
    if (seen.has(key) || pack.processes.length !== 1 || pack.mode !== 'standalone' ||
        pack.parameters.length || originFor(pack).restricted ||
        pack.sources.some(s=>!s.rights.read || !s.rights.reuse || !s.rights.redistribute))
      throw Error('Expected distinct, reusable public designs')
    if (requirements && !matchesRequirements(pack.blueprints[0].nodes,requirements))
      throw Error('Unresolved setup requirement')
    seen.add(key)
    return { required, pack, ...(requirements ? {requirements} : {}) }
  })
  const required = templateLayers(designs.filter(d=>d.required).map(({pack})=>({
    name:pack.processes[0].process.name, blueprint:pack.blueprints[0], collection:pack.extensions[collectionKey],
  })))
  if (required.problems.length) throw Error('Incompatible required collections')
  return { ...file, designs }
}
