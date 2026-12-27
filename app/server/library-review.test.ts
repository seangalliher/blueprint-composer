import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { reviewTree } from './library-review-tree'
import { reviewRevision } from './library-review'

function example() {
  const pack = JSON.parse(readFileSync(new URL('../../samples/collections/vendor-invoice-exceptions.blueprint.json', import.meta.url),'utf8'))
  const collection = pack.extensions['x-pbc-collection-v1']
  collection.revision = pack.revision
  const files = () => ({
    blueprint: JSON.stringify({...pack,extensions:{}}),
    collection: JSON.stringify(pack),
  })
  return {pack, collection, files}
}

it('imports a public process and matching collection with both outcomes', () => {
  const {files, pack, collection} = example()
  const baseline = files()
  reviewRevision(baseline)
  reviewRevision(baseline,baseline)
  collection.assets.workflow.reviewer = 'Independent controller'
  expect(() => reviewRevision(files(),baseline)).toThrow(/revision/)
  collection.revision = ++pack.revision
  reviewRevision(files(),baseline)
  pack.sources[0].owner = 'New contributor'
  pack.processes[0].sourceOwner = 'New contributor'
  expect(() => reviewRevision(files(),baseline)).toThrow(/credit/)
})

it('rejects mismatched packages, dropped collections, private content and incorrect examples', () => {
  const {files, pack, collection} = example()
  const baseline = files()
  expect(() => reviewRevision({blueprint:baseline.blueprint},baseline)).toThrow(/collection/)
  expect(() => reviewRevision({blueprint:baseline.blueprint.replace('"revision":2','"revision":2,"revision":2')})).toThrow(/Import/)
  collection.cases[0].expected = 'match'
  expect(() => reviewRevision(files())).toThrow(/synthetic/)
  collection.cases[0].expected = 'investigate'
  pack.blueprints[0].summary = 'A different summary'
  expect(() => reviewRevision({...baseline,collection:files().collection})).toThrow(/aligned/)
  pack.blueprints[0].summary = 'password=synthetic-private-value'
  expect(() => reviewRevision(files())).toThrow(/^Import failed/)
})

it('rejects a shortcut to a draft even when the approval node survives', () => {
  const {files, pack, collection} = example()
  const baseline = files()
  collection.revision = ++pack.revision
  const graph = pack.blueprints[0]
  graph.edges.find((e:{id:string}) => e.id === 'invoice-ready-to-invoice-stop').to = 'invoice-draft'
  expect(() => reviewRevision(files(),baseline)).toThrow(/Import failed/)
  // A second approval satisfies the ordinary importer but skips the named controller.
  graph.nodes.push({...graph.nodes.find((n:{kind:string}) => n.kind === 'approval'),id:'alternate'})
  graph.edges.find((e:{id:string}) => e.id === 'invoice-ready-to-invoice-stop').to = 'alternate'
  graph.edges.push({id:'alternate-yes',from:'alternate',to:'invoice-draft',label:'Yes'},
    {id:'alternate-no',from:'alternate',to:'invoice-stop',label:'No'})
  expect(() => reviewRevision(files(),baseline)).toThrow(/approved review/)
  expect(() => reviewRevision({blueprint:files().blueprint},{blueprint:baseline.blueprint})).toThrow(/gates/)
})

it('rejects rerouting a rejection into the same action as approval', () => {
  const {files,pack} = example()
  const graph = pack.blueprints[0]
  graph.edges.find((e:{id:string}) => e.id === 'invoice-approval-to-invoice-stop').to = 'invoice-draft'
  graph.edges.find((e:{id:string}) => e.id === 'invoice-approval-to-invoice-draft').to = 'invoice-stop'
  expect(() => reviewRevision(files())).toThrow(/approved review/)
})

it('checks hub download paths, listings, encoding and required licenses before publication', () => {
  const base = example().files().blueprint
  function inspect(overrides: Record<string,string | undefined>) {
    const blobs = new Map<string,Buffer>()
    let tree = ''
    for (const [path,value] of Object.entries({
      LICENSE:'Example', 'LICENSE-CODE':'Example', 'invoice/blueprint.json':base,
      'invoice/first/SKILL.md':'Test', 'invoice/listing.json':'{"title":"Review"}',
      ...overrides,
    })) {
      if (value === undefined) continue
      const oid = String(blobs.size).padStart(40,'0')
      blobs.set(oid,Buffer.from(value))
      tree += '100644 blob ' + oid + '\t' + path + '\0'
    }
    return reviewTree(Buffer.from(tree),oid => blobs.get(oid)!)
  }
  expect(inspect({}).get('invoice')?.blueprint).toBe(base)
  expect(inspect({'another/blueprint.json':base,'another/first/SKILL.md':'Test'}).size).toBe(2)
  expect(() => inspect({'invoice/second/SKILL.md':'Test'})).toThrow(/one skill/)
  expect(() => inspect({'LICENSE-CODE':undefined})).toThrow(/LICENSE-CODE/)
  expect(() => inspect({LICENSE:'  '})).toThrow(/license/)
  expect(() => inspect({'invoice/blueprint.json':'\ufeff'+base})).toThrow(/byte order/)
  for (const listing of ['null','[]','{"title":"  "}','{"summary":12}'])
    expect(() => inspect({'invoice/listing.json':listing})).toThrow(/listing/)
})
