import { useState } from 'react'
import { ArrowUpRight, CircleCheck, Database, FileSearch, FlaskConical, PlugZap, RefreshCw, ShieldCheck } from 'lucide-react'
import type { BootstrapData, ProofEvidence } from '../domain/contracts'
import { Badge, EmptyState } from '../ui/Controls'
import { dateTime, safeHttpUrl } from '../ui/workbench'

const evidenceKinds = {
  'native-node-test': { label: 'Native node test', icon: CircleCheck },
  'captured-erp': { label: 'Captured ERP evidence', icon: Database },
  synthetic: { label: 'Synthetic record', icon: FlaskConical },
}

export function EvidenceView({ evidence, capabilities, error, refreshing, onRefresh }: { evidence: ProofEvidence[]; capabilities: BootstrapData['capabilities'] | null; error: string | null; refreshing: boolean; onRefresh: () => void }) {
  const [selectedId, setSelectedId] = useState(evidence[0]?.id ?? '')
  const selected = evidence.find(item => item.id === selectedId) ?? evidence[0]
  const url = safeHttpUrl(selected?.workflowUrl)
  const ready = capabilities?.generatorReady === true && !error
  return (
    <div className="evidence-view">
      <header className="view-heading"><div><span className="eyebrow">Verification register</span><h2>Execution evidence</h2><p>Observed records returned by the server. Model sources and recovery forecasts are separate.</p></div><button className="button button-secondary" onClick={onRefresh} disabled={refreshing}><RefreshCw size={16} className={refreshing ? 'spin' : ''} />{refreshing ? 'Refreshing' : 'Refresh evidence'}</button></header>
      <section className="evidence-connection" aria-label="Generator readiness"><div className="connection-symbol"><PlugZap size={22} /></div><div><h3>Native generator connection</h3><p>{error ?? capabilities?.message ?? 'Waiting for server connection information.'}</p></div><Badge tone={ready ? 'success' : 'warning'} dot>{error ? 'Unavailable' : capabilities ? ready ? 'Ready' : 'Not configured' : 'Unknown'}</Badge></section>
      <div className="evidence-totals"><span><strong>{evidence.length}</strong> server records received</span><span><strong>{evidence.filter(item => item.kind !== 'synthetic').length}</strong> non-synthetic records</span><span><strong>{evidence.filter(item => item.kind === 'synthetic').length}</strong> synthetic records</span></div>
      {error && evidence.length > 0 && <div className="inline-alert" role="alert">Refresh failed. Records below are from the last successful response, not a live view.</div>}
      {!selected ? <EmptyState icon={FileSearch} title={error ? 'Evidence is unavailable' : 'No proof evidence received'} action={<button className="button button-secondary" onClick={onRefresh} disabled={refreshing}><RefreshCw size={15} />Check server again</button>}>
        {error ? 'The API could not be reached. No native execution or ERP capture can be verified.' : 'The server has not returned a native node test, ERP capture, or synthetic evidence record. No successful run is implied.'}
      </EmptyState> : <div className="evidence-register">
        <nav className="evidence-record-list" aria-label="Evidence records">{evidence.map(item => {
          const kind = evidenceKinds[item.kind]
          const Icon = kind.icon
          return <button key={item.id} className={`evidence-record ${selected.id === item.id ? 'is-selected' : ''}`} onClick={() => setSelectedId(item.id)} aria-pressed={selected.id === item.id}><Icon size={20} /><span><Badge tone={item.kind === 'synthetic' ? 'warning' : 'link'}>{kind.label}</Badge><strong>{item.title}</strong><time dateTime={item.observedAt}>{dateTime(item.observedAt)}</time></span></button>
        })}</nav>
        <section className="evidence-record-detail" aria-labelledby="evidence-detail-title"><div className="section-heading"><Badge tone={selected.kind === 'synthetic' ? 'warning' : 'link'}>{evidenceKinds[selected.kind].label}</Badge>{url && <a href={url} target="_blank" rel="noopener noreferrer" className="button button-secondary">Open workflow<ArrowUpRight size={15} /></a>}</div><h3 id="evidence-detail-title">{selected.title}</h3><div className="record-provenance"><span className="mono">{selected.id}</span><span>Observed <time dateTime={selected.observedAt}>{dateTime(selected.observedAt)}</time></span></div><dl className="evidence-details">{Object.entries(selected.details).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{typeof value === 'boolean' ? value ? 'true' : 'false' : String(value)}</dd></div>)}</dl>{!Object.keys(selected.details).length && <p className="muted">This record contains no detail fields.</p>}<div className="boundary-note"><ShieldCheck size={16} /><span>{selected.kind === 'synthetic' ? 'Synthetic evidence is not proof of a live system operation.' : 'This record supports only the observation described above. It does not establish a completed end-to-end recovery or business approval.'}</span></div></section>
      </div>}
      <footer className="evidence-footer"><ShieldCheck size={17} /><p>Reviewing a blueprint records model review only. Business approval, ERP execution, and measured outcomes require their own evidence.</p></footer>
    </div>
  )
}