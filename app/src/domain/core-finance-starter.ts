import { z } from 'zod'
import { design, financePaths, packs } from './company-design.js'
import { emptyFoundation } from './core-foundation.js'

export const financeOrigin = { id:'core-finance', version:1 } as const
const name=z.string().trim().min(1).max(160)
export const financeRequest=z.strictObject({
  id:z.literal(financeOrigin.id), version:z.literal(financeOrigin.version),
  name, entity:z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,4}$/),
  owner:name, country:z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
  currency:z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  calendar:name, ledger:name,
  paths:z.array(z.enum(financePaths)).min(1).max(financePaths.length).refine(a=>new Set(a).size===a.length),
})
export function financeStarter(input: z.infer<typeof financeRequest>,environmentId='') {
  const {policy,foundation,application,technology}=packs['Core Finance']
  const {owner,country,currency,calendar,ledger}=input
  return design.parse({
    pack:'Core Finance', environment:'Dynamics 365', policy,foundation,application,technology,
    owner,country,currency,calendar,ledger,financeAreas:financePaths.filter(path=>input.paths.includes(path)),
    core:{...emptyFoundation(input.entity),environmentId},
  })
}
