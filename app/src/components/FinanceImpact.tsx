import type { financeImpact } from '../domain/setup-plan'

export function FinanceImpact({ report }: { report: ReturnType<typeof financeImpact> }) {
  const { count, rows, stale, absent, unresolved, first, missing, blocked } = report
  return (
    <>
      {!!stale.length && (
        <p role="alert">
          Review outdated process links in Business Core before copying · {stale.map(link => link.label).join(', ')}
        </p>
      )}
      <details>
        <summary style={{paddingBlock:12}}>
          Process impact · {count} {count === 1 ? 'process' : 'processes'} to check
          {missing.length > 0 && ' · Missing setup'}
        </summary>
        {!count && <p>No current links or suggestions found. Check with the process owners.</p>}
        {rows.map(row => (
          <section key={row.key}>
            <h4>{row.label}</h4>
            {row.uses.map(use => (
              <div key={use.id}>
                <strong>{use.name} · {use.owner}</strong>
                {use.reasons.map((reason, i) => <p key={i}>{reason}</p>)}
                {use.paths.map(({path, via}, i) => (
                  <p key={i}>{path.join(' → ')} · {via.join(' · ')}</p>
                ))}
              </div>
            ))}
          </section>
        ))}
        {!!absent.length && <p>No mapped requirements · {absent.join(', ')}</p>}
        {!!unresolved.length && <p>Unresolved template steps · {unresolved.join(', ')}</p>}
        {!!missing.length && <p>Missing setup for this proposal · {missing.join(', ')}</p>}
        {blocked ? <p>Confirm the target and evidence in Core setup before planning.</p> :
          !!first.length && (
            <>
              <strong>Check first in Core setup</strong>
              <ul>{first.map(item => <li key={item.key}>{item.label} · {item.action}</li>)}</ul>
            </>
          )}
        <small>Includes suggested links. Copying changes only the draft. Check dependencies before saving.</small>
      </details>
    </>
  )
}
