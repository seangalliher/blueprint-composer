import { CheckCircle2, CircleAlert, Clock } from 'lucide-react'
import type { Readiness } from '../ui/studio-readiness'

const STATE_TEXT = { pass: 'Ready', fail: 'Needs attention', unknown: 'Not checked yet' } as const
const STATE_ICON = { pass: CheckCircle2, fail: CircleAlert, unknown: Clock } as const

/** What stands between a person and a first draft, one line for each check. The state is written out, never only a colour. */
export function StudioReadiness({ readiness, heading: Heading = 'h5' }: { readiness: Readiness; heading?: 'h4' | 'h5' }) {
  return (
    <section className="studio-readiness" aria-labelledby="studio-readiness-title">
      <Heading id="studio-readiness-title">Readiness</Heading>
      <p className={`studio-readiness-summary${readiness.ready && readiness.checks.every(check => check.state === 'pass') ? ' is-ready' : ''}`} role="status">{readiness.summary}</p>
      <ul className="studio-readiness-checks">
        {readiness.checks.map(check => {
          const Icon = STATE_ICON[check.state]
          return (
            <li key={check.id} className={`studio-readiness-check is-${check.state}`}>
              <Icon size={15} aria-hidden="true" />
              <span>
                <span className="studio-readiness-state">{STATE_TEXT[check.state]}</span>
                {': '}
                <strong>{check.label}</strong>
                {'. '}
                {check.detail}
                {check.state !== 'pass' && check.next ? <span className="studio-readiness-next"> Next: {check.next}</span> : null}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
