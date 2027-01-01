import { expect, it } from 'vitest'
import { invoiceConnections, markerEvidence, triageEvidence, pilotGrants } from './guided.js'
import { StudioPolicy, approvedPublishGrants } from './policy.js'

it('limits the guided session to disable and keeps normal sessions unchanged', () => {
  const name = 'manage_workflows'
  const tool = { name, inputSchema: {} }
  const guided = new StudioPolicy(pilotGrants)
  for (const enabled of [true, undefined, 'false', null, 0, false]) {
    const args = { action: 'set_enabled', parameters: { enabled } }
    expect(guided.decide(name, tool, args).allowed).toBe(enabled === false)
    expect(new StudioPolicy(approvedPublishGrants).decide(name, tool, args).allowed).toBe(false)
  }
  for (const action of ['delete', 'update']) expect(guided.decide(name, tool, { action }).allowed).toBe(false)
})

it('requires a complete receipt route, guard results and separate marker evidence',()=>{
  const names=['Invoice','Status','Order','Existing','Check_request_passed','Check_identity_passed',
    'Check_marker_passed','No_prior_note','Check_sample_passed','Receipts','Check_receipts_passed']
  for(const [key,other,routing] of [['Review_receipt','Confirm_delivery','reviewReceipt'],['Confirm_delivery','Review_receipt','confirmDelivery']]){
    const actions=[...names,key].map(actionName=>({actionName,status:'Succeeded'}))
    expect(markerEvidence(actions)).toBeUndefined()
    expect(triageEvidence([...actions,{actionName:other,status:'Skipped'}])).toEqual({marker:'absent',routing})
    for(const actionName of [other,'Approval','Check_receipts_stop','Route_review','Check_sample_stop'])
      expect(triageEvidence([...actions,{actionName,status:actionName==='Route_review'?'Failed':'Succeeded'}])).toBeUndefined()
    for(const item of actions){
      expect(triageEvidence([...actions,item])).toBeUndefined()
      expect(triageEvidence(actions.filter(a=>a!==item))).toBeUndefined()
      expect(triageEvidence(actions.map(a=>a===item?{...a,status:'Failed'}:a))).toBeUndefined()
    }
  }
})

it('only claims prevention with explicit run evidence', () => {
  const reads = ['Invoice','Status','Order','Existing','Check_request_passed','Check_identity_passed','Check_marker_passed']
    .map(actionName => ({actionName,status:'Succeeded'}))
  expect(markerEvidence(reads)).toBeUndefined()
  for (const [key, other, expected] of [['Already_recorded','No_prior_note','present'],['No_prior_note','Already_recorded','absent']] as const) {
    const evidence = [...reads,{actionName:key,status:'Succeeded'}]
    expect(markerEvidence(evidence)).toBe(expected)
    expect(markerEvidence([...evidence,{actionName:other,status:'Skipped'}])).toBe(expected)
    for (const actionName of [other,'Check_marker_stop','Approval','Create_note','unknown'])
      expect(markerEvidence([...evidence,{actionName,status:'Succeeded'}])).toBeUndefined()
    for(const item of evidence){
      expect(markerEvidence([...evidence,item])).toBeUndefined()
      expect(markerEvidence(evidence.filter(x=>x!==item))).toBeUndefined()
      expect(markerEvidence(evidence.map(x=>x===item?{...x,status:'Failed'}:x))).toBeUndefined()
    }
  }
})

it('rechecks the exact owned connections and Finance dataset without changing them', async () => {
  const rows = ['shared_dynamicsax', 'shared_teams'].map(connectorId => ({
    connectorId, connectionId: connectorId + '-owned', connectionReferenceLogicalName: connectorId + '-ref',
    isOwner: true, status: 'Connected',
  }))
  const read = (connections: typeof rows) => async (action: string, args?: object) => {
    if (action === 'list_connections') return { connections }
    if (action === 'get_operation_schema') return { result: { Properties: { InputsDefinition: {
      properties: { dataset: { 'x-ms-dynamic-list': {} } },
    } } } }
    expect(action).toBe('resolve_parameter_values')
    expect(args).toMatchObject({ connectionId: 'shared_dynamicsax-owned' })
    return { result: { value: [{ value: 'demo.operations.dynamics.com' }] } }
  }
  const { selected } = await invoiceConnections('Demo', read(rows))
  expect((await invoiceConnections('Demo', read([...rows].reverse()), selected)).selected).toEqual(selected)
  await expect(invoiceConnections('Other', read(rows), selected)).rejects.toThrow()
  expect(selected.map(x=>x.connectorId)).toEqual(['shared_dynamicsax'])
  expect((await invoiceConnections('Demo',read(rows.slice(0,1)),selected)).selected).toEqual(selected)
  for (const row of rows.slice(0,1)) {
    await expect(invoiceConnections('Demo', read([...rows,row]), selected)).rejects.toThrow()
    for (const change of [{ isOwner:false }, { status:'Expired' }, { connectionId:'new' }, { connectionReferenceLogicalName:'changed' }]) {
      const changed = rows.map(item => item === row ? {...item,...change} : item)
      await expect(invoiceConnections('Demo', read(changed), selected)).rejects.toThrow()
    }
  }
})
