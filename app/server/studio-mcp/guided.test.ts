import { expect, it } from 'vitest'
import { invoiceConnections, duplicateEvidence, pilotGrants } from './guided.js'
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

it('only claims prevention with explicit run evidence', () => {
  const evidence = ['Existing', 'Already_recorded', 'Approval', 'Create_note'].map((actionName, i) => ({
    actionName, status: i < 2 ? 'Succeeded' : 'Skipped',
  }))
  expect(duplicateEvidence(evidence)).toBe(true)
  expect(duplicateEvidence([...evidence, {actionName:'No_prior_note',status:'Succeeded'}])).toBe(false)
  for (const item of evidence) {
    expect(duplicateEvidence([...evidence, {...item,status:'Succeeded'}])).toBe(false)
    expect(duplicateEvidence(evidence.filter(x => x !== item))).toBe(false)
    expect(duplicateEvidence(evidence.map(x => x === item ? { ...x, status: 'Failed' } : x))).toBe(false)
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
  for (const row of rows) {
    await expect(invoiceConnections('Demo', read([...rows,row]), selected)).rejects.toThrow()
    for (const change of [{ isOwner:false }, { status:'Expired' }, { connectionId:'new' }, { connectionReferenceLogicalName:'changed' }]) {
      const changed = rows.map(item => item === row ? {...item,...change} : item)
      await expect(invoiceConnections('Demo', read(changed), selected)).rejects.toThrow()
    }
  }
})
