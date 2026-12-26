import { useState } from 'react'
import type { Requirement } from '../domain/company-design'
import { setup } from '../domain/core-foundation'
import {
  fileLimit, requirementFile, reviewTemplate, templateFor,
  type Choice, type Process, type RequirementFile,
} from '../domain/requirement-template'
import { downloadText } from '../ui/workbench'

export function RequirementTemplate({ linked, process, all, links, change, fits }: {
  linked?:{template:string;file:RequirementFile}
  process: Process & { name: string }
  all: Requirement[]
  links: Requirement[]
  change: (next: Requirement[]) => void
  fits: (next: Requirement[]) => boolean
}) {
  const [name, rename] = useState('')
  const [version, number] = useState('1')
  const [busy, lock] = useState(false)
  const [status, say] = useState('')
  const [file, preview] = useState<RequirementFile>()
  const [choices, choose] = useState<Choice[]>([])
  const review = file && reviewTemplate(process, file, all, choices)
  const oversized = review && !fits([...all, ...review.additions])
  const outgoing = templateFor(process, links, name, Number(version))
  const setting = (key: string) => setup.find(s => s[0] === key)?.[1]
  return (
    <details>
      <summary>Reuse process requirements{linked && ' · '+linked.file.rows.length+' from '+linked.template}</summary>
      {linked && <button type="button" disabled={busy} onClick={()=>{
        preview(linked.file)
        choose([])
        say('')
      }}>Review template links</button>}
      <p>Bring setup requirements into {process.name} · v{process.revision}. Review each step before adding links to this company draft.</p>
      <label>
        Open requirements template
        <input type="file" accept=".json" disabled={busy} onChange={async e => {
          const selected = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (!selected) return
          preview(undefined)
          choose([])
          say('')
          lock(true)
          try {
            if (selected.size > fileLimit) throw Error()
            preview(requirementFile.parse(JSON.parse(await selected.text())))
          } catch {
            say('Choose a valid requirements template up to 2 MB. No links changed.')
          } finally {
            lock(false)
          }
        }} />
      </label>
      {file && review && (
        <>
          <h5>{file.name} · v{file.version}</h5>
          <p>Suggestions use a unique step name and type. Check the purpose of each match. Existing links stay in place.</p>
          {review.rows.map(({ row, choice, options, problem, suggested }, i) => (
            <fieldset key={i}>
              <legend>{i + 1}. {row.label} · {row.kind} · {setting(row.setting)}</legend>
              <p>{row.reason}</p>
              <label>
                Destination step {i + 1}
                <select value={choice === null ? 'skip' : choice ? 'step:' + choice : ''}
                  onChange={e => {
                    const value = e.target.value
                    const next = review.rows.map(item => item.choice)
                    next[i] = value === 'skip' ? null : value.slice(5)
                    choose(next)
                  }}>
                  <option value="">Choose a step</option>
                  {options.map(s => <option key={s.id} value={'step:' + s.id}>
                    {process.steps.indexOf(s) + 1}. {s.label}
                  </option>)}
                  <option value="skip">Skip this requirement</option>
                </select>
              </label>
              <p>{problem || (choice === null ? 'Skipped' : suggested ? 'Suggested match' : 'Selected manually')}</p>
            </fieldset>
          ))}
          <p role="status">{oversized ? 'This would exceed the 512 KB draft limit. Skip some rows.' :
            review.overLimit ? 'This would exceed 200 links. Skip some rows.' :
            review.additions.length + ' ready · ' + review.rows.filter(item => item.choice === null).length + ' skipped'}</p>
          <button type="button" disabled={!review.ready || oversized} onClick={() => {
            if (!review.ready || oversized) return
            change([...all, ...review.additions])
            preview(undefined)
            say('Added ' + review.additions.length + ' to this draft. Save the company design in Review.')
          }}>Add reviewed links</button>
          <button type="button" onClick={() => preview(undefined)}>Cancel import</button>
        </>
      )}
      <p role="status">{status}</p>
      {!!links.length && (
        <details>
          <summary>Save a reusable template · {links.length}</summary>
          <p>Check these names and reasons for private details before sharing. Only current links are included. Company settings and review evidence stay here.</p>
          <ol>{links.map((link, i) => <li key={i}>
            {link.label} · {process.steps.find(s => s.id === link.step)?.kind} · {setting(link.setting)} · {link.reason}
          </li>)}</ol>
          <label>Requirements template name<input maxLength={100} value={name} onChange={e => rename(e.target.value)} /></label>
          <label>Template revision<input type="number" min={1} max={999999} value={version} onChange={e => number(e.target.value)} /></label>
          <button type="button" disabled={!outgoing.success} onClick={() => {
            if (outgoing.success) downloadText('process-requirements.json', JSON.stringify(outgoing.data, null, 2))
          }}>Download requirements template</button>
        </details>
      )}
    </details>
  )
}
