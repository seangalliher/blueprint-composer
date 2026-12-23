import { collectionKey, type Collection } from './collections'
import type { ProcessPack } from './process-packs'

export const libraryUrl = 'https://github.com/seangalliher/process-blueprints'
export const cc = 'CC-BY-4.0 https://creativecommons.org/licenses/by/4.0/'
export const invoiceBasis = cc + ' · ' + libraryUrl + '/tree/main/vendor-invoice-exceptions'
const legacyInvoice = 'sha256:02fa107ed48c51ef792fa2da16b7a387e07eee77607ed898121d3e6ac2ee6399'

export interface Credit {
  title:string
  author:string
  version:string
  license:string
  changes:string
  contentHash:string
  parent?:string
}
export interface Origin {
  credits:Credit[]
  hash:string
  collection?:Collection
  restricted:boolean
}

export function originFor(pack:ProcessPack, hash=''):Origin {
  if (pack.sources.some(s=>s.classification!=='public') || pack.blueprints.length!==1 || Object.keys(pack.extensions).some(k=>k!==collectionKey))
    return { hash, credits:[], restricted:true }
  const credits = pack.sources.map(s=>{
    const ref = pack.references.find(r=>r.sourceId===s.id && r.kind==='revision')
    const parent = ref?.locator.match(/^parents\/([a-f0-9]{64})$/)?.[1]
    const legacy = hash===legacyInvoice
    return {
      title:legacy ? 'Invoice exception triage' : s.artifactId,
      author:legacy ? 'Sean Galliher' : s.owner==='Process owner' ? 'Uncredited' : s.owner,
      version:s.revision, contentHash:s.contentHash,
      license:legacy ? 'Apache-2.0 · '+libraryUrl+'/tree/18983b2' : s.rights.basis,
      changes:ref?.revision ?? 'Original source',
      ...(parent ? { parent:'sha256:'+parent } : {}),
    }
  })
  return { hash, credits, restricted:false, ...(pack.extensions[collectionKey] ? {collection:pack.extensions[collectionKey]} : {}) }
}
