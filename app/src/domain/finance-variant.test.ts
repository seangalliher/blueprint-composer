import { issues, updateDesign, variantSource, packs, type Design } from './company-design'
import { contractFor, missingSetup, matchesTarget, targetCheck } from './finance-contract'
import { expect, it } from 'vitest'
import { reviewUpdate, sourceNote, branchFromNote, forkVariant, readVariant, variantPatch, initialRules, type Rules } from './finance-variant'
it('tracks a local file reference through edits and drops it when switching systems', () => {
  const note = variantSource.parse({ kind:'Portable rules', token:'a'.repeat(24), generation:2,
    fields:['calendar','currency'], edited:[] })
  const draft:Design={...packs.Acquisition,pack:'Acquisition',environment:'Dynamics 365',owner:'AP',
    currency:'USD',country:'US',calendar:'Fiscal',ledger:'Group',variantSource:note}
  const touched = updateDesign(draft,{calendar:'New',ledger:'Other'})
  expect(updateDesign(touched,{calendar:'Fiscal'}).variantSource?.edited).toEqual(['calendar'])
  expect(note.edited).toEqual([])
  expect(updateDesign(touched,{environment:'Independent'}).variantSource).toBeUndefined()
  expect(updateDesign(touched,{...draft,variantSource:undefined}).variantSource).toBeUndefined()
  expect(updateDesign(touched,draft).variantSource).toEqual(note)
  for(const change of [{fields:[]},{fields:['ledger','ledger']},{edited:['country']},{generation:65},
    {token:'address'}, {approval:true},{evidence:'private'}])
    expect(variantSource.safeParse({...note,...change}).success).toBe(false)
})

const source = { country: 'US', currency: 'USD', ledger: 'Private ledger', calendar: 'Private calendar' }
const rules: Rules = { country: 'keep', currency: 'parameter', calendar: 'shared', ledger: 'exclude' }
it('shows partial answers without making an incomplete patch available', () => {
  const partial = variantPatch(rules, source, { currency:' CAD ', ledger:'ignored', calendar:'x\u202Ey' })
  expect(partial.preview).toEqual({country:'US',currency:'CAD'})
  expect(partial.missing).toEqual(['Fiscal calendar'])
  expect(partial.patch).toBeUndefined()
  const complete = variantPatch(rules, source, {currency:'CAD',calendar:'North'})
  complete.preview.calendar = 'Edited'
  expect(complete.patch?.calendar).toBe('North')
})

it('keeps only deliberate local values and forks with anonymous ancestry', () => {
  const first = forkVariant(undefined, rules, source, false, 'Invoice review', {ledger:'Managed locally'})!
  expect(first).toMatchObject({ kept: { country: 'US' }, rules })
  const local = readVariant(JSON.stringify(first))!
  const portable = forkVariant(local, { ...rules, ledger: 'keep' }, source, true)!
  expect(portable.lineage.slice(0, -1)).toEqual(local.lineage)
  expect(portable.rules).toEqual({ ...rules, country: 'parameter', ledger: 'shared' })
  expect(readVariant(JSON.stringify(portable))).toEqual(portable)
  for (const value of Object.values(source)) expect(JSON.stringify(portable)).not.toContain(value)
  const fork = forkVariant(portable, portable.rules, {}, false)!
  expect(fork.lineage.slice(0, -1)).toEqual(portable.lineage)
  expect(fork).toMatchObject({ kept: {} })
})
it('requires fresh answers and blocks partial changes', () => {
  expect(variantPatch(initialRules, source, source).patch).toBeUndefined()
  expect(variantPatch(rules, source, { currency: 'CAD' }).missing).toEqual(['Fiscal calendar'])
  expect(variantPatch(rules, source, { currency: 'CAD', calendar: 'North' }).patch).toEqual({
    country: 'US',
    currency: 'CAD',
    calendar: 'North',
  })
  expect(variantPatch(rules, source, { currency: 'EUR', calendar: 'South' }).patch).toEqual({
    country: 'US',
    currency: 'EUR',
    calendar: 'South',
  })
  expect(variantPatch(rules, source, { currency: 'EUR', calendar: 'x\u202Ey' }).patch).toBeUndefined()
  expect(variantPatch(rules, source, { currency: '9', calendar: 'South' }).patch).toBeUndefined()
  expect(variantPatch({ ...rules, country: 'shared' }, source, source).patch).toBeUndefined()
  expect(forkVariant(undefined, rules, {}, false)).toBeUndefined()
})
it('refuses hidden values, identifiers, invalid rules, approvals and forged history shapes', () => {
  const first = forkVariant(undefined, rules, source, false, 'Invoice review', {ledger:'Managed locally'})!
  const portable = forkVariant(first, rules, source, true)!
  for (const extra of [
    { kept: source },
    { host: 'hidden' },
    { entity: 'ABC' },
    { approve: true },
    { deploy: true },
    { name: 'text' },
    { lineage: [] },
    { lineage: [crypto.randomUUID()] },
    {
      lineage: Array(65)
        .fill(0)
        .map(() => crypto.randomUUID().replaceAll('-', '').slice(0, 24)),
    },
    { lineage: [...portable.lineage, portable.lineage[0]] },
    { rules },
    { rules: { ...rules, country: 'shared' } },
  ]) {
    expect(readVariant(JSON.stringify({ ...portable, ...extra }))).toBeUndefined()
  }
  expect(readVariant(JSON.stringify({ ...first, kept: source }))).toBeUndefined()
  expect(readVariant(JSON.stringify(portable).replace('"rules":', '"rules":{},"rules":'))).toBeUndefined()
  expect(readVariant(' '.repeat(16385))).toBeUndefined()
})

it('validates the full scope and exclusion reasons while preserving version one imports', () => {
  expect(forkVariant(undefined, rules, source, true)).toBeUndefined()
  const v = forkVariant(undefined, rules, source, true, 'Invoice review', {ledger:'Managed locally'})!
  if (!('contract' in v)) throw Error('Missing contract')
  const {steps} = v.contract
  expect(steps).toHaveLength(13)
  expect(contractFor('Company ledger').steps).toHaveLength(8)
  for (const extra of [
    {exclusions:{}}, {exclusions:{ledger:'other'}}, {exclusions:{...v.exclusions,country:'Managed locally'}},
    {contract:{...v.contract,profile:'Company ledger'}},
    ...[steps.slice(1),[...steps].reverse(),[...steps,steps[0]],
      [{key:'entity',requires:['entity']},...steps.slice(1)]].map(rows=>({contract:{...v.contract,steps:rows}})),
  ]) expect(readVariant(JSON.stringify({...v,...extra}))).toBeUndefined()
  const old = {schema:'composer.finance.rules.v1',lineage:v.lineage,rules:v.rules}
  expect(readVariant(JSON.stringify(old))).toEqual(old)
  expect(readVariant(JSON.stringify({...v,schema:old.schema}))).toBeUndefined()
})
it('checks each destination independently even when a setting is excluded', () => {
  const core = {entity:'ABC',environmentId:String(crypto.randomUUID()),mode:'New company' as const,
    companyLedger:'Local',dimensions:'Team',structures:'Main',matching:'Three way',tolerance:'2%'}
  const d = {...source,environment:'Dynamics 365' as const,core}
  expect(missingSetup('Company ledger',d,'ABC')).toEqual([])
  expect(missingSetup('Invoice review',d,'ABC')).toHaveLength(3)
  expect(missingSetup('Company ledger',{...d,ledger:''},'XYZ')).toHaveLength(2)
  const complete = {...core,organization:'Local',procurement:'Order',payables:'AP'}
  const current = {company:{id:'a', name:'A',entity:'ABC',version:1},processes:[],issues:[]}
  const note = variantSource.parse({kind:'Portable rules', profile:'Invoice review',
    token:'a'.repeat(24), generation:2,fields:['calendar'],edited:[]})
  const gaps = (target: typeof core) => issues(current, {...d,core:target,pack:'Acquisition',variantSource:note},false)
    .filter(gap=>gap.includes('needs target setup'))
  expect(issues(current,{...d,core:complete,pack:'Acquisition',country:'CA',
    variantSource:{...note,requiredTarget:{country:'US',release:'10.0.42'}}},false))
    .toContain('Finance rules require country US. Recheck the local design.')
  expect(gaps(core)).toHaveLength(1)
  expect(gaps(complete)).toEqual([])
  expect(gaps({...complete,environmentId:''})).toHaveLength(1)
})

it('links matching answers and resumes a portable branch without keeping private answers', () => {
  const choices = {ledger:'Set up separately'} as const
  const local = {...rules, calendar:'keep'} as const
  const parent = forkVariant(undefined,local,source,false,'Invoice review',choices)!
  const patch = variantPatch(local,source,source).patch!
  const note = variantSource.parse(sourceNote(parent,local,choices,patch,source))
  expect(note.reuse?.matched).toEqual(['country','currency','calendar'])
  expect(JSON.stringify(note)).not.toContain(source.calendar)
  const branch = branchFromNote(note)!
  expect(readVariant(JSON.stringify(branch))).toEqual(branch)
  expect(branch.lineage.slice(0,-1)).toEqual(parent.lineage)
  expect(branch).toMatchObject({rules:{country:'parameter',currency:'parameter',calendar:'shared',ledger:'exclude'},
    exclusions:choices,contract:contractFor('Invoice review')})
  for (const value of Object.values(source)) expect(JSON.stringify(branch)).not.toContain(value)
  const second = variantPatch(branch.rules,{}, {country:'CA',currency:'CAD',calendar:'April'}).patch!
  const copied = variantSource.parse(sourceNote(branch,branch.rules,choices,second,source))
  expect(copied.reuse?.matched).toEqual([])
  expect(copied.generation).toBe(2)
  expect(sourceNote(parent,local,{},patch,source)).toBeUndefined()
  expect(sourceNote(parent,local,choices,{},source)).toBeUndefined()
  expect(branchFromNote({...note,reuse:undefined})).toBeUndefined()
  for (const changes of [{generation:2},{profile:undefined},{fields:['country']},
    {token:'e'.repeat(24)},{edited:['ledger']}]) {
    expect(variantSource.safeParse({...note,...changes}).success).toBe(false)
  }
  for (const changes of [{lineage:[]},{matched:['ledger']},{shared:['ledger']},{exclusions:{}},
    {shared:['calendar','calendar']},{calendar:'private'},{kept:source}]) {
    expect(variantSource.safeParse({...note,reuse:{...note.reuse,...changes}}).success).toBe(false)
  }
})

it('reviews the same update independently without replacing local answers or reducing scope', () => {
  const why = {ledger:'Managed locally'} as const
  const parent = forkVariant(undefined,rules,source,true,'Invoice review',why)!
  const current = {...parent.rules,calendar:'parameter'} as const
  const patch = variantPatch(current,{},source).patch!
  const note = variantSource.parse({...sourceNote(parent,current,why,patch,source),edited:['currency']})
  const incoming = forkVariant(parent,{...parent.rules,ledger:'shared',calendar:'parameter',currency:'exclude'},
    source,true,'Company ledger',{currency:'Set up separately'})!
  const review = reviewUpdate(note,incoming,source,{})!
  expect(review.profile).toBe('Invoice review')
  expect(review.rows.filter(r=>r.overlap).map(r=>r.key)).toEqual(['currency','calendar'])
  expect(review.result).toBeUndefined()
  const a = reviewUpdate(note,incoming,source,{currency:'local',calendar:'local',ledger:'incoming'})!.result!
  const b = reviewUpdate(note,incoming,source,{currency:'incoming',calendar:'incoming',ledger:'local'})!.result!
  expect(variantSource.parse(a).edited).toEqual(['currency'])
  expect(variantSource.parse(b).edited).toEqual([])
  expect(branchFromNote(a)).toMatchObject({rules:{ledger:'shared',calendar:'parameter',currency:'parameter'},
    contract:{profile:'Invoice review'},exclusions:{}})
  expect(branchFromNote(b)).toMatchObject({exclusions:{ledger:'Managed locally',currency:'Set up separately'}})
  expect(a.reuse?.lineage).toEqual(incoming.lineage)
  expect(note.reuse?.lineage).toEqual(parent.lineage)
  expect(reviewUpdate(a,incoming,source,{})).toBeUndefined()
  expect(reviewUpdate(a,parent,source,{})).toBeUndefined()
  expect(reviewUpdate(a,branchFromNote(note)!,source,{})).toBeUndefined()
  expect(reviewUpdate(note,forkVariant(parent,rules,source,false)!,source,{})).toBeUndefined()
  const later = branchFromNote(b)!
  const repeat = reviewUpdate(b,later,source,{})!
  expect(repeat.rows.find(r=>r.key==='ledger')?.required).toBe(true)
  const same = forkVariant(incoming,incoming.rules,{},true)!
  expect(reviewUpdate(a,same,source,{})!.result?.reuse?.exclusions).toEqual({})
  const unknown = variantSource.parse({...note,reuse:{...note.reuse,parent:undefined}})
  expect(reviewUpdate(unknown,incoming,source,{})!.rows.every(row=>row.required)).toBe(true)
  expect(reviewUpdate(note,incoming,{...source,ledger:''},{ledger:'incoming',calendar:'local',currency:'local'})!.result).toBeUndefined()
  const owner = forkVariant(parent,{...parent.rules,country:'owner'},source,true)!
  expect(reviewUpdate(note,owner,source,{country:'incoming'})!.result).toBeUndefined()
  expect(reviewUpdate(note,owner,source,{country:'local'})!.result).toBeDefined()
})

it('requires an exact country and release for scoped rules without transferring observations',()=>{
  const requiredTarget={country:'US',release:'10.0.42'}
  const why={ledger:'Managed locally'} as const
  const privateFile=forkVariant(undefined,rules,source,false,'Invoice review',why,requiredTarget)!
  const shared=forkVariant(privateFile,rules,source,true)!
  expect(shared.schema).toBe('composer.finance.rules.v3')
  expect(readVariant(JSON.stringify(shared))).toEqual(shared)
  expect(shared).not.toHaveProperty('kept')
  expect(matchesTarget(requiredTarget,'US',{})).toBe(false)
  expect(matchesTarget(requiredTarget,'US',{country:'CA',release:'10.0.42'})).toBe(false)
  expect(matchesTarget(requiredTarget,'US',{country:'US',release:'10.0.43'})).toBe(false)
  expect(matchesTarget(requiredTarget,'CA',requiredTarget)).toBe(false)
  expect(matchesTarget(requiredTarget,'US',requiredTarget)).toBe(true)
  expect(targetCheck(undefined,'US',requiredTarget)).toMatch(/^Unknown/)
  for(const bad of [{country:'US',release:'10.0'}, {...requiredTarget,host:'private'},
    {...requiredTarget,verified:true},{...requiredTarget,release:'10.0.42-more'},{...requiredTarget,country:'USA'}]){
    expect(readVariant(JSON.stringify({...shared,requiredTarget:bad}))).toBeUndefined()
  }
  const note=variantSource.parse(sourceNote(shared,shared.rules,why,
    variantPatch(shared.rules,{},source).patch!,source))
  expect(note.requiredTarget).toEqual(requiredTarget)
  const next=branchFromNote(note)!
  expect(next).toMatchObject({requiredTarget})
  const legacy=readVariant(JSON.stringify({...next,schema:'composer.finance.rules.v2',requiredTarget:undefined}))!
  expect(reviewUpdate(note,legacy,source,{})?.result?.requiredTarget).toEqual(requiredTarget)
  const replacement={...requiredTarget,release:'10.0.43'}
  const newer=readVariant(JSON.stringify({...next,requiredTarget:replacement}))!
  expect(reviewUpdate(note,newer,source,{})?.result?.requiredTarget).toEqual(replacement)
})
