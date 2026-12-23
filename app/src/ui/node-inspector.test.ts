import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NodeInspector } from '../components/NodeInspector'
import { agentModelCatalog } from '../domain/agent-models'
import { parseRequirementDocument } from '../domain/blueprint'
import type { AgentModelSelection, Blueprint } from '../domain/contracts'
import { addReviewAgent } from '../domain/review-agents'
import { getSeedBlueprints } from '../domain/seeds'

function inspect(agentModel?: AgentModelSelection): string {
  const blueprint = getSeedBlueprints()[0]!
  const agent = blueprint.nodes.find(step => step.kind === 'agent')!
  if (agentModel) agent.agentModel = agentModel
  return renderToStaticMarkup(createElement(NodeInspector, { blueprint, node: agent, onApply: () => true, onSource: () => {}, disabled: false }))
}

function option(html: string, value: string) {
  const match = new RegExp(`<option([^>]*)value="${value.replace(/\./g, '\\.')}"([^>]*)>([^<]*)</option>`).exec(html)
  if (!match) throw new Error(`No model option for ${value}.`)
  const attributes = `${match[1]}${match[2]}`
  return { text: match[3]!, disabled: /\bdisabled=""/.test(attributes), selected: /\bselected=""/.test(attributes) }
}

describe('agent model selector lifecycle', () => {
  afterEach(() => { vi.useRealTimers() })

  it('appends each lifecycle to its option and disables retired models that are not the current choice', () => {
    vi.setSystemTime(new Date('2026-11-04T12:00:00Z'))
    const html = inspect()
    expect(option(html, 'gpt-5-chat').text).toBe('GPT-5 Chat (Retiring 2026-11-12)')
    expect(option(html, 'gpt-5.6-sol').text).toBe('GPT-5.6 Sol (Retiring 2026-11-12)')
    expect(option(html, 'gpt-5.5-chat').text).toBe('GPT-5.5 Chat (Retired 2026-10-31)')
    expect(option(html, 'mistral-medium-3.5').text).toBe('Mistral Medium 3.5 (Experimental)')
    expect(option(html, 'claude-opus-5').text).toBe('Claude Opus 5')
    for (const model of agentModelCatalog.models) expect(option(html, model.id).disabled).toBe(model.id === 'gpt-5.5-chat')
  })

  it('keeps a retired model selectable while it is the saved choice and still lists an unknown saved id', () => {
    vi.setSystemTime(new Date('2026-11-04T12:00:00Z'))
    expect(option(inspect({ mode: 'selected', complexity: 'auto', modelId: 'gpt-5.5-chat' }), 'gpt-5.5-chat')).toMatchObject({ disabled: false, selected: true })
    expect(option(inspect({ mode: 'selected', complexity: 'auto', modelId: 'retired-model-9' }), 'retired-model-9').text).toBe('retired-model-9 (not in catalog)')
  })

  it('disables a model from its retirement date onward', () => {
    vi.setSystemTime(new Date('2026-11-11T23:59:59Z'))
    expect(option(inspect(), 'gpt-5-chat')).toMatchObject({ text: 'GPT-5 Chat (Retiring 2026-11-12)', disabled: false })
    vi.setSystemTime(new Date('2026-11-12T00:00:00Z'))
    expect(option(inspect(), 'gpt-5-chat')).toMatchObject({ text: 'GPT-5 Chat (Retired 2026-11-12)', disabled: true })
  })
})

describe('adding a review agent from the step inspector (#120)', () => {
  const fromDocument = () => parseRequirementDocument('Invoice exceptions', [1, 2, 3, 4, 5].map(number => `${number}. AP Clerk completes check ${number}`).join('\n'))
  const render = (blueprint: Blueprint, nodeId: string, props: { disabled?: boolean; handler?: boolean } = {}) => renderToStaticMarkup(createElement(NodeInspector, {
    blueprint, node: blueprint.nodes.find(step => step.id === nodeId)!, onApply: () => true, onSource: () => {}, disabled: props.disabled ?? false,
    ...(props.handler === false ? {} : { onAddReviewAgent: () => true }),
  }))
  const button = 'Add a review agent after this step'

  it('offers a review agent after a rule step, and says what it does and what it does not', () => {
    const html = render(fromDocument(), 'step-1')
    expect(html).toContain('<h4 id="review-agent-title">Add a review agent</h4>')
    expect(html).toContain('It takes no action, and no other step changes.')
    expect(html).toContain(button)
    expect(html).toContain('Summarize permitted evidence')
    expect(html).toContain('Explain declared exception paths')
    expect(html).not.toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>(?:(?!</button>).)*${button}`, 's'))
  })

  it('offers nothing after a trigger, a human review, an end or an agent step, and nothing without a handler', () => {
    for (const id of ['document-start', 'document-approval', 'document-end']) expect(render(fromDocument(), id), id).not.toContain('Add a review agent')
    expect(render(fromDocument(), 'step-1', { handler: false })).not.toContain('Add a review agent')
    const { blueprint, agentId } = addReviewAgent(fromDocument(), { afterNodeId: 'step-1', purpose: 'summarize-evidence' })
    expect(render(blueprint, agentId)).not.toContain('Add a review agent')
  })

  it('disables the choice while the blueprint cannot be edited', () => {
    expect(render(fromDocument(), 'step-1', { disabled: true })).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>(?:(?!</button>).)*${button}`, 's'))
  })

  it('says that a draft holds no more when the blueprint has four agent steps, and offers no button', () => {
    let blueprint = fromDocument()
    for (const step of ['step-1', 'step-2', 'step-3', 'step-4']) blueprint = addReviewAgent(blueprint, { afterNodeId: step, purpose: 'explain-exceptions' }).blueprint
    const html = render(blueprint, 'step-5')
    expect(html).toContain('This blueprint has four agent steps already, the most that a draft holds.')
    expect(html).not.toContain(button)
  })
})
