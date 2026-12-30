import { financeValues, reuseFinance } from './finance-template'
import { financeTemplate } from './core-foundation'
import { setupPlan, setupChanges, processSetup } from './setup-plan'
import { describe, expect, it } from 'vitest'
import {
  compareSetup,
  coreFoundation,
  emptyFoundation,
} from './core-foundation'
import { issues, type Design } from './company-design'

const company = { id: 'local', name: 'Parent', entity: 'A', version: 1 }
const environmentId = '12345678-1234-4123-8123-123456789abc'
const core = coreFoundation.parse({
  ...emptyFoundation(company.entity),
  environmentId,
  mode: 'Existing company',
  observation: {
    environmentId,
    entity: 'A',
    source: 'Manual check',
    date: '2025-01-02',
    values: { currency: 'CAD', country: 'US' },
  },
})
const target = {
  country: 'US',
  currency: 'USD',
  ledger: 'Shared',
  calendar: 'FY',
}
const current = {
  company,
  issues: [],
  processes: [{ area: 'Source to pay' }, { area: 'Record to report' }],
}
const proposal = {
  pack: 'Acquisition',
  environment: 'Dynamics 365',
  ...target,
  core,
} as const

describe('Dynamics company foundation', () => {
  it('scopes a company plan by step identity and keeps every prerequisite in order',()=>{
    const plan=setupPlan('A',proposal as Design)!
    const process={id:'invoice',blueprint:'b',revision:1,steps:[
      {id:'one',label:'Review',kind:'approval' as const},
      {id:'two',label:'Review',kind:'approval' as const},
    ],foundation:[{stepId:'two',step:'Review',requires:['procurement'],purpose:'Review order'}]}
    const link={process:'invoice',blueprint:'b',revision:1,step:'one',label:'Review',setting:'payables' as const,reason:'AP controls'}
    const links=[link,{...link,process:'other',setting:'tolerance' as const},{...link,revision:2,setting:'matching' as const}]
    const first=processSetup(plan,process,links,'one')
    expect(first.steps.map(s=>s.key)).toEqual(['entity','country','currency','calendar','ledger','dimensions','structures','companyLedger','payables'])
    expect(first.stale).toBe(1)
    expect(first.unmapped).toEqual([])
    expect(first.reasons.get('payables')).toEqual(['Linked · Review · AP controls'])
    expect(first.first.map(s=>s.key)).toEqual(['entity','currency','calendar','ledger'])
    const second=processSetup(plan,process,links,'two')
    expect(second.reasons.get('procurement')).toEqual(['Suggested · Review · Review order'])
    expect(second.stale).toBe(0)
    expect(processSetup(plan,process,links,'').stale).toBe(1)
    expect(second.unmapped).toEqual(['Review'])
    expect(second.steps.some(s=>s.key==='payables')).toBe(false)
    expect(processSetup(plan,process,links,'').steps).toHaveLength(11)
    expect(processSetup({...plan,blocked:true},process,links,'one').first).toEqual([])
    expect(processSetup(plan,process,[],'one').steps).toEqual([])
    const suggestions={process:'invoice',template:'Group',file:{schema:'composer.requirements.v1' as const,name:'Rules',version:1,
      rows:[{label:'Review',kind:'approval' as const,setting:'payables' as const,reason:'Check review rights'}]}}
    expect(processSetup(plan,process,[],'',suggestions).unresolved).toEqual(['Review'])
    const single={...process,steps:process.steps.slice(0,1)}
    const proposed=processSetup(plan,single,[],'one',suggestions)
    expect(proposed.pending).toBe(1)
    expect(proposed.unmapped).toEqual(['Review'])
    expect(proposed.reasons.get('payables')).toEqual(['Template suggestion · Review · Check review rights'])
    expect(processSetup(plan,single,[],'one',{...suggestions,process:'other'}).steps).toHaveLength(0)
    expect(processSetup(plan,single,links,'one',suggestions).pending).toBe(0)
    expect(processSetup(plan,single,links,'one',suggestions).reasons.get('payables')).toEqual(['Linked · Review · AP controls'])
  })
  it('compares plans and evidence independently and follows removed and indirect dependencies',()=>{
    const link={process:'p',blueprint:'b',revision:1,step:'s',label:'Check tolerance',setting:'tolerance' as const,reason:'AP'}
    const processes=[{id:'p',blueprint:'b',revision:1,steps:[{id:'s',label:'Check tolerance'}]}]
    const base={...proposal,requirements:[link]} as Design
    const changed={...base,currency:'GBP',core:{...core,observation:{...core.observation!,values:{country:'US',currency:'EUR'}}}}
    const [diff]=setupChanges('A',base,changed,processes)
    expect(diff).toMatchObject({manual:true,planned:true,was:'CAD',now:'EUR',old:{target:'USD'},row:{target:'GBP',status:'Different'}})
    expect(diff.affected).toMatchObject([{removed:false,stale:false,path:['Accounting currency','Company ledger','Payables controls','Invoice matching policy','Invoice tolerance policy']}])
    expect(setupChanges('A',base,{...changed,requirements:[]},processes)[0].affected[0].removed).toBe(true)
    expect(setupChanges('A',base,changed,[])[0].affected[0].stale).toBe(true)
    expect(setupChanges('A',base,base,processes)).toEqual([])
    expect(setupChanges('B',base,changed,processes)).toEqual([])
    expect(setupChanges('A',base,{...changed,environment:'Independent'},processes)).toEqual([])
    expect(setupChanges('A',base,{...changed,core:{...emptyFoundation('A'),environmentId}},processes)).toEqual([])
    expect(setupChanges('A',base,{...changed,core:{...core,observation:undefined,environmentId:crypto.randomUUID()}},processes)).toEqual([])
  })
  it('distinguishes removed evidence, explicit absence and conflicting ledger imports',()=>{
    const base=proposal as Design
    const removed=setupChanges('A',base,{...base,core:{...core,observation:undefined}},[])
    expect(removed.find(d=>d.row.key==='currency')).toMatchObject({was:'CAD',now:undefined,row:{status:'Unknown'}})
    const ledgerImport={host:'test.operations.dynamics.com',environmentId,importedAt:'2026-01-01T00:00:00Z',
      values:{entity:'A',companyLedger:'A',currency:'USD',ledger:'Shared',calendar:'FY'}}
    const edits={...core,ledgerImport,observation:{...core.observation!,values:{currency:null}}}
    expect(setupChanges('A',base,{...base,core:edits},[]).find(d=>d.row.key==='currency')).toMatchObject({
      imported:true,was:'CAD',now:null,planned:false,row:{status:'Conflicting sources',supplied:'USD'},
    })
  })
  it('keeps absent, different and manually matching values separate', () => {
    const rows = compareSetup('A', target, core)
    expect(rows.map((r) => r.status)).toEqual([
      'Unknown',
      'Matches entry',
      'No target',
      'Different',
      'Unknown',
      'Unknown',
      'No target',
      'No target',
      'No target',
      'No target',
      'No target',
      'No target',
      'No target',
    ])
    expect(issues(current, proposal, false)).toEqual([
      'Accounting currency differs from the recorded value. Review Core setup.',
    ])
    expect(issues(current, { ...proposal, currency: 'CAD' }, false)).toEqual([])
  })
  it('refuses to replay evidence in a different environment or company', () => {
    for (const changes of [
      { mode: 'New company' },
      { entity: 'B' },
      { environmentId: crypto.randomUUID() },
    ]) {
      expect(coreFoundation.safeParse({ ...core, ...changes }).success).toBe(
        false,
      )
    }
    expect(compareSetup('B', target, core).every((r) => !r.actual)).toBe(true)
    expect(
      issues(
        { ...current, company: { ...company, entity: 'B' } },
        proposal,
        false,
      ),
    ).toContain('Recheck the legal entity in Core setup.')
  })
  it('rejects incomplete, future and unknown evidence fields', () => {
    for (const patch of [
      { source: ' ' },
      { date: '2999-01-01' },
      { values: { unknown: 'x' } },
    ]) {
      expect(
        coreFoundation.safeParse({
          ...core,
          observation: { ...core.observation, ...patch },
        }).success,
      ).toBe(false)
    }
  })
  it('traces only the first unresolved settings through converging invoice dependencies', () => {
    const draft: Design = {
      ...proposal, owner: 'Controller', policy: 'AP', foundation: 'Company',
      technology: 'ERP', application: 'Finance',
    }
    const review = (design: Design, entity = 'A') =>
      setupPlan(entity, design)!.steps.find(s => s.key === 'tolerance')!
    const invoice = review(draft)
    expect(invoice.firstChecks.map(check => check.chain[0])).toEqual([
      'Legal entity code', 'Accounting currency', 'Fiscal calendar', 'Chart of accounts',
    ])
    expect(invoice.firstChecks[1]).toMatchObject({
      action: 'Resolve difference', target: 'USD', actual: 'CAD',
      chain: ['Accounting currency', 'Company ledger', 'Payables controls',
        'Invoice matching policy', 'Invoice tolerance policy'],
    })
    expect(invoice.ancestors.get('ledger')).toEqual([
      'Chart of accounts', 'Company ledger', 'Payables controls',
      'Invoice matching policy', 'Invoice tolerance policy',
    ])
    const corrected = review({ ...draft, currency: 'CAD' })
    expect(corrected.firstChecks.map(r => r.chain[0])).not.toContain('Accounting currency')
    expect(corrected.ancestors.has('currency')).toBe(true)
    expect(review(draft, 'B').firstChecks).toEqual([])
    expect(review({ ...draft, core: { ...core, environmentId: crypto.randomUUID() } }).firstChecks).toEqual([])
  })
  it('orders setup, distinguishes missing entries and never promotes manual evidence to deployment', () => {
    const draft: Design = {
      ...proposal,
      owner: 'Controller',
      policy: 'AP',
      foundation: 'Company',
      technology: 'ERP',
      application: 'Finance',
      core: {
        ...core,
        matching: 'Three-way',
        observation: {
          ...core.observation!,
          values: {
            ...core.observation!.values,
            matching: null,
            ledger: 'Shared',
          },
        },
      },
    }
    const plan = setupPlan('A', draft)!
    for (const peers of [undefined, [], [{ name: 'West', environmentId }], [{ name: 'East', environmentId: '' }]]) {
      const held = setupPlan('A', draft, { duplicate: true, peers })!
      expect(held.blocked).toBe(true)
      expect(held.steps.every(s => s.action === 'Confirm target and evidence')).toBe(true)
      expect(held.conflicts).toHaveLength(1)
    }
    expect(setupPlan('A', draft, { duplicate: true, peers: [
      { name: 'West', environmentId: '22345678-1234-4123-8123-123456789abc' },
    ] })).toEqual(plan)
    expect(plan.steps).toHaveLength(13)
    expect(plan.canDeploy).toBe(false)
    expect(
      plan.steps.find((s) => s.id === 'foundation.matching'),
    ).toMatchObject({ status: 'Reported absent', action: 'Plan missing setup' })
    expect(
      plan.steps.find((s) => s.id === 'foundation.tolerance')?.waiting,
    ).toEqual(['Invoice matching policy'])
    expect(plan.steps.find((s) => s.id === 'foundation.ledger')).toMatchObject({
      action: 'Review for reuse',
      shared: true,
    })
    expect(issues(current, draft, false)).toContain(
      'Invoice matching policy was reported absent. Review Core setup.',
    )
    expect(
      setupPlan('B', draft)?.steps.every((x) => x.status === 'Unverified'),
    ).toBe(true)
    expect(setupPlan('A', { ...draft, environment: 'Independent' })).toBeNull()
    expect(
      setupPlan('A', {
        ...draft,
        core: { ...emptyFoundation('A'), environmentId },
      })?.steps.find((s) => s.id === 'foundation.country')?.action,
    ).toBe('Plan manual setup')
  })
  it('keeps local ledgers and evidence independent when two entities reuse the same definitions', () => {
    const template = financeTemplate.parse({
      schema: 'composer.finance.v1', name: 'Group', version: 3,
      ledger: 'Global', calendar: 'FY', dimensions: 'Department', structures: 'Main',
    })
    const draft: Design = {
      ...proposal, application: 'Finance', foundation: 'ERP', technology: 'ERP',
      owner: 'Controller', policy: 'AP', core: { ...core, companyLedger: 'North' },
    }
    const one = reuseFinance(draft, 'A', template)
    const two = reuseFinance({
      ...draft, currency: 'CAD',
      core: { ...emptyFoundation('B'), environmentId, companyLedger: 'South' },
    }, 'B', template)
    expect(financeValues(one)).toEqual(financeValues(two))
    expect(one.core?.observation).toEqual(core.observation)
    expect(two.core?.observation).toBeUndefined()
    expect(two.currency).toBe('CAD')
    expect(two.core?.companyLedger).toBe('South')
    expect(draft.ledger).toBe('Shared')
    expect(one.core?.template?.version).toBe(3)
    expect(() => reuseFinance(one, 'B', template)).toThrow()
    expect(() => reuseFinance({ ...one, environment: 'Independent' }, 'A', template)).toThrow()
    for (const add of [{ entity: 'B' }, { environmentId }, { observation: {} }, { version: 0 }])
      expect(financeTemplate.safeParse({ ...template, ...add }).success).toBe(false)
    const steps = setupPlan('A', one)!.steps
    expect(steps.find(s => s.id === 'foundation.companyLedger')?.waiting).toContain('Accounting currency')
    expect(steps.find(s => s.id === 'foundation.payables')?.waiting).toContain('Company ledger')
  })
  it('keeps standalone and legacy plans readable without adding target bindings', () => {
    for (const environment of [
      'Dynamics 365',
      'Independent',
    ] as Design['environment'][]) {
      expect(
        issues(current, { pack: 'Acquisition', environment }, false),
      ).toEqual([])
    }
  })
})
