import { describe, expect, it } from 'vitest'
import { recommendAgentModel } from './agent-models'
import type { Blueprint, ProcessNode } from './contracts'
import { buildBlueprintReport, orderSteps } from './report'
import { getSeedBlueprints } from './seeds'

const generatedAt = '2026-11-07T12:00:00.000Z'
const escape = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!)

/** A small valid process with a loop back from the decision, so order and escaping can be checked exactly. */
function minimal(): Blueprint {
  return {
    id: 'blueprint-report-test', name: 'Request review', domain: 'Operations', summary: 'Review each incoming request.', version: 3,
    reviewStatus: 'draft', generator: 'local-parser',
    sources: [{ id: 's1', title: 'Review policy', text: 'Requests must be complete before approval.', kind: 'policy', provenance: 'user' }],
    nodes: [
      { id: 'n-start', label: 'Request arrives', kind: 'trigger', lane: 'Requester', description: 'A request arrives.', evidenceIds: ['s1'] },
      { id: 'n-check', label: 'Check the request', kind: 'decision', lane: 'Reviewer', description: 'Decide whether it is complete.', evidenceIds: ['s1'] },
      { id: 'n-fix', label: 'Ask for fixes', kind: 'read', lane: 'Requester', description: 'The requester completes it.', evidenceIds: ['s1'] },
      { id: 'n-end', label: 'Done', kind: 'end', lane: 'Reviewer', description: 'The review is finished.', evidenceIds: ['s1'] },
    ],
    edges: [
      { id: 'e1', from: 'n-start', to: 'n-check' },
      { id: 'e2', from: 'n-check', to: 'n-end', label: 'Complete' },
      { id: 'e3', from: 'n-check', to: 'n-fix', label: 'Incomplete' },
      { id: 'e4', from: 'n-fix', to: 'n-check' },
    ],
    assumptions: ['Requests arrive by email.'],
    createdAt: '2026-11-01T00:00:00.000Z',
  }
}

function withAgent(agentModel?: ProcessNode['agentModel']): Blueprint {
  const base = minimal()
  const agent: ProcessNode = { id: 'n-agent', label: 'Summarize the request', kind: 'agent', lane: 'Reviewer', description: 'Summarize what the request asks for.', evidenceIds: ['s1'], instructions: 'Summarize the request in three sentences.', ...(agentModel ? { agentModel } : {}) }
  return { ...base, nodes: [base.nodes[0]!, agent, ...base.nodes.slice(1)], edges: [{ id: 'e0', from: 'n-start', to: 'n-agent' }, { id: 'e1', from: 'n-agent', to: 'n-check' }, ...base.edges.slice(1)] }
}

describe('blueprint report', () => {
  it.each(getSeedBlueprints().map(blueprint => [blueprint.name, blueprint] as const))('reports every step, role, source and assumption of %s', (_name, blueprint) => {
    const html = buildBlueprintReport(blueprint, { generatedAt })
    expect(html.startsWith('<!doctype html>\n<html lang="en">')).toBe(true)
    expect(html).toContain(`<h1>${escape(blueprint.name)}</h1>`)
    expect(html).toContain(`Blueprint v${blueprint.version}`)
    for (const node of blueprint.nodes) expect(html, node.id).toContain(escape(node.label))
    for (const lane of new Set(blueprint.nodes.map(node => node.lane))) expect(html, lane).toContain(`<th scope="row">${escape(lane)}</th>`)
    for (const source of blueprint.sources) expect(html, source.id).toContain(escape(source.title))
    for (const assumption of blueprint.assumptions) expect(html).toContain(escape(assumption))
    expect(html).toContain(`<dt>Steps</dt><dd>${blueprint.nodes.length}</dd>`)
    expect(html).toContain(`<dt>Sources</dt><dd>${blueprint.sources.length}</dd>`)
    expect(html).toContain(`Generated ${generatedAt} by Process Blueprint Composer`)
  })

  it('is one self-contained page with no script, no external resource and no literal color', () => {
    for (const blueprint of [...getSeedBlueprints(), withAgent()]) {
      const html = buildBlueprintReport(blueprint, { generatedAt })
      expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`)
      expect(html).not.toMatch(/<script|<link|<img|<iframe|<object|<embed|<form|@import|url\(|\son\w+\s*=/i)
      const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? ''
      expect(css).toContain('CanvasText')
      expect(css).not.toMatch(/#[0-9a-f]{3,8}(?![-\w])|\brgba?\(|\bhsla?\(|color-mix\(/i)
    }
  })

  it('escapes every piece of blueprint text', () => {
    const hostile = '<img src=x onerror="alert(1)">&"\''
    const escaped = '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&quot;&#39;'
    const base = withAgent({ mode: 'recommended', complexity: 'auto' })
    const blueprint: Blueprint = {
      ...base, id: `id ${hostile}`, name: `Name ${hostile}`, domain: `Domain ${hostile}`, summary: `Summary ${hostile}`, assumptions: [`Assumption ${hostile}`],
      sources: [{ ...base.sources[0]!, title: `Title ${hostile}`, text: `Quote ${hostile}`, url: 'https://example.com/a?q=%22%3E%3Cscript%3Ealert(1)%3C/script%3E' }],
      nodes: base.nodes.map(node => ({ ...node, label: `${node.label} ${hostile}`, lane: `${node.lane} ${hostile}`, description: `${node.description} ${hostile}` })),
      edges: base.edges.map(edge => edge.label ? { ...edge, label: `${edge.label} ${hostile}` } : edge),
    }
    const html = buildBlueprintReport(blueprint, { generatedAt })
    expect(html).not.toContain(hostile)
    expect(html).not.toMatch(/<img|<script/i)
    expect(html).not.toContain('onerror="')
    for (const place of [`<h1>Name ${escaped}</h1>`, `Summary ${escaped}`, `Domain ${escaped}`, `Assumption ${escaped}`, `Title ${escaped}`, `Quote ${escaped}`, `Request arrives ${escaped}`, `Complete ${escaped}: `, `blueprint id ${escaped} version`]) {
      expect(html, place).toContain(place)
    }
    expect(html).toContain('<a href="https://example.com/a?q=%22%3E%3Cscript%3Ealert(1)%3C/script%3E" rel="noopener noreferrer">')
  })

  it('only ever links to an https source and refuses a blueprint that carries anything else', () => {
    const base = minimal()
    const linked = { ...base, sources: [{ ...base.sources[0]!, url: 'https://example.com/policy' }] }
    expect(buildBlueprintReport(linked, { generatedAt })).toContain('<a href="https://example.com/policy" rel="noopener noreferrer">https://example.com/policy</a>')
    for (const url of ['javascript:alert(1)', 'http://example.com/policy', 'data:text/html,<p>x</p>']) {
      expect(() => buildBlueprintReport({ ...base, sources: [{ ...base.sources[0]!, url }] }, { generatedAt })).toThrow('Invalid blueprint')
    }
  })

  it('lists steps from the trigger along the flow, once each and with the end last, even when the process loops back', () => {
    const blueprint = minimal()
    const expected = ['n-start', 'n-check', 'n-fix', 'n-end']
    expect(orderSteps(blueprint).map(step => step.id)).toEqual(expected)
    expect(orderSteps({ ...blueprint, nodes: [...blueprint.nodes].reverse() }).map(step => step.id)).toEqual(expected)
    const html = buildBlueprintReport(blueprint, { generatedAt })
    expect(html).toContain('<th scope="row">1</th><td>Request arrives</td><td>Trigger</td><td>Requester</td>')
    expect(html).toContain('<th scope="row">3</th><td>Ask for fixes</td><td>Read</td>')
    expect(html).toContain('Complete: 4. Done<br>Incomplete: 3. Ask for fixes')
    expect(html).toContain('<td>2. Check the request</td></tr>')
    expect(html).toContain('End of the process')
    expect(html).toContain('<li><strong>Check the request</strong> (decision, step 2, Reviewer):')
  })

  it('says whether a person reviewed the blueprint without calling that an approval', () => {
    const draft = buildBlueprintReport(minimal(), { generatedAt })
    expect(draft).toContain('Draft')
    expect(draft).toContain('This blueprint has not been reviewed.')
    const reviewed = buildBlueprintReport({ ...minimal(), reviewStatus: 'reviewed' }, { generatedAt })
    expect(reviewed).toContain('A person recorded a review of this blueprint in the Composer. That is not business approval.')
    expect(reviewed).not.toContain('has not been reviewed')
    for (const html of [draft, reviewed]) {
      expect(html).toContain('Nothing in it has been executed, published or connected to a business system.')
      expect(html).toContain('it is not an approval, an audit or a record that any step ran')
    }
  })

  it('shows the model of each agent step, how it was chosen and any warning, and says so when there are none', () => {
    expect(buildBlueprintReport(minimal(), { generatedAt })).toContain('This blueprint has no agent review steps.')
    const recommended = withAgent()
    const agent = recommended.nodes.find(node => node.kind === 'agent')!
    const model = recommendAgentModel(recommended, agent).effectiveModel!.label
    expect(buildBlueprintReport(recommended, { generatedAt })).toContain(`<th scope="row">2 Summarize the request</th><td>${escape(model)}</td><td>Recommended starting point</td>`)
    const selected = buildBlueprintReport(withAgent({ mode: 'selected', complexity: 'high', modelId: 'claude-opus-5' }), { generatedAt })
    expect(selected).toContain('<td>Claude Opus 5</td><td>Selected by the author</td><td>high</td>')
    const retired = buildBlueprintReport(withAgent({ mode: 'selected', complexity: 'auto', modelId: 'gpt-5.5-chat' }), { generatedAt })
    expect(retired).toContain('<td>gpt-5.5-chat</td><td>Selected by the author</td>')
    expect(retired).toContain('reached its retirement date')
  })

  it('judges a model retirement as of the report time, so the same time always gives the same file', () => {
    const blueprint = withAgent({ mode: 'selected', complexity: 'auto', modelId: 'gpt-5-chat' })
    const before = buildBlueprintReport(blueprint, { generatedAt: '2026-11-07T12:00:00.000Z' })
    expect(before).toContain('<td>GPT-5 Chat</td><td>Selected by the author</td>')
    expect(before).toContain('retires on 2026-11-12')
    const after = buildBlueprintReport(blueprint, { generatedAt: '2026-11-13T00:00:00.000Z' })
    expect(after).toContain('<td>gpt-5-chat</td><td>Selected by the author</td>')
    expect(after).toContain('reached its retirement date')
    expect(buildBlueprintReport(blueprint, { generatedAt: '2026-11-07T12:00:00.000Z' })).toBe(before)
  })

  it('shortens a long source quote and keeps the same file for the same blueprint and time', () => {
    const base = minimal()
    const long = { ...base, sources: [{ ...base.sources[0]!, text: `${'a'.repeat(1200)}\n\nsecond paragraph` }] }
    const html = buildBlueprintReport(long, { generatedAt })
    expect(html).toContain(`<blockquote>${'a'.repeat(800)}...</blockquote>`)
    expect(html).not.toContain('a'.repeat(801))
    expect(html).not.toContain('second paragraph')
    expect(buildBlueprintReport(structuredClone(long), { generatedAt })).toBe(html)
    expect(buildBlueprintReport(long, { generatedAt: '2026-11-08T00:00:00.000Z' })).not.toBe(html)
  })

  it('refuses a blueprint that fails validation, as the other exports do', () => {
    const base = minimal()
    expect(() => buildBlueprintReport({ ...base, edges: base.edges.slice(0, 2) }, { generatedAt })).toThrow('Invalid blueprint')
    expect(() => buildBlueprintReport({ ...base, nodes: [] }, { generatedAt })).toThrow('Invalid blueprint')
  })
})
