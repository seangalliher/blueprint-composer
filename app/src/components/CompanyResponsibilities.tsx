import type { Company } from '../domain/companies'
import { companyLabel } from '../domain/companies'
import { visibleResponsibilities, type Responsibility } from '../domain/ownership'

type Props = {
  companies: Company[]
  selected: string
  records: Responsibility[]
  locked: boolean
  historical: boolean
  update: (next: Responsibility[]) => void
  select: (id: string) => void
}

export function CompanyResponsibilities({ companies, selected, records, locked, historical, update, select }: Props) {
  const visible = visibleResponsibilities(companies, records)
  const local = visible.filter(r => r.company === selected)
  const provided = visible.filter(r => r.company !== selected && r.responsible === selected)
  const names = new Map(companies.map(c => [c.id, companyLabel(c)]))
  function edit(record: Responsibility, patch: Partial<Pick<Responsibility, 'activity' | 'kind' | 'responsible'>>) {
    update(records.map(r => r.id === record.id ? { ...r, ...patch } : r))
  }
  function add(kind: Responsibility['kind']) {
    update([...records, { id: crypto.randomUUID(), company: selected, responsible: selected, kind, activity: '' }])
  }
  return (
    <details className="company-duties">
      <summary>Work and decisions ({local.length + provided.length})</summary>
      <p>Record who does the work and who decides for {names.get(selected)}. These choices grant no access.</p>
      {local.map((r, i) => (
        <fieldset key={r.id} disabled={locked || historical}>
          <legend>Responsibility {i + 1}</legend>
          <label>Activity
            <input maxLength={160} value={r.activity} placeholder="Review invoice exceptions"
              onChange={e => edit(r, { activity: e.target.value })}/>
          </label>
          <label>Responsibility
            <select value={r.kind} onChange={e => edit(r, { kind: e.target.value as Responsibility['kind'] })}>
              <option value="service">Does the work</option>
              <option value="decision">Makes the decision</option>
            </select>
          </label>
          <label>Responsible company
            <select value={r.responsible} onChange={e => edit(r, { responsible: e.target.value })}>
              {companies.map(c => <option key={c.id} value={c.id}>{companyLabel(c)}</option>)}
            </select>
          </label>
          {!historical && <button className="button button-secondary" onClick={() => update(records.filter(x => x.id !== r.id))}>Remove responsibility</button>}
        </fieldset>
      ))}
      {!historical && <div>
        <button className="button button-secondary" disabled={locked} onClick={() => add('service')}>Add service</button>
        <button className="button button-secondary" disabled={locked} onClick={() => add('decision')}>Add decision</button>
      </div>}
      {provided.length > 0 && <h4>For other companies</h4>}
      {provided.map(r => (
        <button className="button button-secondary" key={r.id} disabled={locked} onClick={() => select(r.company)}>
          {names.get(r.company)} · {r.kind === 'service' ? 'Service' : 'Decision'} · {r.activity}
        </button>
      ))}
    </details>
  )
}
