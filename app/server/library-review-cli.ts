import { execFileSync } from 'node:child_process'
import { PACK_LIMITS } from '../src/domain/process-packs.js'
import { reviewHistory } from './library-history.js'
import { preserveCompanies, reviewTree } from './library-review-tree.js'
import { ReviewError, libraryReviewer, type LibraryFiles } from './library-review.js'

function inspect(dir: string, revision: string) {
  if (!/^(?:HEAD|[a-f0-9]{40})$/.test(revision)) throw new ReviewError('Expected HEAD or a full commit ID.')
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], {
    maxBuffer: PACK_LIMITS.bytes, stdio:['ignore','pipe','pipe'],
  })
  const commit = git('rev-parse','--verify',revision+'^{commit}').toString().trim()
  return { commit, ...reviewTree(git('ls-tree','-rz',commit), oid => git('cat-file','blob',oid)) }
}

function main() {
  const [dir, baseline] = process.argv.slice(2)
  if (!dir) throw new ReviewError('Specify the library checkout and optionally a base commit.')
  const proposed = inspect(dir,'HEAD')
  const {designs:current,companies} = proposed
  const prior = baseline ? inspect(dir,baseline) : undefined
  const previous = prior?.designs ?? new Map<string,LibraryFiles>()
  if(prior)preserveCompanies(prior.companies,companies)
  for (const id of previous.keys()) if (!current.has(id)) throw new ReviewError('Preserve existing design folders.')
  const review = libraryReviewer(previous)
  let failed = false
  let index = 0
  for (const [slug, files] of current) {
    index++
    try { review(slug, files) }
    catch (error) {
      // Only fixed diagnostic text from the reviewer, never a parser error or submitted content.
      console.error('Design ' + index + ' · ' + (error instanceof ReviewError ? error.message : 'Check design and linked assets.'))
      failed = true
    }
  }
  if (failed) process.exitCode = 1
  else {
    if (prior) console.log(reviewHistory(prior, proposed, prior.commit, proposed.commit))
    console.log('Checked designs · ' + current.size + '. Company packages · ' + companies.size + '. Review meaning, sensitive information and rights manually.')
  }
}

try { main() }
catch (error) {
  console.error(error instanceof ReviewError ? error.message : 'Cannot inspect library. Check Git history, file types, sizes and public content.')
  process.exitCode = 1
}
