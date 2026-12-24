import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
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
        draft: d,
        plan: setupPlan('A', d),
        open: () => {},
      }),
    )
  const html = render(draft)
  expect(html.match(/Different from the planned ERP environment/g)).toHaveLength(1)
  expect(html).toContain('Version differs')
  expect(html).toContain('revision-1')
  expect(html).toContain('Saved links only')
  expect(render({ ...draft, environment: 'Independent', core: undefined })).not.toContain(
    'planned ERP',
  )
})
