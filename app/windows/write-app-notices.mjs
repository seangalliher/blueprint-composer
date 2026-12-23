import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const exceptions = new Map([
  ['@microsoft/agent-host-protocol@1.1.0', 'agent-host-protocol.txt'],
  ['react-compiler-runtime@1.0.0', 'react-compiler-runtime.txt'],
  ['saxes@5.0.1', 'saxes.txt'],
  ['saxes@6.0.0', 'saxes.txt'],
])

const license = /^(?:licen[cs]e|copying)(?:[-_][a-z0-9_-]+)?(?:\.(?:txt|md|markdown))?$/i
const supplemental = /^(?:(?:third[-_ ]?party[-_ ]?)?notices?|copyright)(?:\.(?:md|txt|markdown))?$|\.license(?:\.txt)?$|^license_header\.js$/i

function noticePaths(root, prefix = '') {
  const files = []
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const path = prefix + entry.name
    if (entry.isDirectory() && entry.name !== 'node_modules') files.push(...noticePaths(root, path + '/'))
    if (entry.isFile() && (license.test(entry.name) || supplemental.test(entry.name))) files.push(path)
  }
  return files
}

function read(path) {
  const text = readFileSync(path, 'utf8').trimEnd()
  if (!text.trim() || text.includes('\0')) throw Error('Empty or binary notice')
  return text
}

export function appNotices(root, packages) {
  const lines = ['Runtime notices are also included under runtime. Dependency licenses remain with the installed modules.']
  for (const path of Object.keys(packages).sort()) {
    const entry = packages[path]
    if (!path || entry.dev) continue
    if (!/^(?:node_modules\/(?:@[\w.-]+\/)?[\w.-]+\/)*node_modules\/(?:@[\w.-]+\/)?[\w.-]+$/.test(path)
      || path.split('/').some(part => part === '.' || part === '..')) throw Error('Invalid package path')
    const dir = join(root, path)
    const installed = JSON.parse(read(join(dir, 'package.json')))
    const key = installed.name + '@' + installed.version
    if (!entry.license || entry.version !== installed.version || !path.endsWith('node_modules/' + installed.name)) {
      throw Error('Review installed dependency ' + path)
    }
    lines.push('', 'Package ' + path + ' ' + entry.version + ' · ' + entry.license)
    const files = noticePaths(dir).sort()
    if (!files.some(file => license.test(file))) {
      const extra = exceptions.get(key)
      if (extra) lines.push(extra, read(join(import.meta.dirname, 'notices', extra)))
      else if (key === 'isarray@1.0.0') {
        const section = read(join(dir, 'README.md')).split(/^## License\s*$/m)[1]
        if (!section?.includes('Permission is hereby granted') || !section.includes('DEALINGS IN THE')) {
          throw Error('Review isarray README license')
        }
        lines.push('README.md · License', section.trim())
      } else throw Error('Review missing license text for ' + key)
    }
    for (const file of files) lines.push(file, read(join(dir, file)))
  }
  return lines.join('\n') + '\n'
}

if (import.meta.main) {
  const lock = JSON.parse(read('package-lock.json'))
  writeFileSync(process.argv[2], appNotices(process.cwd(), lock.packages))
}
