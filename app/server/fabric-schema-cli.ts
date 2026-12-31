import {readFileSync} from 'node:fs'
import {reviewFabric,exportFabric} from './fabric-schema.js'

async function main(){
  const args=process.argv.slice(2)
  const [mode,approval,folder]=args
  const read=(file:string)=>readFileSync(new URL('../../samples/company-models/'+file+'.json',import.meta.url),'utf8')
  const text=read('summit-pumps'),pack=read('invoice-collection-r2')
  if(mode==='review' && args.length===1)console.log(JSON.stringify(await reviewFabric(text,pack),null,2))
  else if(mode==='export' && args.length===3 && folder)
    console.log('Wrote three schema files. Review digest',await exportFabric(text,pack,approval,folder))
  else throw Error('Choose review or export <review digest> <new folder>.')
}
main().catch(()=>{
  console.error('Review the original Summit Pumps files first. Export requires the matching digest and a new folder. Discard any incomplete output.')
  process.exitCode=1
})
