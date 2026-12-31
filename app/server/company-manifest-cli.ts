import {readFileSync,statSync} from 'node:fs'
import {draftModel,modelInputs,openManifest,resolveObject} from '../src/domain/company-manifest.js'
import {businessVocabulary} from '../src/domain/business-vocabulary.js'
import {canonicalJson,PACK_LIMITS} from '../src/domain/process-packs.js'

async function inspect(){
  const vocabulary=process.argv[2]==='--vocabulary'
  const [file,...inputs]=process.argv.slice(vocabulary?3:2)
  if(!file || !inputs.length || inputs.length>50)throw Error()
  let total=0
  const read=(path:string)=>{
    const stat=statSync(path)
    total+=stat.size
    if(!stat.isFile() || stat.size>PACK_LIMITS.bytes || total>PACK_LIMITS.bytes*5)throw Error()
    return readFileSync(path,'utf8')
  }
  const text=read(file),packs=inputs.flatMap(path=>modelInputs(read(path)))
  if(vocabulary){
    console.log(canonicalJson(await businessVocabulary(text,packs)))
    return
  }
  const opened=await openManifest(text,packs)
  const {model,digest}=opened
  console.log(model.source,'revision',model.revision,digest)
  console.log(model.objects.length,'objects,',model.relations.length,'relationships,',opened.sources.length,'collections')
  for(const {code} of model.routes){
    const found=resolveObject([opened],model.source,model.revision,code)
    console.log(code,found.status==='found'?found.object.id:found.status)
  }
  const {drafts}=await draftModel(opened,crypto.randomUUID(),crypto.randomUUID(),'Disposable preview','Local reviewer')
  console.log(drafts.length,'drafts checked in memory. No workspace writes.')
  console.log('Design only. Review licensing and private information before sharing.')
}
inspect().catch(()=>{
  console.error('Cannot resolve model. Check the manifest, permissions, relationships and exact public collection files.')
  process.exitCode=1
})
