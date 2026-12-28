import { createHash } from 'node:crypto'
import { TextDecoder } from 'node:util'
import { assertPortableContent, parseBoundedJson, portableTextIssue, PACK_LIMITS } from '../src/domain/process-packs.js'
import { ReviewError, type LibraryFiles } from './library-review.js'

// The reference package is reviewed as a whole, including the selected object.
// A private customization must never qualify just because the source was public.
const summit='company-models/summit-pumps.blueprint.json'
const summitDigest='e3305a82eeb33c75562c3ebdbd08ee5364cb4bc4d86a91668ba30b984e3e6572'
export function reviewTree(tree: Buffer, blob: (oid: string) => Buffer) {
  const companies=new Set<string>()
  const downloads = new Map<string, string>()
  let history: string | undefined
  const groups = new Map<string,Partial<LibraryFiles>>()
  const decoder = new TextDecoder('utf-8', {fatal:true})
  const licenses = new Set(['LICENSE', 'LICENSE-CODE'])
  const skills = new Set<string>()
  let total = 0
  for (const entry of decoder.decode(tree).split('\0').filter(Boolean)) {
    const [header, path, extra] = entry.split('\t')
    if (extra !== undefined || !path || !/^100644 blob [a-f0-9]{40}$/.test(header)) throw new ReviewError('Use regular files only.')
    if (path.startsWith('.github/') || ['README.md','CONTRIBUTING.md'].includes(path)) continue
    if (path.startsWith('company-models/') && path!==summit)
      throw new ReviewError('Unreviewed company file. Check the company contribution policy.')
    if (path!==summit && path!=='CHANGELOG.md' && !licenses.has(path) && !/^[a-z0-9-]+\/(?:blueprint\.json|collection\.json|listing\.json|inline-agent\.json|studio-review-plan\.json|cowork\.md|[a-z0-9-]+\/SKILL\.md)$/.test(path))
      throw new ReviewError('Unsupported file. Check the contribution guide.')
    const [slug, file] = path.split('/')
    const bytes = blob(header.slice(-40))
    total += bytes.length
    if (total > 128 * 1024 * 1024 || !bytes.length || bytes.length >= PACK_LIMITS.bytes)
      throw new ReviewError('Check file size and library limits.')
    const digest = createHash('sha256').update(bytes).digest('hex')
    if (path !== 'CHANGELOG.md') downloads.set(path, digest)
    if(path===summit){
      if(digest!==summitDigest)
        throw new ReviewError('Keep the reviewed Summit Pumps package unchanged. Remove local customizations.')
      companies.add(path)
      continue
    }
    if (licenses.delete(path)) {
      if (!decoder.decode(bytes).trim()) throw new ReviewError('Empty library license.')
      continue
    }
    // The published download flattens nested skill folders to one SKILL.md.
    if (path.endsWith('/SKILL.md')) {
      if (skills.has(slug)) throw new ReviewError('Include only one skill per design folder.')
      skills.add(slug)
    }
    if (path.endsWith('.json') && bytes.subarray(0,3).equals(Buffer.from([239,187,191])))
      throw new ReviewError('Save JSON as UTF-8 without a byte order mark.')
    const text = decoder.decode(bytes)
    if (portableTextIssue(text) || /[\w.+-]+@[\w.-]+\.[a-z]{2,}|\.operations\.dynamics\.com\b|\.crm\d*\.dynamics\.com\b/i.test(text)) throw new ReviewError('Review private values before sharing.')
    if (path === 'CHANGELOG.md') {
      if (!bytes.equals(Buffer.from(text)) || !text.startsWith('# Blueprint library history\n') ||
          !text.endsWith('\n') || text.includes('\r')) throw new ReviewError('Use the changelog heading and UTF-8 with LF line endings.')
      history = text
      continue
    }
    const group = groups.get(slug) ?? {}
    if (file === 'blueprint.json') group.blueprint = text
    else if (file === 'collection.json') group.collection = text
    else if (file.endsWith('.json')) {
      let value: unknown
      try {
        value = parseBoundedJson(text)
        assertPortableContent(value)
      }
      catch { throw new ReviewError('Check supplemental JSON and remove private details.') }
      if (file === 'listing.json' && (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.entries(value).some(([key,v]) => ['title','summary'].includes(key) && (typeof v !== 'string' || !v.trim()))))
        throw new ReviewError('Use a listing object with nonblank text for any title or summary.')
    }
    groups.set(slug,group)
  }
  if (licenses.size) throw new ReviewError('Include LICENSE and LICENSE-CODE in the library.')
  const result = new Map<string, LibraryFiles>()
  for (const [slug, files] of groups) {
    if (!files.blueprint) throw new ReviewError('Every design needs blueprint.json.')
    result.set(slug,{blueprint:files.blueprint, collection:files.collection})
  }
  if (!result.size) throw new ReviewError('Missing library designs.')
  return {designs:result,companies,downloads,history}
}

export function preserveCompanies(previous:ReadonlySet<string>,current:ReadonlySet<string>){
  for(const path of previous)if(!current.has(path))throw new ReviewError('Preserve existing company packages.')
}
