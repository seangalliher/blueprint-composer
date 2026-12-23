import { useEffect, useState, type FormEvent } from 'react'
import { ArrowUpRight, Check, Cpu, FileText, PencilLine, Plus, RotateCcw } from 'lucide-react'
import type { AgentComplexity, Blueprint, ProcessNode, ProcessNodeEdits } from '../domain/contracts'
import { agentModelById, agentModelCatalog, agentModelLifecycleLabel, agentModelStatus, recommendAgentModel, sameAgentModelSelection } from '../domain/agent-models'
import { ADVISORY_PURPOSES, advisoryInsertionBlocker, advisoryPurposeLabels, type AdvisoryPurpose } from '../domain/review-agents'
import { Badge, IconButton, KindIcon, nodeKinds } from '../ui/Controls'

function changedNodeFields(fields: ProcessNodeEdits, node: ProcessNode): boolean {
  return fields.label.trim() !== node.label || fields.description.trim() !== node.description || fields.lane.trim() !== node.lane
    || !sameAgentModelSelection(fields.agentModel, node.agentModel)
}

export function NodeInspector({ blueprint, node, onApply, onAddReviewAgent, onSource, disabled, onPendingChange, editHint = 'Applying edits creates a draft version. Save it to persist.' }: { blueprint: Blueprint; node: ProcessNode; onApply: (changes: ProcessNodeEdits) => boolean; onAddReviewAgent?: (afterNodeId: string, purpose: AdvisoryPurpose) => boolean; onSource: (id: string) => void; disabled: boolean; onPendingChange?: (pending: boolean) => void; editHint?: string }) {
  const [drafts, setDrafts] = useState<Record<string, ProcessNodeEdits>>({})
  const [purpose, setPurpose] = useState<AdvisoryPurpose>('summarize-evidence')
  const fields = drafts[node.id] ?? { label: node.label, description: node.description, lane: node.lane, ...(node.agentModel ? { agentModel: node.agentModel } : {}) }
  const setFields = (next: typeof fields) => setDrafts(current => ({ ...current, [node.id]: next }))
  const resetFields = () => setDrafts(current => { const next = { ...current }; delete next[node.id]; return next })
  const [tab, setTab] = useState<'details' | 'sources'>('details')
  const changed = changedNodeFields(fields, node)
  const pending = Object.entries(drafts).some(([id, draft]) => {
    const saved = blueprint.nodes.find(step => step.id === id)
    return saved !== undefined && changedNodeFields(draft, saved)
  })
  useEffect(() => {
    onPendingChange?.(pending)
    return () => onPendingChange?.(false)
  }, [onPendingChange, pending])
  const selection = fields.agentModel ?? { mode: 'recommended' as const, complexity: 'auto' as const }
  const recommendation = node.kind === 'agent' ? recommendAgentModel(blueprint, { ...node, ...fields }, selection) : undefined
  const evidence = node.evidenceIds.map(id => ({ id, source: blueprint.sources.find(source => source.id === id) }))
  const reviewBlocker = onAddReviewAgent ? advisoryInsertionBlocker(blueprint, node.id) : 'step'
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (fields.label.trim() && fields.lane.trim() && changed && onApply(fields)) resetFields()
  }
  return (
    <aside className="node-inspector" aria-labelledby="inspector-title">
      <header className="panel-heading"><h2 id="inspector-title">Step inspector</h2><span className="mono muted">{String(blueprint.nodes.findIndex(step => step.id === node.id) + 1).padStart(2, '0')}</span></header>
      <div className="inspector-summary"><span className={`kind-tile kind-${node.kind}`}><KindIcon kind={node.kind} size={20} /></span><div><span className="eyebrow">{nodeKinds[node.kind].label}</span><h3>{node.label}</h3></div></div>
      <div className="inspector-tabs" role="tablist" aria-label="Step inspector sections" onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const next = event.key === 'Home' ? 'details' : event.key === 'End' ? 'sources' : tab === 'details' ? 'sources' : 'details'
        setTab(next)
        event.currentTarget.querySelector<HTMLButtonElement>(`#${next}-tab`)?.focus()
      }}>
        <button role="tab" id="details-tab" aria-controls="step-details" aria-selected={tab === 'details'} tabIndex={tab === 'details' ? 0 : -1} onClick={() => setTab('details')}>Details</button>
        <button role="tab" id="sources-tab" aria-controls="step-sources" aria-selected={tab === 'sources'} tabIndex={tab === 'sources' ? 0 : -1} onClick={() => setTab('sources')}>Sources <span className="count">{evidence.length}</span></button>
      </div>
      {tab === 'details' ? (
        <div role="tabpanel" id="step-details" aria-labelledby="details-tab" className="inspector-body">
          <form onSubmit={submit}>
            <label className="field">Step label<input value={fields.label} onChange={event => setFields({ ...fields, label: event.target.value })} maxLength={180} required disabled={disabled} /></label>
            <label className="field">Responsible role<input value={fields.lane} onChange={event => setFields({ ...fields, lane: event.target.value })} maxLength={120} required disabled={disabled} /></label>
            {recommendation && <fieldset className="agent-model-fields" disabled={disabled}>
              <legend><Cpu size={15} />Agent model</legend>
              <label className="field">Model<select value={selection.mode === 'selected' ? selection.modelId : 'recommended'} onChange={event => setFields({ ...fields, agentModel: event.target.value === 'recommended' ? { mode: 'recommended', complexity: selection.complexity } : { mode: 'selected', complexity: selection.complexity, modelId: event.target.value } })}>
                <option value="recommended">Use recommendation</option>
                {selection.mode === 'selected' && !agentModelById(selection.modelId) && <option value={selection.modelId}>{selection.modelId} (not in catalog)</option>}
                {agentModelCatalog.models.map(model => {
                  const lifecycle = agentModelLifecycleLabel(model)
                  const current = selection.mode === 'selected' && selection.modelId === model.id
                  return <option key={model.id} value={model.id} disabled={agentModelStatus(model) === 'retired' && !current}>{model.label}{model.experimental ? ' (Experimental)' : ''}{lifecycle ? ` (${lifecycle})` : ''}</option>
                })}
              </select></label>
              <label className="field">Task complexity<select value={selection.complexity} onChange={event => setFields({ ...fields, agentModel: { ...selection, complexity: event.target.value as AgentComplexity } })}>
                <option value="auto">Automatic ({recommendation.assessedComplexity})</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
              </select></label>
              <div className="agent-model-recommendation" aria-live="polite">
                <div className="section-heading"><span>Recommended</span><Badge>{recommendation.complexity} complexity</Badge></div>
                <strong>{recommendation.recommendedModel.label}</strong>
                <p>{recommendation.rationale}</p>
              </div>
              <details className="agent-model-reasons"><summary>Recommendation basis</summary>
                <ul>{recommendation.signals.map(signal => <li key={signal.code}>{signal.reason}</li>)}</ul>
                {recommendation.complexitySource === 'user' && <p>Complexity override: {recommendation.complexity}. Automatic assessment: {recommendation.assessedComplexity}.</p>}
                <p>{recommendation.limits}</p>
                <p>Catalog observed {agentModelCatalog.observedOn}. Rules v{recommendation.rulesVersion}.</p>
                <a href={agentModelCatalog.guidanceUrl} target="_blank" rel="noopener noreferrer">Copilot Studio model guidance<ArrowUpRight size={12} /></a>
              </details>
              <p className="field-hint">Heuristic recommendation. Target availability unverified.</p>
              {recommendation.warnings.map(warning => <p className="agent-model-warning" key={warning} role="status">{warning}</p>)}
            </fieldset>}
            <label className="field">Description<textarea value={fields.description} onChange={event => setFields({ ...fields, description: event.target.value })} rows={5} maxLength={6000} disabled={disabled} /></label>
            <div className="form-actions"><button className="button button-primary" type="submit" disabled={!changed || disabled || !fields.label.trim() || !fields.lane.trim()}><Check size={15} />Apply edits</button><IconButton label="Reset unapplied edits" disabled={!changed || disabled} onClick={resetFields}><RotateCcw size={16} /></IconButton></div>
            {changed && <p className="field-hint"><PencilLine size={13} />{editHint}</p>}
          </form>
          {node.instructions && <section className="inspector-section"><h4>Agent instructions</h4><p className="instruction-text">{node.instructions}</p></section>}
          {onAddReviewAgent && reviewBlocker !== 'step' && <section className="inspector-section review-agent-section" aria-labelledby="review-agent-title">
            <h4 id="review-agent-title">Add a review agent</h4>
            <p className="field-hint">A Copilot Studio draft is built from one to four agent steps. An agent after this step reads the evidence and prepares a brief for a reviewer. It takes no action, and no other step changes.</p>
            {reviewBlocker === 'limit'
              ? <p className="field-hint" role="status">This blueprint has four agent steps already, the most that a draft holds.</p>
              : <>
                <label className="field">What it prepares<select value={purpose} onChange={event => setPurpose(event.target.value as AdvisoryPurpose)} disabled={disabled}>
                  {ADVISORY_PURPOSES.map(value => <option key={value} value={value}>{advisoryPurposeLabels[value]}</option>)}
                </select></label>
                <button className="button button-secondary" type="button" disabled={disabled || pending} aria-describedby={pending ? 'review-agent-pending' : undefined} onClick={() => onAddReviewAgent(node.id, purpose)}><Plus size={15} />Add a review agent after this step</button>
                {pending && <p id="review-agent-pending" className="field-hint">Apply or reset your unapplied edits first, so that adding the agent does not hide them.</p>}
              </>}
          </section>}
          <section className="inspector-section"><div className="section-heading"><h4>Source references</h4><Badge>{evidence.length}</Badge></div>
            {evidence.length ? evidence.map(({ id, source }) => <button className="source-reference" key={id} onClick={() => onSource(id)} disabled={!source}><FileText size={15} /><span>{source?.title ?? `Missing source: ${id}`}</span><ArrowUpRight size={14} /></button>) : <p className="muted">No source attached to this step.</p>}
          </section>
          <div className="boundary-note">Source linkage is traceability, not proof that this step has run.</div>
        </div>
      ) : (
        <div role="tabpanel" id="step-sources" aria-labelledby="sources-tab" className="inspector-body">
          {evidence.length ? evidence.map(({ id, source }) => <section className="evidence-excerpt" key={id}>
            <div className="section-heading"><FileText size={16} /><Badge tone={source?.provenance === 'synthetic' ? 'warning' : 'neutral'}>{source?.provenance ?? 'Unresolved'}</Badge></div>
            <h4>{source?.title ?? `Missing source: ${id}`}</h4><p>{source?.text ?? 'This reference does not resolve to a document in this model.'}</p>
            {source && <button className="text-button" onClick={() => onSource(id)}>Open full source<ArrowUpRight size={14} /></button>}
          </section>) : <div className="boundary-note">This step has no supporting source references.</div>}
        </div>
      )}
    </aside>
  )
}