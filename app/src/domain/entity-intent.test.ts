import { it, expect } from 'vitest'
import { type Design, packs } from './company-design'
import { coreFoundation, emptyFoundation } from './core-foundation'
import { financeValues } from './finance-template'
import { discoveryFile, emptyProfile, identityGaps, entityProfile } from './entity-intent'

const profile = entityProfile.parse(Object.fromEntries(Object.keys(emptyProfile()).map(key => [key,'private-'+key])))
const core = {...emptyFoundation('NW02'),environmentId:crypto.randomUUID(),profile}
const draft: Design = {
  ...packs.Acquisition, pack:'Acquisition', environment:'Dynamics 365', core,
  owner:'Private controller', country:'US', currency:'USD', calendar:'Annual', ledger:'Standard',
}
it('permits incomplete drafts but only exports complete new-company proposals', () => {
  const partial = {...core,profile:emptyProfile()}
  expect(coreFoundation.safeParse(partial).success).toBe(true)
  expect(identityGaps('NW02',partial.profile).join()).toContain('Street address')
  expect(discoveryFile({...draft,core:partial},'NW02',1)).toBeUndefined()
  for (const patch of [{environmentId:''},{mode:'Existing company'},{profile:{...profile,bank:'secret'}},
    {profile:{...profile,street:'bad\nvalue'}}]) {
    expect(coreFoundation.safeParse({...core,...patch}).success).toBe(false)
  }
})
it('blocks wrong targets and incomplete references', () => {
  expect(discoveryFile(draft,'NW01',1)).toBeUndefined()
  expect(discoveryFile(draft,'NW02',0)).toBeUndefined()
  expect(discoveryFile({...draft,environment:'Independent'},'NW02',1)).toBeUndefined()
  expect(discoveryFile({...draft,ledger:''},'NW02',1)).toBeUndefined()
  expect(identityGaps('12345',profile)).toHaveLength(1)
})
it('separates discovery evidence from reusable templates and excludes unrelated information', () => {
  expect(discoveryFile(draft,'NW02',2)).toEqual({
    schema:'composer.finance.discovery.v1',intent:'read-only',revision:2,environmentId:core.environmentId,
    proposed:{entity:'NW02',country:'US',...profile},
    ledgerReferences:{currency:'USD',calendar:'Annual',chart:'Standard',structures:'',dimensions:''},
  })
  expect(financeValues(draft)).toEqual({calendar:'Annual',ledger:'Standard',structures:'',dimensions:''})
})
