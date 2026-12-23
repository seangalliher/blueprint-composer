import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../', import.meta.url))
const skippedFolders = new Set(['node_modules', '.git', 'local-data', 'test-results', 'dist', 'dist-server', 'build', 'coverage'])

function markdownFiles(directory: string): string[] {
  return readdirSync(directory).flatMap(name => {
    if (skippedFolders.has(name)) return []
    const path = join(directory, name)
    if (statSync(path).isDirectory()) return markdownFiles(path)
    return name.endsWith('.md') ? [path] : []
  })
}

/** What GitHub makes of a heading when it builds the anchor for it. */
function slug(heading: string): string {
  return heading.toLowerCase()
    .replace(/`/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-')
}

const anchorCache = new Map<string, Set<string>>()
function anchorsOf(path: string): Set<string> {
  const cached = anchorCache.get(path)
  if (cached) return cached
  const anchors = new Set<string>()
  const seen = new Map<string, number>()
  let fenced = false
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
      continue
    }
    const heading = fenced ? null : /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)
    if (!heading?.[1]) continue
    const base = slug(heading[1])
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    anchors.add(count === 0 ? base : `${base}-${count}`)
  }
  anchorCache.set(path, anchors)
  return anchors
}

/** The text a reader sees: without fenced code, indented examples' backticks and HTML comments, where a link is only an example. */
function prose(text: string): string {
  return text.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/`[^`\n]*`/g, '')
}

const files = markdownFiles(root)
const label = (path: string) => relative(root, path).replaceAll('\\', '/')

function check(file: string, target: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return undefined
  const [pathPart = '', fragment] = target.split('#')
  const resolved = pathPart ? resolve(dirname(file), decodeURIComponent(pathPart)) : file
  if (!existsSync(resolved)) return `${label(file)}: ${target} does not exist`
  if (fragment && resolved.endsWith('.md') && !anchorsOf(resolved).has(fragment.toLowerCase())) return `${label(file)}: ${label(resolved)} has no heading for #${fragment}`
  return undefined
}

describe('documentation links', () => {
  it('finds the documentation it is meant to check', () => {
    expect(files.length).toBeGreaterThan(10)
    expect(files.map(label)).toEqual(expect.arrayContaining(['README.md', 'docs/status.md', 'docs/development.md']))
  })

  it('points every relative link and image at a file and heading that exist', () => {
    const problems: string[] = []
    for (const file of files) {
      const text = prose(readFileSync(file, 'utf8'))
      for (const match of text.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
        const problem = check(file, match[1] ?? '')
        if (problem) problems.push(problem)
      }
      const definitions = new Map<string, string>()
      for (const match of text.matchAll(/^ {0,3}\[([^\]]+)\]:[ \t]*<?(\S+?)>?(?:[ \t]+.*)?$/gm)) definitions.set((match[1] ?? '').toLowerCase(), match[2] ?? '')
      for (const [name, target] of definitions) {
        const problem = check(file, target)
        if (problem) problems.push(`${problem} (reference [${name}])`)
      }
      for (const match of text.matchAll(/\[([^\]]+)\]\[([^\]]*)\]/g)) {
        const name = (match[2] || match[1] || '').toLowerCase()
        if (!definitions.has(name)) problems.push(`${label(file)}: reference [${match[2] || match[1]}] is not defined`)
      }
    }
    expect(problems).toEqual([])
  })

  it('gives every image alternative text', () => {
    const missing = files.flatMap(file => [...prose(readFileSync(file, 'utf8')).matchAll(/!\[([^\]]*)\]\(/g)].filter(match => !(match[1] ?? '').trim()).map(() => label(file)))
    expect(missing).toEqual([])
  })
})
