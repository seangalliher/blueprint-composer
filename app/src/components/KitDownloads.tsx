import { useState } from 'react'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import type { SkillRecord } from '../domain/skill-record'
import { author, publisher, packageSkill } from '../domain/kit-packages'
import { downloadBytes, requestJson } from '../ui/workbench'

const options = ['Process kit', 'Cookbook draft', 'Cowork plugin'] as const
type Kind = (typeof options)[number]

export function KitDownloads({
  b,
  p,
  record,
  complete,
  busy,
  lock,
}: {
  b: Blueprint
  p: ManagedProcess
  record: SkillRecord
  complete: (r: SkillRecord) => void
  busy: boolean
  lock: (v: boolean) => void
}) {
  const [target, choose] = useState<Kind>('Process kit')
  const [a, set] = useState<Record<string, string>>({})
  const [rights, confirm] = useState(false)
  const [feedback, say] = useState('')
  function field(k: string, label: string, choices?: string[]) {
    const props = {
      value: a[k] ?? '',
      onChange: (e: { target: { value: string } }) => {
        set({ ...a, [k]: e.target.value })
        say('')
      },
    }
    return (
      <label>
        {label}
        {choices ? (
          <select {...props}>
            <option value="">Choose…</option>
            {choices.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        ) : (
          <input {...props} />
        )}
      </label>
    )
  }
  async function prepare() {
    lock(true)
    say('')
    try {
      let bytes: Uint8Array
      if (target === 'Process kit') {
        const { buildProcessKit } = await import('../domain/process-kit')
        const { zipProcessKit } = await import('../domain/process-kit-zip')
        bytes = await zipProcessKit(
          await buildProcessKit(b, { process: p, reviewed: record, builtAt: new Date().toISOString() }),
        )
      } else {
        const parsed =
          target === 'Cowork plugin' ? publisher.safeParse(a) : author.safeParse({ ...a, rights })
        if (!parsed.success) {
          say('Check ' + parsed.error.issues.map((i) => i.path.join('.')).join(', ') + '.')
          return
        }
        if (
          target === 'Cookbook draft' &&
          (record.form.title.length > 120 ||
            record.form.title.length < 3 ||
            record.form.when.length + record.form.exclude.length + 1 > 280)
        ) {
          say(
            'The Cookbook requires a 3–120 character title and up to 280 characters for use and exclusions together.',
          )
          return
        }
        bytes = await packageSkill(record, target, parsed.data)
      }
      const saved = await requestJson<SkillRecord>('/api/business-skills', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'export',
          process: p.id,
          processVersion: p.version,
          blueprint: b.id,
          blueprintVersion: b.version,
          previous: record.revision,
          hash: record.hash,
          format: target,
        }),
      })
      complete(saved)
      downloadBytes(
        record.form.name + '-' + target.toLowerCase().replace(' ', '-') + '.zip',
        bytes,
        'application/zip',
      )
      say('Prepared locally. Nothing was uploaded.')
    } catch {
      say('Could not prepare this package. Reopen the process and check the latest review and export fields.')
    } finally {
      lock(false)
    }
  }
  return (
    <details>
      <summary>Package for reuse</summary>
      <fieldset className="pf-form" disabled={busy}>
        <label>
          Download format
          <select
            value={target}
            onChange={(e) => {
              choose(e.target.value as Kind)
              say('')
            }}
          >
            {options.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {target === 'Process kit' ? (
          <p>
            Includes process evidence, prompts, modeled estimates, the generated draft and this reviewed
            skill. Check for private content before sharing.
          </p>
        ) : target === 'Cookbook draft' ? (
          <>
            <p>
              Standalone prompt and skill using supplied records. No plugin required. Verify the process tag
              in the Cookbook before submitting.
            </p>
            {field('github', 'Author GitHub handle')}
            {field('tag', 'Cookbook process tag')}
            {field('generated', 'Authored by', ['human', 'copilot'])}
            {field('mutates', 'Can it change data?', ['yes', 'no'])}
            {field('license', 'Recipe license', ['CC-BY-4.0', 'MIT', 'CC0-1.0'])}
            <label>
              <input type="checkbox" checked={rights} onChange={(e) => confirm(e.target.checked)} /> I can
              share the prompt, instructions and example under this license.
            </label>
          </>
        ) : (
          <>
            <p>
              One skill, no connectors. Use your publisher details and public HTTPS links. Keep the same app
              ID for updates. Package version {record.version}.
            </p>
            {field('title', 'Plugin title (30 characters)')}
            {field('name', 'Publisher (32 characters)')}
            {field('id', 'App ID (UUID)')}
            <button type="button" onClick={() => set({ ...a, id: crypto.randomUUID() })}>
              Generate new ID
            </button>
            {field('websiteUrl', 'Publisher website')}
            {field('privacyUrl', 'Privacy policy')}
            {field('termsOfUseUrl', 'Terms of use')}
          </>
        )}
        <button type="button" onClick={prepare}>
          Download {target}
        </button>
        <p role="status">{feedback}</p>
      </fieldset>
    </details>
  )
}
