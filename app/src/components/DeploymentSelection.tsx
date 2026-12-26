import { useState } from 'react'
import { downloadText } from '../ui/workbench'
import type { Design } from '../ui/deployment-review'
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
    try {
      if (file.size > maxFileSize) throw Error()
      const result = await readSelection(await file.text(), designs)
      restore(result.choices)
      say(
        [
          result.choices.length + ' selected for fresh review.',
          result.changed ? result.changed + ' changed when opened. Review those designs below.' : '',
          result.missing
            ? result.missing + ' unavailable in this view. Check the company filter and workspace.'
            : '',
          'Check the destination and recorded links before continuing.',
        ]
          .filter(Boolean)
          .join(' '),
      )
    } catch {
      say('Could not open this selection. Choose a Composer selection file.')
    } finally {
      lock(false)
    }
  }
  return (
    <details>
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
            onClick={() => void save()}
          >
            Save selection
          </button>{' '}
          <button
            type="button"
            className="button button-secondary"
            disabled={disabled || busy}
            onClick={() => {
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
  )
}
