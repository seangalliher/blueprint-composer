import { useState } from 'react'
import { downloadText, requestJson } from '../ui/workbench'

const labels = {
  matched: 'Independently corroborated',
  disputed: 'Disagrees with reported result',
  missing: 'Reviewer decision missing',
  unreported: 'Operator result missing',
}
type Comparison = {
  issuedAt: string
  results: { case: string; status: keyof typeof labels; verdict: boolean | null }[]
}

export function InvoiceOutcomeCheck({
  url,
  reference,
  cohort,
}: {
  url: string
  reference: string
  cohort: 'baseline' | 'later'
}) {
  const [result, show] = useState<Comparison>()
  const [status, say] = useState('')
  const [busy, setBusy] = useState(false)
  async function check(file?: File) {
    setBusy(true)
    show(undefined)
    say('')
    try {
      if (file && file.size > 480000) throw Error()
      const payload = { reference, cohort, receipt: file ? JSON.parse(await file.text()) : undefined }
      const response = await requestJson<Comparison | { unconfigured: boolean } | { scope: unknown }>(
        url + '/check',
        { method: 'POST', body: JSON.stringify(payload) },
      )
      if ('unconfigured' in response)
        say(
          'No company reviewer key is available. Ask your Windows administrator to check the review policy.',
        )
      else if ('scope' in response)
        downloadText('invoice-' + cohort + '-scope.json', JSON.stringify(response.scope, null, 2))
      else show(response)
    } catch {
      say(
        'Unable to verify. Check the signed file, company, deployment, cases and revision. The saved observation is unchanged.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <details>
      <summary>Check case outcomes against independent review</summary>
      <p>
        Use an independently managed Windows review key. Only case verdicts are compared. This check does not
        verify costs or timing.
      </p>
      <p>
        The scope file includes company and deployment IDs, case IDs, scenarios, steps and timestamps. Review
        it before sharing with your controls team.
      </p>
      <button type="button" disabled={busy} className="button button-secondary" onClick={() => void check()}>
        Download review scope
      </button>
      <label>
        Signed reviewer report ({cohort === 'baseline' ? 'before' : 'after'})
        <input
          type="file"
          disabled={busy}
          accept=".json,application/json"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) void check(file)
          }}
        />
      </label>
      <div role="status">
        {busy ? 'Checking…' : status}
        {result && (
          <>
            <p>
              Reviewer report · {new Date(result.issuedAt).toLocaleString()} ·{' '}
              {result.results.filter((x) => x.status === 'matched').length} of {result.results.length}{' '}
              reported outcomes corroborated. This comparison is temporary.
            </p>
            <ul>
              {result.results.map((r) => (
                <li key={r.case}>
                  {r.case} · {labels[r.status]}
                  {r.verdict === null ? '' : r.verdict ? ' · Correct' : ' · Incorrect'}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </details>
  )
}
