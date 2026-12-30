import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const decisions = new URL('../../docs/architecture/decisions/', import.meta.url)
const register = readFileSync(new URL('README.md', decisions), 'utf8')

/** What an accepted decision must record, so a reader can tell who accepted which exact revision, when and why. */
const acceptanceRecord = {
  decision: /^- Decision status: Accepted by .+ \([^)]+\) on \d{4}-\d{2}-\d{2}$/m,
  revision: /^- Reviewed revision: commit [0-9a-f]{7,40}, file blob [0-9a-f]{12,40}$/m,
  reason: /^- Reason: \S.+/m,
  recorder: /^- Recorded by: \S.+/m,
}

describe('decision records', () => {
  it('keeps unique AD identities and explicit delivery gates', () => {
    const files = readdirSync(fileURLToPath(decisions)).filter(file => /^AD-\d{4}-.+\.md$/.test(file))
    expect(files).toHaveLength(122)
    const identities = files.map(file => file.slice(0, 7))
    expect(new Set(identities).size).toBe(files.length)
    for (const file of files) {
      const text = readFileSync(new URL(file, decisions), 'utf8')
      const identity = file.slice(0, 7)
      expect(text, file).toMatch(/^status: (Proposed|Accepted|Rejected|Superseded)$/m)
      expect(text, file).toContain('Human decision owner:')
      expect(text, file).toContain('Delivery status:')
      expect(text, file).toContain('Dependencies:')
      expect(text, file).toMatch(/## First Implementation Slice/)
      expect(text, file).toMatch(/## Validation/)
      expect(register, file).toContain(`[${identity}](${file})`)
      expect(register, file).toContain(`| ${identity} |`)
      // An unquoted YAML value cannot hold ": " or " #", which would end or comment the value, so such a value has to be quoted.
      for (const line of (text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '').split(/\r?\n/)) {
        const value = line.match(/^[\w.]+: (.+)$/)?.[1]
        if (value && !/^["']/.test(value)) expect(value, `${file}: ${line}`).not.toMatch(/: | #/)
      }
    }
  })

  it('records who accepted each accepted decision, when, on which revision and why', () => {
    const files = readdirSync(fileURLToPath(decisions)).filter(file => /^AD-\d{4}-.+\.md$/.test(file))
    for (const file of files) {
      const text = readFileSync(new URL(file, decisions), 'utf8')
      if (/^status: Accepted$/m.test(text)) {
        for (const [name, pattern] of Object.entries(acceptanceRecord)) expect(text, `${file} ${name}`).toMatch(pattern)
        expect(text, file).not.toMatch(/acceptance pending/i)
      } else {
        expect(text, file).not.toMatch(/^- Decision status: Accepted/m)
      }
    }
  })

  it('keeps agent review separate from human acceptance', () => {
    expect(register).toContain('Agent review may inform but cannot')
  })
})
