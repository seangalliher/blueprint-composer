import { execFileSync } from 'node:child_process'
import { TextDecoder } from 'node:util'
import { assertPortableContent, parseBoundedJson, portableTextIssue, PACK_LIMITS } from '../src/domain/process-packs.js'
import { ReviewError, reviewRevision, type LibraryFiles } from './library-review.js'

function inspect(dir: string, revision: string) {
  if (!/^(?:HEAD|[a-f0-9]{40})$/.test(revision)) throw new ReviewError('Expected HEAD or a full commit ID.')
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], {
    maxBuffer: PACK_LIMITS.bytes, stdio:['ignore','pipe','pipe'],
  })
  const groups = new Map<string,Partial<LibraryFiles>>()
  const decoder = new TextDecoder('utf-8', {fatal:true})
  let total = 0
  for (const entry of decoder.decode(git('ls-tree','-rz',revision)).split('\0').filter(Boolean)) {
    const [header, path, extra] = entry.split('\t')
    if (extra !== undefined || !path || !/^100644 blob [a-f0-9]{40}$/.test(header)) throw new ReviewError('Use regular files only.')
    if (path.startsWith('.github/') || ['README.md','LICENSE','LICENSE-CODE','CONTRIBUTING.md'].includes(path)) continue
    if (!/^[a-z0-9-]+\/(?:blueprint\.json|collection\.json|listing\.json|inline-agent\.json|studio-review-plan\.json|cowork\.md|[a-z0-9-]+\/SKILL\.md)$/.test(path))
      throw new ReviewError('Unsupported file. Check the contribution guide.')
    const [slug, file] = path.split('/')
    const bytes = git('cat-file','blob',header.slice(-40))
    total += bytes.length
    if (total > 128 * 1024 * 1024 || !bytes.length || bytes.length >= PACK_LIMITS.bytes)
      throw new ReviewError('Check file size and library limits.')
    const text = decoder.decode(bytes)
    if (portableTextIssue(text) || /[\w.+-]+@[\w.-]+\.[a-z]{2,}|\.operations\.dynamics\.com\b|\.crm\d*\.dynamics\.com\b/i.test(text)) throw new ReviewError('Review private values before sharing.')
    const group = groups.get(slug) ?? {}
    if (file === 'blueprint.json') group.blueprint = text
    else if (file === 'collection.json') group.collection = text
    else if (file.endsWith('.json')) {
      try { assertPortableContent(parseBoundedJson(text)) }
      catch { throw new ReviewError('Check supplemental JSON and remove private details.') }
    }
    groups.set(slug,group)
  }
  const result = new Map<string, LibraryFiles>()
  for (const [slug, files] of groups) {
    if (!files.blueprint) throw new ReviewError('Every design needs blueprint.json.')
    result.set(slug,{blueprint:files.blueprint, collection:files.collection})
  }
  if (!result.size) throw new ReviewError('Missing library designs.')
  return result
}

function main() {
  const [dir, baseline] = process.argv.slice(2)
  if (!dir) throw new ReviewError('Specify the library checkout and optionally a base commit.')
  const current = inspect(dir,'HEAD')
  const previous = baseline ? inspect(dir,baseline) : new Map<string,LibraryFiles>()
  for (const id of previous.keys()) if (!current.has(id)) throw new ReviewError('Preserve existing design folders.')
  let failed = false
  let index = 0
  for (const [slug, files] of current) {
    index++
    try { reviewRevision(files,previous.get(slug)) }
    catch (error) {
      // Only fixed diagnostic text from the reviewer, never a parser error or submitted content.
      console.error('Design ' + index + ' · ' + (error instanceof ReviewError ? error.message : 'Check design and linked assets.'))
      failed = true
    }
  }
  if (failed) process.exitCode = 1
  else console.log(current.size + ' designs checked. Review meaning, sensitive information and rights manually.')
}

try { main() }
catch (error) {
  console.error(error instanceof ReviewError ? error.message : 'Cannot inspect library. Check Git history, file types, sizes and public content.')
  process.exitCode = 1
}
