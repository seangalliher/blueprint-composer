import { it, expect } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { decisionState } from '../src/domain/setup-follow-up.js'

it('records scoped setup follow-up without mutating designs or silently carrying a waiver forward', () => {
  const path = mkdtempSync(join(tmpdir(), 'setup-review-'))
  let s = new BlueprintStore(path, getSeedBlueprints())
  try {
    const c = s.saveCompany({ name: 'Buyer', entity: 'A', version: 1 })
    const other = s.saveCompany({ name: 'Neighbor', entity: 'B', version: 1 })
    const [one, two] = s.listProcesses()
    for (const [p, area] of [
      [one, 'Source to pay'],
      [two, 'Record to report'],
    ] as const) {
      const source = s.saveProcess({ ...p, businessArea: area })
      s.adoptProcess({
        companyId: c.id,
        companyVersion: 1,
        processId: p.id,
        processVersion: source.version,
        blueprintVersion: s.getBlueprint(p.blueprintId)!.version,
        owner: 'AP',
        reviewer: 'Controller',
        metric: 'Days',
        direction: 'reduce',
        goal: 'Shorten review',
        today: 'Manual',
        changes: 'Investigate',
      })
    }
    const environmentId = crypto.randomUUID()
    const core = {
      environmentId,
      entity: 'A',
      mode: 'Existing company',
      structures: '',
      dimensions: '',
      matching: '',
      tolerance: '',
    }
    const draft = {
      core,
      pack: 'Acquisition',
      environment: 'Dynamics 365',
      owner: 'Controller',
      calendar: 'Calendar',
      ledger: 'Standard',
      country: 'US',
      currency: 'USD',
      policy: 'Independent review',
      foundation: 'Map suppliers',
      application: 'Payables',
      technology: 'Isolate data',
    }
    const fingerprint = s.companyDesign(c.id).fingerprint
    const base = { company: c.id, previous: 0, reviewed: true, fingerprint, draft }
    s.saveCompanyDesign(base)
    const today = new Date().toISOString().slice(0, 10)
    const observed = {
      ...draft,
      core: {
        ...core,
        observation: {
          environmentId,
          entity: 'A',
          date: today,
          source: 'Owner',
          values: { calendar: 'Retail', currency: 'USD' },
        },
      },
    }
    const before = s.saveCompanyDesign({ ...base, previous: 1, reviewed: false, draft: observed })
    const scope = { company: c.id, baseline: 1 }
    const decision = {
      ...scope,
      version: 2,
      setting: 'calendar',
      fingerprint,
      previous: 0,
      owner: 'Controller',
      action: 'Temporary exception',
      reason: 'Seasonal pilot',
      until: today,
      confirmed: true,
    }
    for (const invalid of [
      { company: other.id },
      { baseline: 2 },
      { setting: 'country' },
      { setting: 'currency' },
      { confirmed: false },
      { until: '2020-01-01' },
      { until: undefined },
      { owner: ' ' },
      { reason: '' },
      { previous: 1 },
      { action: 'Assign review' },
      { fingerprint: '0'.repeat(64) },
    ])
      expect(() => s.recordSetupFollowUp({ ...decision, ...invalid })).toThrow()
    const exception = s.recordSetupFollowUp(decision)
    expect(decisionState(exception, 2, fingerprint, 'Possible drift', today)).toBe(
      'Temporary exception recorded',
    )
    expect(decisionState(exception, 2, fingerprint, 'Possible drift', '9999-12-31')).toBe('Exception expired')
    expect(decisionState(exception, 2, fingerprint, 'Unknown', today)).toBe('Earlier review')
    expect(() => s.recordSetupFollowUp(decision)).toThrow()
    expect(() => s.setupFollowUps({ ...scope, company: other.id })).toThrow()
    s.close()
    s = new BlueprintStore(path, getSeedBlueprints())
    expect(s.setupFollowUps(scope)).toEqual([exception])
    const review = s.recordSetupFollowUp({
      ...decision,
      action: 'Assign review',
      until: undefined,
      previous: 1,
    })
    expect(s.setupFollowUps(scope)).toEqual([review, exception])
    expect(s.companyDesign(c.id).history).toEqual(before.history)
    expect(JSON.stringify(s.companyDesign(c.id))).not.toContain('Seasonal pilot')
    s.saveCompanyDesign({
      ...base,
      previous: 2,
      reviewed: false,
      draft: { ...observed, calendar: 'Another' },
    })
    expect(decisionState(exception, 3, fingerprint, 'Possible drift', today)).toBe('Earlier review')
    expect(() => s.recordSetupFollowUp({ ...decision, previous: 2 })).toThrow()
    expect(() => s.recordSetupFollowUp({ ...decision, version: 3, previous: 2 })).toThrow()
    for (const [index, action] of ['Plan remediation', 'Propose amendment'].entries()) {
      s.recordSetupFollowUp({ ...decision, version: 3, previous: index + 2, action, until: undefined })
    }
    expect(s.setupFollowUps(scope)).toHaveLength(4)
    const approval={...scope,version:3,previous:0,fingerprint,environment:environmentId,entity:'A',
      approver:'Finance director',reference:'Decision 17',effective:today,confirmed:true}
    expect(s.setupBaselines(c.id).entries).toEqual([])
    for(const edit of [{previous:1},{version:2},{baseline:2},{company:other.id},{environment:crypto.randomUUID()},
      {entity:'B'},{fingerprint:'0'.repeat(64)},{confirmed:false},{approver:''},{reference:' '},
      {effective:'2020-01-01'},{effective:'2099-01-01'},{recorded:today}]){
      expect(()=>s.recordSetupBaseline({...approval,...edit})).toThrow()
    }
    const first=s.recordSetupBaseline(approval)
    expect(first.active).toEqual(before.history[1])
    expect(first.entries[0]).toMatchObject(approval)
    expect(s.setupBaselines(other.id).entries).toEqual([])
    expect(()=>s.recordSetupBaseline(approval)).toThrow()
    expect(()=>s.recordSetupBaseline({...approval,previous:1})).toThrow()
    expect(decisionState(exception,2,fingerprint,'Possible drift',today,1)).toBe('Earlier review')
    const amend={...decision,version:3,previous:4,action:'Propose amendment',until:undefined}
    expect(()=>s.recordSetupFollowUp(amend)).toThrow()
    s.recordSetupFollowUp({...amend,approval:1})
    s.close()
    s=new BlueprintStore(path,getSeedBlueprints())
    expect(s.setupBaselines(c.id)).toEqual(first)
    s.saveCompanyDesign({...base,previous:3})
    expect(s.setupBaselines(c.id)).toEqual(first)
    const second=s.recordSetupBaseline({...approval,previous:1,baseline:4,version:4,reference:'Decision 18'})
    expect(second.entries.map(r=>r.reference)).toEqual(['Decision 18','Decision 17'])
    expect(()=>s.recordSetupFollowUp({...amend,version:4,approval:1,previous:5})).toThrow()
    for(let previous=4;previous<35;previous++)s.saveCompanyDesign({...base,previous,reviewed:false})
    expect(s.companyDesign(c.id).history.some(r=>r.version===4)).toBe(false)
    expect(s.setupBaselines(c.id)).toEqual(second)
    expect(s.setupFollowUps({...scope,baseline:4})).toEqual([])
    s.saveCompanyDesign({...base,previous:35,reviewed:false,draft:{...draft,core:{...core,environmentId:crypto.randomUUID()}}})
    expect(s.setupBaselines(c.id).entries).toEqual([])
  } finally {
    s.close()
    rmSync(path, { recursive: true, force: true })
  }
})
