import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ObjectTree } from '../components/ObjectTree'
import { it, expect } from 'vitest'
import { indexObjects, type TreeEntry } from './object-tree'
import { getSeedBlueprints } from './seeds'
import { invoiceCollection } from './collections'
import { initialProcessCatalog } from './process-catalog'

const b = getSeedBlueprints().find((x) => x.id === 'invoice-exception-triage')!
const p = initialProcessCatalog([b])[0]
const collection = invoiceCollection()
const env = '11111111-1111-4111-8111-111111111111'
const workflow = '22222222-2222-4222-8222-222222222222'
function entry(
  id: string,
  companyId: string,
  blueprint = b,
  environment = env,
): TreeEntry {
  return {
    name: companyId,
    companyId,
    valid: false,
    b: blueprint,
    collection,
    links: [
      {
        type: 'Agent',
        asset: collection.assets.agent,
        step: collection.assets.agent.agentStep,
      },
    ],
    p: {
      ...p,
      id,
      blueprintId: blueprint.id,
      workflows: [
        {
          name: 'Review',
          url:
            'https://copilotstudio.microsoft.com/environments/' +
            environment +
            '/flows/' +
            workflow,
          blueprintVersion: 1,
          lifecycle: 'draft',
          verification: 'user-linked',
          linkedAt: '2026-01-01T00:00:00Z',
        },
      ],
    },
  }
}
it('links shared objects within scope without combining separate designs or equal labels', () => {
  const entries = [
    entry('p1', 'a'),
    entry('p2', 'a'),
    entry('p3', 'a', { ...b, id: 'copy' }, crypto.randomUUID()),
    entry('p4', 'a', { ...b, version: b.version + 1 }),
    entry('secret', 'b'),
  ]
  const { objects, processes } = indexObjects(entries, 'a')
  const all = [...objects.values()]
  expect(processes.has('secret')).toBe(false)
  expect(JSON.stringify(all)).not.toContain('"secret"')
  expect(
    all.filter((x) => x.kind === 'Agent').map((x) => x.uses.length),
  ).toEqual([2, 1, 1])
  expect(
    all.filter((x) => x.kind === 'Linked workflow').map((x) => x.uses.length),
  ).toEqual([3, 1])
  expect(all.filter((x) => x.kind === 'Process owner')).toHaveLength(4)
  expect(processes.get('p1')?.find((o) => o.kind === 'Agent')).toBe(
    processes.get('p2')?.find((o) => o.kind === 'Agent'),
  )
})
it('retains an unavailable step as a broken reference', () => {
  const a = entry('p1', 'a')
  a.links[0].step = 'missing'
  const { objects } = indexObjects([a], 'a')
  expect(
    [...objects.values()].find((o) => o.kind === 'Agent')?.uses[0].missing,
  ).toBe(true)
})

it('keeps a broad search compact and a focused result connected to its full company scope', () => {
  const entries = Array.from({ length: 2000 }, (_, i) => {
    const e = entry('p' + i, i < 1000 ? 'a' : 'b')
    e.p.businessArea = 'Area ' + (i % 20)
    e.p.name = 'Invoice ' + i
    return e
  })
  const render = (matches: TreeEntry[]) =>
    renderToStaticMarkup(
      createElement(ObjectTree, {
        company: 'a',
        entries,
        matches,
        term: 'Invoice',
        select: () => {},
        inspect: () => {},
        workflows: () => {},
      }),
    )
  const all = render(entries)
  expect(all.match(/<summary>/g)).toHaveLength(20)
  expect(all).toContain('Area 19 · 50')
  expect(all).not.toContain('Show process details')
  const single = render([entries[975]])
  expect(single).toContain('Invoice 975')
  expect(single).toContain('Used by 1000')
  expect(single).not.toContain('Used by 2000')
  const area = render(entries.filter((e) => e.p.businessArea === 'Area 0'))
  expect(area).toContain('Invoice 980')
  expect(area).not.toContain('Show process details')
})
