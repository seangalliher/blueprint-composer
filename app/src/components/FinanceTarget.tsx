import { type TargetRequirement, targetCheck } from '../domain/finance-contract'

export function FinanceTarget({ required, country, observed, change }: {
  required?: TargetRequirement
  country?: string
  observed: Partial<TargetRequirement>
  change: (next: Partial<TargetRequirement>) => void
}) {
  return <div>
    {required && <>
      <h4>Required target · {required.country} · Finance {required.release}</h4>
      <p>Check the destination company and release in Finance. Enter what you found. These answers stay in this review.</p>
      <label>Observed target country
        <input maxLength={2} autoComplete="off" value={observed.country ?? ''}
          onChange={e=>change({...observed,country:e.target.value.toUpperCase()})} />
      </label>
      <label>Observed Finance release
        <input maxLength={14} autoComplete="off" value={observed.release ?? ''}
          onChange={e=>change({...observed,release:e.target.value})} />
      </label>
    </>}
    <p role="status">{targetCheck(required,country,observed)}</p>
  </div>
}
