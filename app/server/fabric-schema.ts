import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {businessVocabulary,type Vocabulary} from '../src/domain/business-vocabulary.js'
import {canonicalJson,decodeProcessPack,portableHash} from '../src/domain/process-packs.js'

const namespace='https://github.com/seangalliher/blueprint-composer/ontology/v1#'
const summit='sha256:f78bf1bc9c17787d215162d881a134c7e85e7eda0ee98c89d5598dd0023fd7a9'
const collection='sha256:6686fb74a50916b5bc8b531464a56f91dfa821e0a8f95315f634ada4fb6cbc7e'
type Kind=Vocabulary['objects'][number]['kind']
const names:Record<Kind,string>={
  company:'Company',area:'BusinessArea',room:'FunctionalGroup',process:'BusinessProcess',step:'ProcessStep',
  workflow:'Workflow',agent:'Agent',app:'Application',skill:'Skill',businessSkill:'BusinessSkill',
  role:'BusinessRole',core:'CoreRequirement',connector:'Connector',control:'Control',outcome:'Outcome',
}
const verbs={contains:'Contains',uses:'Uses',requires:'Requires',optional:'OptionallyUses',
  approves:'Approves',guards:'Guards',measures:'Measures'} as const

// No instance names, free-text field values or executable expressions enter the schema.
async function bundle(text:string,pack:string){
  const view=await businessVocabulary(text,[decodeProcessPack(pack)])
  if(view.origin.digest!==summit || view.designs.length!==1 || view.designs[0].digest!==collection)
    throw Error('Only the reviewed Summit Pumps reference sources are supported.')
  const byId=new Map(view.objects.map(o=>[o.id,o.kind]))
  const types=view.kinds.map(({kind})=>({kind,id:names[kind]}))
  const properties=types.map(({id})=>({id:id+'Name',field:'name',domain:id,range:'string'}))
  const pairs=new Map<string,{id:string;relation:string;domain:string;range:string}>()
  function add(from:string,type:keyof typeof verbs,to:string){
    const domain=names[byId.get(from)!],range=names[byId.get(to)!]
    const id=domain+verbs[type]+range
    pairs.set(id,{id,relation:type,domain,range})
  }
  for(const r of view.containment)add(r.parent,'contains',r.child)
  for(const r of view.relations)add(r.from,r.type,r.to)
  const relationships=[...pairs.values()]
  const ids=[...types,...properties,...relationships].map(item=>item.id.toLowerCase())
  if(new Set(ids).size!==ids.length)throw Error('Ambiguous schema identifiers.')
  const mapping={
    format:'composer.fabric-mapping/v1',namespace,origin:view.origin,collection,
    attribution:{author:view.author,license:view.license,changes:'Schema projection of Summit Pumps',
      source:'https://github.com/seangalliher/blueprint-composer/tree/2ab6976/samples/company-models'},
    types,properties,relationships,
  }
  const report={
    format:'composer.fabric-review/v1',target:'Microsoft Fabric IQ Ontology preview',
    documentation:'https://learn.microsoft.com/en-us/fabric/iq/ontology/how-to-import-export',
    documentationRevision:'2026-11-09',serviceTested:false,
    expected:{entityTypes:types.length,properties:properties.length,relationships:relationships.length},
    transformations:[
      'One string name property per type. No values.',
      'Containment becomes a directed relationship. No inheritance.',
      'Each distinct source type, predicate and target type has its own relationship.',
    ],
    omissions:[
      'Instance data, aliases, private bindings, credentials and observed results.',
      'Other allowed type pairs absent from this reference design.',
      'Cardinality, approval authority, policy enforcement and control logic.',
      'Workflow order, conditions, instructions, connections and execution.',
      'Calculated measures, units, targets, baselines and financial impact.',
    ],
    checks:['Compare all names, property ranges and relationship endpoints with the mapping.',
      'Record automatic fixes and unsupported items before closing the import summary.'],
  }
  const ttl=[
    '@prefix c: <'+namespace+'> .',
    '@prefix owl: <http://www.w3.org/2002/07/owl#> .',
    '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .',
    '@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .','',
    ...types.map(t=>'c:'+t.id+' a owl:Class ; rdfs:label "'+t.id+'" .'),'',
    ...properties.map(p=>'c:'+p.id+' a owl:DatatypeProperty ; rdfs:label "'+p.id+'" ; rdfs:domain c:'+p.domain+' ; rdfs:range xsd:string .'),'',
    ...relationships.map(r=>'c:'+r.id+' a owl:ObjectProperty ; rdfs:label "'+r.id+'" ; rdfs:domain c:'+r.domain+' ; rdfs:range c:'+r.range+' .'),'',
  ].join('\n')
  const files={'schema.ttl':ttl,'mapping.json':JSON.stringify(mapping,null,2)+'\n','compatibility.json':JSON.stringify(report,null,2)+'\n'}
  const digest=await portableHash(canonicalJson(files))
  return {mapping,report,digest,files}
}

export async function reviewFabric(text:string,pack:string){
  const {mapping,report,digest}=await bundle(text,pack)
  return {mapping,report,digest}
}

export async function exportFabric(text:string,pack:string,approval:string,directory:string){
  const {files,digest}=await bundle(text,pack)
  if(approval!==digest)throw Error('Review the current schema and omissions before exporting.')
  mkdirSync(directory)
  for(const [name,value] of Object.entries(files))writeFileSync(join(directory,name),value,{flag:'wx',encoding:'utf8'})
  return digest
}
