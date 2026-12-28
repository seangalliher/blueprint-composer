import {readFileSync,writeFileSync} from 'node:fs'
import {parseBoundedJson,portableHash} from '../src/domain/process-packs.js'
import {encodeExample,readExample} from '../src/domain/company-example.js'

const read=(name:string)=>parseBoundedJson(readFileSync('../samples/company-models/'+name+'.json','utf8'))
const [mode,path]=process.argv.slice(2)
if(!path||!['build','check'].includes(mode))throw Error('Specify build or check and a JSON path')
if(mode==='build'){
  const payload={manifest:read('summit-pumps'),scenario:read('summit-scenario'),collection:read('invoice-collection-r2')}
  writeFileSync(path,await encodeExample(payload,null,'summit'),{flag:'wx'})
}
const bytes=readFileSync(path)
const model=await readExample(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
console.log('File',await portableHash(bytes))
console.log('Payload',model.digest)
console.log('Reference model',model.source.digest)
console.log('Collection',model.source.sources[0].hash)
