import { useLayoutEffect, useRef, useState } from 'react'
import { downloadText } from '../ui/workbench'
import { revisionKey, type Design } from '../ui/deployment-review'
import { maxFileSize, readSelection, saveSelection, type Choice } from '../ui/deployment-selection'

export function DeploymentSelection({
  designs,
  choices,
  restore,
  disabled,
  busy,
  lock,
}: {
  designs: Design[]
  choices: Choice[]
  restore: (choices: Choice[]) => void
  disabled: boolean
  busy: boolean
  lock: (value: boolean) => void
}) {
  const [note, say] = useState('')
  const [pending, preview] = useState<{
    result: Awaited<ReturnType<typeof readSelection>>
    matched: Design[]
  }>()
  const panel = useRef<HTMLElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  useLayoutEffect(() => {
    if (pending) panel.current?.focus()
    else if (returnFocus.current && !busy) {
      returnFocus.current = false
      ;(fileInput.current ?? saveButton.current)?.focus()
    }
  }, [pending, busy, choices])
  function accept(result: Awaited<ReturnType<typeof readSelection>>) {
    returnFocus.current = true
    restore(result.choices)
    say([
      result.choices.length + ' selected for fresh review.',
      result.changed ? result.changed + ' changed when opened. Review those designs below.' : '',
      result.missing ? result.missing + ' unavailable and excluded from this selection.' : '',
      'Check the destination and recorded links before continuing.',
    ].filter(Boolean).join(' '))
  }
  async function save() {
    lock(true)
    try {
      downloadText('composer-selection.json', await saveSelection(choices, designs))
      say('Selection prepared. Keep the file private.')
    } catch {
      say('Could not save. Select up to 500 current designs and check download access.')
    } finally {
      lock(false)
    }
  }
  async function open(file: File) {
    lock(true)
    let reviewing = false
    try {
      if (file.size > maxFileSize) throw Error()
      const result = await readSelection(await file.text(), designs)
      if (!result.choices.length) {
        say('None of the saved designs are available. Check the company filter and workspace, then reopen the file.')
      } else if (result.missing) {
        const matched = result.choices.map(c => designs.find(d => d.process.id === c.id)!)
        preview({ result, matched })
        reviewing = true
      } else accept(result)
    } catch {
      say('Could not open this selection. Choose a Composer selection file.')
    } finally {
      if (!reviewing) lock(false)
    }
  }
  const stale = pending?.matched.some(d => !designs.some(current =>
    current.process.id === d.process.id && revisionKey(current) === revisionKey(d)))
  function finish(use: boolean) {
    if (!pending) return
    if (use && !stale) accept(pending.result)
    else {
      returnFocus.current = true
      say('Selection cancelled. No designs selected.')
    }
    preview(undefined)
    lock(false)
  }
  return <>
    {pending && <section className="deploy-check deploy-incomplete" aria-label="Incomplete selection" ref={panel} tabIndex={-1}>
      <h4>{pending.matched.length} of {pending.matched.length + pending.result.missing} designs available</h4>
      <p>Check the company filter and workspace for missing designs. The file contains no names for unavailable items.</p>
      <ul>{pending.matched.map((d,i) => <li key={d.process.id}>
        <strong>{d.process.name}</strong> · {d.company}
        {d.blueprint && ' · v' + d.blueprint.version}
        {pending.result.choices[i].changes && <small>Changed since saving · {pending.result.choices[i].changes?.join(' · ')}</small>}
      </li>)}</ul>
      {stale && <p role="alert">The available designs changed. Cancel and reopen the file.</p>}
      <div className="deploy-filter">
        <button type="button" className="button button-secondary" onClick={() => finish(false)}>Cancel</button>
        <button type="button" className="button button-primary" disabled={disabled || stale} onClick={() => finish(true)}>
          Use {pending.matched.length} available {pending.matched.length === 1 ? 'design' : 'designs'}
        </button>
      </div>
    </section>}
    <details hidden={!!pending}>
      <summary>Save or resume a selection</summary>
      <p>
        Use this private file on the same workspace. It contains design fingerprints only. Your Studio
        target, approvals and connections stay out of the file.
      </p>
      {choices.length ? (
        <>
          <button
            type="button"
            className="button button-secondary"
            disabled={disabled || busy}
            ref={saveButton}
            onClick={() => void save()}
          >
            Save selection
          </button>{' '}
          <button
            type="button"
            className="button button-secondary"
            disabled={disabled || busy}
            onClick={() => {
              returnFocus.current = true
              restore([])
              say('')
            }}
          >
            Clear selection
          </button>
        </>
      ) : (
        <label>
          Open selection file{' '}
          <input
            ref={fileInput}
            type="file"
            disabled={disabled || busy}
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (file) void open(file)
            }}
          />
        </label>
      )}
      <p role="status">{busy ? 'Checking selection…' : note}</p>
    </details>
  </>
}
