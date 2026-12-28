import { ReviewError } from './library-review.js'
import type { reviewTree } from './library-review-tree.js'

type Snapshot = Pick<ReturnType<typeof reviewTree>, 'downloads' | 'history'>

function entries(text: string) {
  const folders = new Set<string>()
  for (const section of text.split(/^## /m).slice(1)) {
    const [folder, ...body] = section.split('\n')
    if (!/^[a-z0-9-]+$/.test(folder) || body.join('\n').trim().length < 16)
      throw new ReviewError('Give each changelog section a design folder and a short explanation.')
    folders.add(folder)
  }
  return folders
}

// Compare all supported downloads, even when the workflow itself did not change.
export function reviewHistory(base: Snapshot, next: Snapshot, from: string, to: string) {
  if (![from, to].every(id => /^[a-f0-9]{40}$/.test(id))) throw new ReviewError('Expected full commit IDs.')
  if (base.history && !next.history?.startsWith(base.history))
    throw new ReviewError('Keep the published changelog intact and append new entries.')
  const addition = next.history?.slice(base.history?.length ?? 0) ?? ''
  if (base.history && addition.trim() && !addition.trimStart().startsWith('## '))
    throw new ReviewError('Start each new entry with a design folder heading.')
  const noted = entries(addition)
  const paths = [...new Set([...base.downloads.keys(), ...next.downloads.keys()])]
    .filter(path => base.downloads.get(path) !== next.downloads.get(path)).sort()
  const pending = new Set<string>()
  const lines = [
    '## Blueprint download review',
    '',
    'Base commit `' + from + '`  ',
    'Checked commit `' + to + '`',
    '',
    'Confirm the last successful publication before restoring a folder. The checked commit may be a temporary merge.',
    '',
  ]
  if (!paths.length) lines.push('No changes to downloadable files.')
  for (const path of paths) {
    const group = path.startsWith('LICENSE') ? 'licenses' : path.split('/')[0]
    if (!noted.has(group)) pending.add(group)
    const old = base.downloads.get(path)
    const current = next.downloads.get(path)
    const action = old ? current ? 'Changed' : 'Removed' : 'Added'
    lines.push('### ' + action + ' · `' + path + '`', '')
    if (old) lines.push('- Previous SHA-256 · `' + old + '`')
    if (current) lines.push('- Proposed SHA-256 · `' + current + '`')
    lines.push('')
  }
  // Older checkouts predate the history file. Once present it cannot be removed.
  if (next.history && pending.size)
    throw new ReviewError('Append a CHANGELOG.md entry for each affected folder. Use licenses for license changes.')
  if (next.history && !base.history && !noted.size)
    throw new ReviewError('Include the initial design history in CHANGELOG.md.')
  const report = lines.join('\n') + '\n'
  if (Buffer.byteLength(report) > 900000) throw new ReviewError('Split this change into smaller reviews.')
  return report
}
