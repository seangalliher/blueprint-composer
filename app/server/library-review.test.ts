import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { receiptProposal } from '../src/domain/receipt-pattern'
import { preserveCompanies, reviewTree } from './library-review-tree'
import { libraryReviewer, reviewRevision } from './library-review'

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

it('accepts the Composer receipt proposal as a new design and blocks an approval shortcut', async()=>{
  const raw=readFileSync(new URL('../../samples/company-models/invoice-collection-r2.json',import.meta.url),'utf8')
  const {file,blueprint}=await receiptProposal(raw)
  reviewRevision({blueprint,collection:file})
  const pack=JSON.parse(file)
  const pair=()=>({blueprint:JSON.stringify({...pack,extensions:{}}),collection:JSON.stringify(pack)})
  reviewRevision(pair())
  const graph=pack.blueprints[0]
  const action=graph.nodes.find((n:{kind:string})=>n.kind==='action')
  graph.edges.push({id:'skip-review',from:'early-gate',to:action.id,label:'Skip'})
  expect(()=>reviewRevision(pair())).toThrow()
})

it('checks new receipt variants against the published bytes and inherited approvals',async()=>{
  const raw=readFileSync(new URL('../../samples/company-models/invoice-collection-r2.json',import.meta.url),'utf8')
  const original=JSON.parse(raw)
  const base={blueprint:JSON.stringify({...original,extensions:{}}),collection:raw}
  const previous=new Map([['invoice',base]])
  const {file,blueprint}=await receiptProposal(raw)
  const variant={blueprint,collection:file}
  const review=libraryReviewer(previous)
  review('invoice',base)
  review('early',variant)
  expect(()=>review('another',variant)).toThrow(/distinct pack/)
  expect(()=>libraryReviewer(new Map())('early',variant)).toThrow(/exact parent/)
  expect(()=>libraryReviewer(new Map([['invoice',{...base,collection:raw+' '}]]))('early',variant)).toThrow(/exact parent/)

  const pack=JSON.parse(file)
  const pair=()=>({blueprint:JSON.stringify({...pack,extensions:{}}),collection:JSON.stringify(pack)})
  const check=()=>libraryReviewer(previous)('early',pair())
  const locator=pack.references[0].locator
  pack.references[0].locator='blueprint.json'
  expect(check).toThrow(/published parent/)
  pack.references[0].locator='parents/'+createHash('sha256').update(base.blueprint).digest('hex')
  expect(check).toThrow(/full collection/)
  pack.references[0].locator=locator
  pack.sources[1].contentHash='sha256:'+'1'.repeat(64)
  expect(check).toThrow(/credits/)
  pack.sources[1].contentHash=original.sources[0].contentHash
  pack.references[1].revision='Unverified edit'
  expect(check).toThrow(/credits/)
  expect(()=>libraryReviewer(previous)('early',{...pair(),collection:file})).toThrow(/credits aligned/)
  pack.references[1].revision=original.references[0].revision
  check()
  const graph=pack.blueprints[0]
  const target=graph.edges.find((edge:{label:string})=>edge.label==='Rejected or timed out')
  const stop=graph.nodes.find((node:{id:string})=>node.id===target.to)
  graph.nodes.push({...stop,id:'replacement-stop'})
  target.to='replacement-stop'
  expect(check).toThrow(/decision routes/)
})

it('retains the credited parent when its source folder advances separately',async()=>{
  const raw=readFileSync(new URL('../../samples/company-models/invoice-collection-r2.json',import.meta.url),'utf8')
  const {file,blueprint}=await receiptProposal(raw)
  const base={blueprint,collection:file}
  const previous=new Map([['early',base]])
  const pack=JSON.parse(file)
  pack.extensions['x-pbc-collection-v1'].revision=++pack.revision
  const check=()=>libraryReviewer(previous)('early',{blueprint:JSON.stringify({...pack,extensions:{}}),collection:JSON.stringify(pack)})
  check()
  pack.references[0].locator='parents/'+'2'.repeat(64)
  expect(check).toThrow(/published parent/)
})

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
  const path='company-models/summit-pumps.blueprint.json'
  const sample=readFileSync(new URL('../../samples/company-models/summit-pumps.blueprint.json',import.meta.url),'utf8')
  const published=inspect({[path]:sample})
  expect(published.companies.has(path)).toBe(true)
  expect(published.designs.size).toBe(1)
  expect(()=>preserveCompanies(published.companies,inspect({}).companies)).toThrow(/Preserve/)
  expect(()=>inspect({[path]:sample+' '})).toThrow(/unchanged/)
  expect(()=>inspect({[path]:sample.replace('Summit Pumps','Private company')})).toThrow(/unchanged/)
  expect(()=>inspect({'company-models/another.blueprint.json':sample})).toThrow(/Unreviewed/)
  expect(()=>inspect({'company-models/blueprint.json':base})).toThrow(/Unreviewed/)
  const history = '# Blueprint library history\n\n## invoice\n\nDescribe this change for users.\n'
  const reviewed = inspect({'CHANGELOG.md':history})
  expect(reviewed.history).toBe(history)
  expect(reviewed.downloads.has('CHANGELOG.md')).toBe(false)
  expect(reviewed.downloads.get('invoice/first/SKILL.md')).toMatch(/^[a-f0-9]{64}$/)
  for(const invalid of [history.replaceAll('\n','\r\n'),'\ufeff'+history,'Unknown\n'])
    expect(()=>inspect({'CHANGELOG.md':invalid})).toThrow(/changelog/)
  expect(()=>inspect({'CHANGELOG.md':history+'Send to private@example.com\n'})).toThrow(/private/)
  expect(inspect({}).designs.get('invoice')?.blueprint).toBe(base)
  expect(inspect({'another/blueprint.json':base,'another/first/SKILL.md':'Test'}).designs.size).toBe(2)
  expect(() => inspect({'invoice/second/SKILL.md':'Test'})).toThrow(/one skill/)
  expect(() => inspect({'LICENSE-CODE':undefined})).toThrow(/LICENSE-CODE/)
  expect(() => inspect({LICENSE:'  '})).toThrow(/license/)
  expect(() => inspect({'invoice/blueprint.json':'\ufeff'+base})).toThrow(/byte order/)
  for (const listing of ['null','[]','{"title":"  "}','{"summary":12}'])
    expect(() => inspect({'invoice/listing.json':listing})).toThrow(/listing/)
})
