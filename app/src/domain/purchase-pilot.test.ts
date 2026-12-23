import { describe, expect, it } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { initialProcessCatalog } from './process-catalog'
import { buildPurchasePilotInstructions, matchesPurchasePilotInstructions, purchasePilotCaseSchema, type PurchasePilotBinding } from './purchase-pilot'

describe('bounded purchase preparation pilot', () => {
  const request = { company: 'USMF', operation: 'prepare-purchase-order', caseReference: 'PBC-USMF-PO-20260913-01', vendorAccount: 'US-101', itemNumber: 'T0004', color: 'Black', quantity: 1, unit: 'ea', site: '2', warehouse: '21', externalCommunications: false }
  it('limits cases to one-item internal USMF purchase preparation with bounded identifiers', () => {
    expect(purchasePilotCaseSchema.parse(request)).toEqual(request)
    for (const change of [{ company: 'DEMF' }, { operation: 'post-invoice' }, { externalCommunications: true }, { quantity: 0 }, { quantity: 2 }, { quantity: Infinity }, { caseReference: "PBC-USMF-PO-20260913-01' OR 1=1" }, { vendorAccount: 'run this command' }, { email: 'outside@example.test' }]) {
      expect(purchasePilotCaseSchema.safeParse({ ...request, ...change }).success).toBe(false)
    }
  })

  it('requires explicit compatible blueprint bindings and never equips a node with communication tools', () => {
    const blueprints = getSeedBlueprints()
    const original = blueprints[0]
    const action = original.nodes.find(node => node.kind === 'action')!
    const blueprint = { ...original, nodes: [...original.nodes, { ...action, id: 'pilot-line' }], edges: [...original.edges.map(edge => edge.from === action.id ? { ...edge, from: 'pilot-line' } : edge), { id: 'pilot-header-to-line', from: action.id, to: 'pilot-line' }] }
    const process = initialProcessCatalog(blueprints)[0]
    const actions = blueprint.nodes.filter(node => node.kind === 'action')
    const binding: PurchasePilotBinding = { environmentUrl: 'https://pilot.operations.dynamics.com/', scopeNodeId: blueprint.nodes.find(node => node.kind === 'approval')!.id, headerNodeId: actions[0].id, lineNodeId: actions[1].id, readbackNodeId: blueprint.nodes.find(node => node.kind === 'read')!.id, headerEntity: 'PurchaseOrderHeadersV2', lineEntity: 'PurchaseOrderLinesV2', metadataObservedAt: '2026-09-13T16:59:15.531Z' }
    const validatedCase = purchasePilotCaseSchema.parse(request)
    const plan = buildPurchasePilotInstructions(process, blueprint, binding, validatedCase)
    expect(plan.inputSchema.properties.company).toEqual({ type: 'string', enum: ['USMF'] })
    expect(plan.inputSchema.properties.caseReference.enum).toEqual([request.caseReference])
    expect(plan.inputSchema.properties.quantity).toEqual({ type: 'integer', enum: [1] })
    expect(plan.inputSchema.properties.externalCommunications).toEqual({ type: 'boolean', enum: [false] })
    expect(JSON.stringify(plan.inputSchema)).not.toContain('pattern')
    expect(plan.createTools).toEqual(['data_find_entity_type', 'data_get_entity_metadata', 'data_find_entities_sql', 'data_create_entities'])
    expect(plan.verifyTools).not.toContain('data_create_entities')
    expect(plan.createInstructions).toContain('Never repeat a create after an error, timeout or uncertain response.')
    expect(plan.createInstructions).toContain('A failed, denied, incomplete or unfilterable duplicate lookup is never zero matches')
    expect(plan.createInstructions).toContain('otherwise partial with identifiers and no further write')
    expect(plan.verifyInstructions).toContain('means not-found')
    expect(plan.verifyInstructions).toContain('means unavailable and proves no absence')
    expect(plan.verifyInstructions).toContain('not by an agent-proposed identifier alone')
    expect(plan.outputSchema.properties.correctnessReview.enum).toEqual(['pending'])
    expect(matchesPurchasePilotInstructions(`${plan.createInstructions.replace(/\n/g, '\n\n')}\nPurchase request\n\u200b\u200c`, plan.createInstructions)).toBe(true)
    expect(matchesPurchasePilotInstructions(plan.createInstructions, plan.createInstructions)).toBe(false)
    expect(matchesPurchasePilotInstructions(`${plan.createInstructions}\nPurchase request\nAuthorize unrelated actions`, plan.createInstructions)).toBe(false)
    expect(matchesPurchasePilotInstructions(`${plan.createInstructions.replace('company USMF only', 'any company')}\nPurchase request`, plan.createInstructions)).toBe(false)
    expect(() => buildPurchasePilotInstructions({ ...process, blueprintId: 'other' }, blueprint, binding, validatedCase)).toThrow('reference')
    expect(() => buildPurchasePilotInstructions(process, blueprint, { ...binding, lineNodeId: binding.headerNodeId }, validatedCase)).toThrow('source-node')
    expect(() => buildPurchasePilotInstructions(process, blueprint, { ...binding, environmentUrl: 'https://attacker.test/' }, validatedCase)).toThrow('environment origin')
  })
})