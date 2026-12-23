import { describe, expect, it } from 'vitest'
import { parseRequirementDocument, validateBlueprint } from './blueprint'
import type { Blueprint } from './contracts'
import type { ManagedProcess } from './process-catalog'
import { getSeedBlueprints } from './seeds'
import { buildStudioDraftPlan } from './studio-draft'
import { addReviewAgent, advisoryInsertionBlocker, advisoryPurposeLabels, agentStepCount, MAX_REVIEW_AGENTS, planAdvisoryInsertion, reviewAgentGuidance } from './review-agents'

// What the offline parser makes of a document: a trigger, a rule step for each line, a human review and two ends, and no agent step.
const fromDocument = () => parseRequirementDocument('Invoice exceptions', [
  '1. AP Clerk reads the purchase order and the product receipt',
  '2. AP Clerk compares the invoice with the posted invoices',
  '3. AP Manager approves the resolution when the variance is above the tolerance',
  '4. AP Clerk prepares the correction draft',
].join('\n'))

const processFor = (blueprint: Blueprint): ManagedProcess => ({
  id: 'process-invoice-exceptions', version: 1, name: blueprint.name, businessArea: 'Source to pay', ownerRole: 'Accounts payable',
  blueprintId: blueprint.id, outcome: { description: 'Resolve invoice exceptions with the right evidence.', metric: 'Time to a review-ready brief', direction: 'reduce' }, workflows: [],
})

describe('review agents for a Copilot Studio draft (#120)', () => {
  describe('reviewAgentGuidance', () => {
    it('says that a blueprint from a document has no agent steps and what to do about it', () => {
      const guidance = reviewAgentGuidance(fromDocument())
      expect(guidance).toMatchObject({ usable: false, count: 0 })
      expect(guidance.usable ? '' : guidance.reason).toContain('no agent steps')
      expect(guidance.usable ? '' : guidance.reason).toContain('Add a review agent')
    })

    it('accepts one to four agent steps and says how many there are when there are more', () => {
      expect(reviewAgentGuidance(getSeedBlueprints()[0]!)).toMatchObject({ usable: true })
      const agents = (count: number) => ({ nodes: Array.from({ length: count }, (_, index) => ({ id: `agent-${index}`, kind: 'agent' })) as Blueprint['nodes'] })
      expect(reviewAgentGuidance(agents(MAX_REVIEW_AGENTS))).toEqual({ usable: true, count: MAX_REVIEW_AGENTS })
      const tooMany = reviewAgentGuidance(agents(MAX_REVIEW_AGENTS + 1))
      expect(tooMany).toMatchObject({ usable: false, count: 5 })
      expect(tooMany.usable ? '' : tooMany.reason).toContain('has 5 agent steps')
    })

    it('is the rule that the draft plan applies', () => {
      const document = fromDocument()
      expect(() => buildStudioDraftPlan(processFor(document), document, { pinModels: false })).toThrow('one to four explicit inline-agent steps')
      expect(() => buildStudioDraftPlan(processFor(document), addReviewAgent(document, { afterNodeId: 'step-2', purpose: 'summarize-evidence' }).blueprint, { pinModels: false })).not.toThrow()
    })
  })

  describe('addReviewAgent', () => {
    it('puts one advisory agent right after the chosen step, as an unreviewed draft, and leaves every other step and edge as it was', () => {
      const original = { ...fromDocument(), reviewStatus: 'reviewed' as const }
      const before = structuredClone(original)
      const { blueprint, agentId } = addReviewAgent(original, { afterNodeId: 'step-2', purpose: 'explain-exceptions' })

      expect(original).toEqual(before)
      expect(validateBlueprint(blueprint)).toEqual({ valid: true, errors: [] })
      expect(blueprint).toMatchObject({ id: original.id, version: original.version, reviewStatus: 'draft' })
      expect(blueprint.nodes.map(node => node.id)).toEqual(['document-start', 'step-1', 'step-2', agentId, 'step-3', 'step-4', 'document-approval', 'document-end', 'document-revise'])
      const agent = blueprint.nodes.find(node => node.id === agentId)!
      expect(agent).toMatchObject({ kind: 'agent', lane: 'Advisory review', label: advisoryPurposeLabels['explain-exceptions'], evidenceIds: original.nodes.find(node => node.id === 'step-2')!.evidenceIds })
      expect(agent.instructions).toContain('Do not evaluate expressions, use tools, make decisions, approve, publish')

      for (const node of original.nodes) expect(blueprint.nodes.find(candidate => candidate.id === node.id), node.id).toEqual(node)
      expect(blueprint.edges.filter(edge => edge.from === 'step-2').map(edge => edge.to)).toEqual([agentId])
      expect(blueprint.edges.filter(edge => edge.from === agentId).map(edge => edge.to)).toEqual(['step-3'])
      const untouched = original.edges.filter(edge => edge.id !== 'edge-3')
      for (const edge of untouched) expect(blueprint.edges.find(candidate => candidate.id === edge.id), edge.id).toEqual(edge)
      expect(blueprint.edges).toHaveLength(original.edges.length + 1)
    })

    it('keeps the label that the person chose on the approval branches, which it never touches', () => {
      const original = fromDocument()
      const { blueprint } = addReviewAgent(original, { afterNodeId: 'step-4', purpose: 'summarize-evidence' })
      expect(blueprint.edges.filter(edge => edge.from === 'document-approval')).toEqual(original.edges.filter(edge => edge.from === 'document-approval'))
      expect(blueprint.nodes.find(node => node.id === 'document-approval')).toEqual(original.nodes.find(node => node.id === 'document-approval'))
    })

    it('takes the next free identifiers, so that a second agent never collides, and stops at the number that a draft holds', () => {
      let current = fromDocument()
      const added: string[] = []
      for (const step of ['step-1', 'step-2', 'step-3', 'step-4']) {
        const next = addReviewAgent(current, { afterNodeId: step, purpose: 'summarize-evidence' })
        current = next.blueprint
        added.push(next.agentId)
      }
      expect(added).toEqual(['review-agent', 'review-agent-2', 'review-agent-3', 'review-agent-4'])
      expect(agentStepCount(current)).toBe(MAX_REVIEW_AGENTS)
      expect(validateBlueprint(current).valid).toBe(true)
      expect(reviewAgentGuidance(current)).toMatchObject({ usable: true, count: 4 })
      expect(advisoryInsertionBlocker(current, 'step-1')).toBe('limit')
      expect(() => addReviewAgent(current, { afterNodeId: 'step-1', purpose: 'summarize-evidence' })).toThrow('four review agents')
    })

    it('refuses a step that a review agent cannot follow and changes nothing', () => {
      const original = fromDocument()
      const labeled = { ...original, edges: original.edges.map(edge => edge.id === 'edge-2' ? { ...edge, label: 'Within tolerance' } : edge) }
      const branching = { ...original, edges: [...original.edges, { id: 'edge-extra', from: 'step-1', to: 'step-3' }] }
      const cases: [string, Blueprint, string][] = [
        ['a trigger', original, 'document-start'],
        ['a human review', original, 'document-approval'],
        ['an end', original, 'document-end'],
        ['a step that is not in the blueprint', original, 'step-99'],
        ['a step whose continuation is labeled', labeled, 'step-1'],
        ['a step with two continuations', branching, 'step-1'],
      ]
      for (const [name, blueprint, afterNodeId] of cases) {
        const snapshot = structuredClone(blueprint)
        expect(advisoryInsertionBlocker(blueprint, afterNodeId), name).toBe('step')
        expect(() => addReviewAgent(blueprint, { afterNodeId, purpose: 'summarize-evidence' }), name).toThrow('unconditional continuation')
        expect(blueprint, name).toEqual(snapshot)
      }
      expect(advisoryInsertionBlocker(original, 'step-1')).toBeUndefined()
    })

    it('also follows a read step, and never follows an agent step', () => {
      const original = fromDocument()
      const read = { ...original, nodes: original.nodes.map(node => node.id === 'step-1' ? { ...node, kind: 'read' as const } : node) }
      const { blueprint, agentId } = addReviewAgent(read, { afterNodeId: 'step-1', purpose: 'summarize-evidence' })
      expect(advisoryInsertionBlocker(blueprint, agentId)).toBe('step')
    })
  })

  describe('planAdvisoryInsertion', () => {
    it('refuses an identifier that a step or an edge already has', () => {
      const original = fromDocument()
      expect(() => planAdvisoryInsertion(original, { afterNodeId: 'step-1', agentId: 'step-3', edgeId: 'new-edge', purpose: 'summarize-evidence' })).toThrow('ID collision')
      expect(() => planAdvisoryInsertion(original, { afterNodeId: 'step-1', agentId: 'new-agent', edgeId: 'edge-4', purpose: 'summarize-evidence' })).toThrow('ID collision')
    })
  })
})
