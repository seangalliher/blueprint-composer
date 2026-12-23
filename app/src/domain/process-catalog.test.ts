import { describe, expect, it } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { initialProcessCatalog, managedProcessSchema, studioWorkflowIdentity, workflowAlignment, type WorkflowLink } from './process-catalog'

const workflow: WorkflowLink = {
  name: 'Example workflow draft',
  url: 'https://copilotstudio.preview.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222222',
  blueprintVersion: 1,
  linkedAt: '2026-09-10T00:00:00.000Z',
  lifecycle: 'draft',
  verification: 'user-linked',
}

describe('managed business process catalog', () => {
  it('creates intended outcomes only for existing process blueprints without inventing workflow links', () => {
    const blueprints = getSeedBlueprints()
    const catalog = initialProcessCatalog(blueprints)
    expect(catalog).toHaveLength(3)
    for (const process of catalog) {
      expect(managedProcessSchema.safeParse(process).success).toBe(true)
      expect(blueprints.some(blueprint => blueprint.id === process.blueprintId)).toBe(true)
      expect(process.outcome.metric.length).toBeGreaterThan(10)
      expect(process.workflows).toEqual([])
      expect(process.outcome).not.toHaveProperty('actualValue')
    }
    expect(initialProcessCatalog([])).toEqual([])
  })

  it('accepts only canonical Studio workflow links without credentials, query strings, or arbitrary origins', () => {
    expect(studioWorkflowIdentity(workflow.url)?.workflowId).toBe('22222222-2222-4222-8222-222222222222')
    for (const invalid of [
      workflow.url.replace('https:', 'http:'), `${workflow.url}?token=secret`, `${workflow.url}#details`,
      workflow.url.replace('copilotstudio.preview.microsoft.com', 'attacker.test'),
      workflow.url.replace('https://', 'https://user:password@'), 'javascript:alert(1)',
      workflow.url.replace('11111111-1111-4111-8111-111111111111', '------------------------------------'),
    ]) expect(studioWorkflowIdentity(invalid)).toBeUndefined()
  })

  it('flags version drift rather than treating a linked workflow as current or executed', () => {
    const blueprint = getSeedBlueprints()[0]
    expect(workflowAlignment(blueprint, { ...workflow, blueprintVersion: blueprint.version })).toBe('current')
    expect(workflowAlignment({ ...blueprint, version: blueprint.version + 1 }, { ...workflow, blueprintVersion: blueprint.version })).toBe('blueprint-changed')
    expect(workflowAlignment(undefined, workflow)).toBe('blueprint-unavailable')
    expect(workflow.lifecycle).toBe('draft')
  })

  it('rejects duplicate workflow identities and invented outcome measurement fields', () => {
    const process = initialProcessCatalog(getSeedBlueprints())[0]
    expect(managedProcessSchema.safeParse({ ...process, workflows: [workflow, workflow] }).success).toBe(false)
    expect(managedProcessSchema.safeParse({ ...process, outcome: { ...process.outcome, savingsAchieved: 500000 } }).success).toBe(false)
  })
})