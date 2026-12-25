import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CorePlan } from '../components/CorePlan'
import { ImplementationReview } from '../components/ImplementationReview'
import { assess, packs, type Design } from './company-design'
import { emptyFoundation } from './core-foundation'
import { setupPlan } from './setup-plan'
import { initialProcessCatalog } from './process-catalog'
import { getSeedBlueprints } from './seeds'

it('separates ERP target from saved workflow links and local revisions', () => {
  const env = crypto.randomUUID()
  const other = crypto.randomUUID()
  const company = { id: 'a', name: 'Sample', version: 1, entity: 'A' }
  const b = getSeedBlueprints().find((x) => x.id === 'invoice-exception-triage')!
  const source = initialProcessCatalog([b])[0]
  const local = { ...b, id: 'local', version: 2 }
  const p = { ...source, id: 'adopted', blueprintId: local.id }
  p.workflows = [env, other].map((id, i) => ({
    url: 'https://copilotstudio.microsoft.com/environments/' + id + '/flows/' + crypto.randomUUID(),
    lifecycle: 'published',
    verification: 'user-linked',
    name: 'Review',
    blueprintVersion: i + 1,
    linkedAt: '2026-01-02T00:00:00Z',
    serviceRevision: 'revision-' + i,
  }))
  const draft: Design = {
    ...packs.Acquisition,
    pack: 'Acquisition',
    environment: 'Dynamics 365',
    core: { ...emptyFoundation('A'), environmentId: env },
    owner: 'Owner',
    country: 'US',
    currency: 'USD',
    calendar: 'FY',
    ledger: 'Plan',
  }
  const directory = {
    companies: [company],
    adoptions: [
      {
        companyId: 'a',
        sourceId: source.id,
        sourceVersion: 1,
        processId: p.id,
        blueprintId: local.id,
        baseId: b.id,
        baseVersion: b.version,
        reviewer: 'Control',
        today: 'Manual',
        changes: 'Check',
      },
    ],
  }
  const [process] = assess('a', draft, directory, [source, p], [b, local]).processes
  const render = (d: Design) =>
    renderToStaticMarkup(
      createElement(ImplementationReview, {
        process,
        change: () => {},
        draft: d,
        plan: setupPlan('A', d),
        open: () => {},
      }),
    )
  const link = {
    process: process.id, blueprint: local.id, revision: local.version,
    step: local.nodes[0].id, label: local.nodes[0].label,
    setting: 'procurement' as const, reason: 'Check buying limits before review',
  }
  const mapped = render({ ...draft, requirements: [link] })
  expect(mapped).toContain(link.reason)
  expect(mapped).toContain('Depends on Operating unit, Account structures')
  expect(render({ ...draft, requirements: [{ ...link, revision: 1 }] })).not.toContain(link.reason)
  const html = render(draft)
  expect(html.match(/Different from the planned ERP environment/g)).toHaveLength(1)
  expect(html).toContain('Version differs')
  expect(html).toContain('revision-1')
  expect(html).toContain('Saved links only')
  expect(render({ ...draft, environment: 'Independent', core: undefined })).not.toContain(
    'planned ERP',
  )
})

it('traces a quality hold to the core plan and retires the link when the blueprint changes', () => {
  const b = getSeedBlueprints().find(x => x.id === 'quality-hold-recovery')!
  const source = initialProcessCatalog([b])[0]
  const p = { ...source, id: 'quality-local', blueprintId: 'quality-copy' }
  const company = { id: 'a', name: 'Factory', version: 1, entity: 'A' }
  const directory = {
    companies: [company],
    adoptions: [{
      companyId: company.id, sourceId: source.id, sourceVersion: source.version,
      processId: p.id, blueprintId: p.blueprintId, baseId: b.id, baseVersion: b.version,
      reviewer: 'Quality lead', today: 'Manual', changes: 'Assign operating unit',
    }],
  }
  const step = b.nodes[0]
  const draft: Design = {
    ...packs.Acquisition, pack: 'Acquisition', environment: 'Dynamics 365',
    owner: 'Ops', country: 'US', currency: 'USD', ledger: 'Chart', calendar: 'FY',
    requirements: [{
      process: p.id, blueprint: p.blueprintId, revision: 1, step: step.id, label: step.label,
      setting: 'organization', reason: 'Identify the responsible factory',
    }],
  }
  function render(version: number) {
    const current = assess('a', draft, directory, [source, p], [b, { ...b, id: p.blueprintId, version }])
    return renderToStaticMarkup(createElement(CorePlan, {
      view: { current, duplicate: false, fingerprint: 'test', history: [], observations: {} },
      dirty: false, draft, configure: () => {}, inspect: () => {}, change: () => {},
    }))
  }
  const mapped = render(1)
  expect(mapped).toContain('Linked steps · 1')
  expect(mapped).toContain('Indirect requirements · 1')
  expect(mapped).toContain('Country → Operating unit')
  expect(mapped).toContain('Legal entity code → Operating unit')
  expect(mapped).toContain(p.name + ' · ' + step.label + ' · Identify the responsible factory')
  expect(mapped).not.toContain('Suggested invoice dependencies')
  const changed = render(2)
  expect(changed).not.toContain('Linked steps')
  expect(changed).not.toContain('Indirect requirements')
  expect(changed).toContain('Remove old link')
  expect(changed).toContain('Identify the responsible factory')
})
