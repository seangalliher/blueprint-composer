/* oxlint-disable react/only-export-components -- this module also exports helpers that tests and sibling views use, so Fast Refresh reloads it instead of hot-updating */
import { PdfLineEvidence } from './PdfLineEvidence'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ArrowUpRight, Check, ChevronDown, CircleAlert, FilePlus2, FileText, LoaderCircle, Pause, Play, Plus, RefreshCw, Sparkles, Trash2, Upload } from 'lucide-react'
import type { Blueprint, BootstrapData, EvidenceSource, GenerationJob, GenerationRequest } from '../domain/contracts'
import { generationDocumentsError, MAX_DOCUMENTS, MAX_DOCUMENT_BINARY_BYTES, MAX_DOCUMENT_CHARACTERS, MAX_DOCUMENT_UTF8_BYTES } from '../domain/generation-limits'
import { passageContext } from '../domain/document-set'
import { Badge, IconButton, Modal } from '../ui/Controls'
import { dateTime, errorMessage, requestJson, safeHttpUrl } from '../ui/workbench'

export type JobObservation = Pick<GenerationJob, 'status' | 'stage' | 'updatedAt'>
export type SourceTextDraft = { title: string; text: string; open: boolean }

interface SourcesDrawerProps {
  mode?: 'inspect' | 'stage'
  blueprint?: Blueprint
  onStage?: () => void
  request: GenerationRequest
  reservedDocuments?: EvidenceSource[]
  textDraft: SourceTextDraft
  onTextDraftChange: (draft: SourceTextDraft) => void
  onRequestChange: (request: GenerationRequest) => void
  initialSourceId?: string
  referenceSource?: EvidenceSource
  capabilities: BootstrapData['capabilities'] | null
  connectionError: string | null
  job: GenerationJob | null
  observations: JobObservation[]
  requestError: string | null
  submitting: boolean
  monitoring: boolean
  onGenerate: () => void
  onExtract: () => void
  onHostBlueprintGenerated?: (blueprint: Blueprint, corrected:boolean) => void
  onRetry: () => void
  onMonitor: (monitor: boolean) => void
  onReconnect: () => void
  onClose: () => void
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

type BinarySource = Pick<EvidenceSource,'text'|'structure'>
export async function extractBinaryRequirementFile(file: File): Promise<BinarySource> {
  if (file.size === 0) throw new Error(`${file.name}: the document is empty.`)
  if (file.size > MAX_DOCUMENT_BINARY_BYTES) {
    throw new Error(`${file.name}: the maximum file size for PDF and Word documents is ${(MAX_DOCUMENT_BINARY_BYTES / (1024 * 1024)).toFixed(0)} MiB.`)
  }
  const contentBase64 = bytesToBase64(new Uint8Array(await file.arrayBuffer()))
  const extracted = await requestJson<BinarySource>('/api/documents/extract', {
    method: 'POST',
    body: JSON.stringify({ filename: file.name, contentBase64 }),
  })
  if (typeof extracted.text !== 'string' || !extracted.text.trim()) {
    throw new Error(`${file.name}: no readable text was extracted from this document.`)
  }
  return { text: extracted.text, ...(extracted.structure ? {structure: extracted.structure} : {}) }
}

export async function readRequirementFiles(
  files: File[],
  existing: EvidenceSource[],
  extractBinary: (file: File) => Promise<string | BinarySource> = extractBinaryRequirementFile,
): Promise<EvidenceSource[]> {
  if (files.length + existing.length > MAX_DOCUMENTS) throw new Error(`Up to ${MAX_DOCUMENTS} documents are allowed, including catalog metadata.`)
  const documents = await Promise.all(files.map(async file => {
    if (file.name.length > 240) throw new Error('Document filenames must be at most 240 characters.')
    if (/\.(pdf|docx)$/i.test(file.name)) {
      const content = await extractBinary(file)
      return { id: `source-${crypto.randomUUID()}`, title: file.name, ...(typeof content === 'string' ? {text:content} : content), kind: 'requirement', provenance: 'user' } satisfies EvidenceSource
    }
    if (!/\.(txt|md)$/i.test(file.name)) throw new Error(`${file.name}: only .txt, .md, .pdf, and .docx documents are supported.`)
    if (file.size > MAX_DOCUMENT_UTF8_BYTES) throw new Error(`${file.name}: the maximum file size for UTF-8 text is ${MAX_DOCUMENT_UTF8_BYTES.toLocaleString('en-US')} bytes. The request limit is ${MAX_DOCUMENT_CHARACTERS.toLocaleString('en-US')} characters total.`)
    let content: string
    try { content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) }
    catch { throw new Error(`${file.name}: the document must be valid UTF-8 text.`) }
    if (!content.trim() || content.includes('\0')) throw new Error(`${file.name}: the document must contain readable, nonempty text.`)
    return { id: `source-${crypto.randomUUID()}`, title: file.name, text: content, kind: 'requirement', provenance: 'user' } satisfies EvidenceSource
  }))
  const error = generationDocumentsError([...existing, ...documents])
  if (error) throw new Error(error)
  return documents
}

export function SourcesDrawer({ mode = 'inspect', blueprint, onStage, request, reservedDocuments = [], textDraft, onTextDraftChange, onRequestChange, initialSourceId, referenceSource, capabilities, connectionError, job, observations, requestError, submitting, monitoring, onGenerate, onExtract, onHostBlueprintGenerated, onRetry, onMonitor, onReconnect, onClose }: SourcesDrawerProps) {
  const readOnly = mode === 'inspect'
  const documents = readOnly ? blueprint?.sources ?? [] : request.documents
  const [selectedSourceId, setSelectedSourceId] = useState(initialSourceId ?? documents[0]?.id ?? '')
  const { title, text, open: addingText } = textDraft
  const setAddingText = (open: boolean) => onTextDraftChange({ ...textDraft, open })
  const [uploading, setUploading] = useState(false)
  const [inputError, setInputError] = useState<string | null>(null)
  const [generatorChoice, setGeneratorChoice] = useState<'local-parser' | 'copilot-host' | 'copilot-studio'>('copilot-studio')
  const [hostStatus, setHostStatus] = useState<{ available: boolean; consentDisclosure: string; consent: { accepted: boolean; acknowledgedDisclosure: boolean } } | null>(null)
  const [hostCredentialSource, setHostCredentialSource] = useState('')
  const [hostBusy, setHostBusy] = useState(false)
  const [hostError, setHostError] = useState<string | null>(null)
  const hostAbortRef = useRef<AbortController | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  const latestRequest = useRef(request)
  useEffect(() => { latestRequest.current = request }, [request])
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      hostAbortRef.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (readOnly || generatorChoice !== 'copilot-host') return
    const controller = new AbortController()
    void fetch('/api/agent-host/status', { signal: controller.signal })
      .then(res => (res.ok ? res.json() : null))
      .then(data => { if (data && !controller.signal.aborted && alive.current) setHostStatus(data) })
      .catch(() => undefined)
    return () => controller.abort()
  }, [readOnly, generatorChoice])
  // oxlint-disable-next-line react/set-state-in-effect, react/exhaustive-deps -- the selection restarts when another source set is shown, not when sources are added to the same one
  useEffect(() => { setSelectedSourceId(initialSourceId ?? documents[0]?.id ?? '') }, [initialSourceId, mode, blueprint?.id, blueprint?.version])
  const selectedSource = documents.find(source => source.id === selectedSourceId) ?? (referenceSource?.id === selectedSourceId ? referenceSource : undefined)
  const context = readOnly && blueprint?.generator === 'local-parser' && selectedSource
    ? passageContext(blueprint.sources, selectedSource) : undefined
  const url = safeHttpUrl(selectedSource?.url)
  const running = job?.status === 'queued' || job?.status === 'running'
  const busy = submitting || running || uploading || hostBusy
  const ready = capabilities?.generatorReady === true && !connectionError
  const inputDocuments = [...reservedDocuments, ...request.documents]
  const limitError = generationDocumentsError(inputDocuments)
  const validInput = request.name.trim().length > 0 && request.domain.trim().length > 0 && request.documents.length > 0 && !limitError

  async function updateHostConsent(accepted: boolean) {
    setHostError(null)
    try {
      const response = await fetch('/api/agent-host/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accepted, acknowledgedDisclosure: accepted, disclosureVersion:2 }),
      })
      if (!response.ok) throw new Error('Could not update Copilot host consent.')
      const data = await response.json() as { consent: { accepted: boolean; acknowledgedDisclosure: boolean }; consentDisclosure: string }
      if (alive.current) {
        setHostStatus(current => current ? { ...current, consent: data.consent, consentDisclosure: data.consentDisclosure } : null)
      }
    } catch (failure) {
      if (alive.current) setHostError(failure instanceof Error ? failure.message : 'Could not update consent.')
    }
  }

  async function generateWithHost() {
    if (!validInput || busy || !hostStatus?.consent.accepted) return
    hostAbortRef.current?.abort()
    const controller = new AbortController()
    hostAbortRef.current = controller
    setHostBusy(true)
    setHostError(null)
    try {
      const payload = {
        ...latestRequest.current,
        ...(hostCredentialSource.trim() ? { credentialSource: hostCredentialSource.trim() } : {}),
      }
      const response = await fetch('/api/agent-host/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      const body = await response.json().catch(() => ({})) as { blueprint?: Blueprint; error?: string }
      if (!response.ok || !body.blueprint) {
        throw new Error((response.headers.get('X-Composer-Correction')==='1'?'A second answer was requested in this session. ':'')+(body.error ?? 'Copilot host generation failed.'))
      }
      if (alive.current) onHostBlueprintGenerated?.(body.blueprint,response.headers.get('X-Composer-Correction')==='1')
    } catch (failure) {
      if (!controller.signal.aborted && alive.current) {
        setHostError(failure instanceof Error ? failure.message : 'Copilot host generation failed.')
      }
    } finally {
      if (hostAbortRef.current === controller) hostAbortRef.current = null
      if (alive.current) {
        setHostBusy(false)
      }
    }
  }

  const addText = () => {
    if (readOnly || busy || !title.trim() || !text.trim()) return
    const source: EvidenceSource = { id: `source-${crypto.randomUUID()}`, title: title.trim(), text, kind: 'requirement', provenance: 'user' }
    const error = generationDocumentsError([...inputDocuments, source])
    if (error) { setInputError(error); return }
    onRequestChange({ ...request, documents: [...request.documents, source] })
    setSelectedSourceId(source.id)
    onTextDraftChange({ title: '', text: '', open: false })
    setInputError(null)
  }

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (readOnly || busy || !files.length) return
    setInputError(null)
    setUploading(true)
    try {
      const documents = await readRequirementFiles(files, [...reservedDocuments, ...latestRequest.current.documents])
      if (!alive.current) return
      const error = generationDocumentsError([...reservedDocuments, ...latestRequest.current.documents, ...documents])
      if (error) throw new Error(error)
      onRequestChange({ ...latestRequest.current, documents: [...latestRequest.current.documents, ...documents] })
      setSelectedSourceId(documents[0].id)
    } catch (error) {
      if (alive.current) setInputError(errorMessage(error))
    } finally {
      if (alive.current) setUploading(false)
    }
  }

  return (
    <Modal title={readOnly ? 'Blueprint sources' : 'Generate blueprint'} titleId="sources-drawer-title" onClose={() => { if (!uploading) { hostAbortRef.current?.abort(); onClose() } }} className="source-drawer">
      <div className="drawer-body">
        {readOnly ? <section className="source-inspection-context" aria-label="Source revision"><Badge>Read only</Badge><h3>{blueprint?.name ?? 'No blueprint selected'}</h3>{blueprint && <p>Blueprint v{blueprint.version} / {documents.length} retained sources</p>}<p>Source references are not evidence of business execution.</p></section> : <section className="connection-strip" aria-label="Native generator connection">
          <span className={`connection-symbol ${ready ? 'is-ready' : ''}`}><Sparkles size={20} /></span>
          <div><div className="section-heading"><strong>Copilot Studio generator</strong><Badge tone="neutral" dot>{connectionError ? 'Unavailable' : capabilities ? ready ? 'Generator configured' : 'Not configured' : 'Checking configuration'}</Badge></div>
            <p>{connectionError ?? capabilities?.message ?? 'Waiting for the bootstrap response.'}</p></div>
          {connectionError && <IconButton label="Retry API connection" onClick={onReconnect}><RefreshCw size={16} /></IconButton>}
        </section>}
        {!readOnly && <div className="generation-fields"><label className="field">Blueprint name<input value={request.name} onChange={event => onRequestChange({ ...request, name: event.target.value })} maxLength={160} disabled={busy} required /></label><label className="field">Process domain<input value={request.domain} onChange={event => onRequestChange({ ...request, domain: event.target.value })} maxLength={160} disabled={busy} required /></label></div>}
        <div className="section-heading source-list-heading"><h3>{readOnly ? 'Source evidence' : 'Generation inputs'} <span className="count">{documents.length}</span></h3>{!readOnly && <div className="tool-group"><IconButton label="Add requirement text" onClick={() => setAddingText(!addingText)} aria-expanded={addingText} disabled={busy || inputDocuments.length >= MAX_DOCUMENTS}><Plus size={17} /></IconButton><IconButton label="Upload .txt, .md, .pdf, or .docx documents" aria-describedby="source-upload-limits" onClick={() => fileInput.current?.click()} disabled={busy || inputDocuments.length >= MAX_DOCUMENTS}>{uploading ? <LoaderCircle size={17} className="spin" /> : <Upload size={17} />}</IconButton></div>}</div>
        {!readOnly && <><p id="source-upload-limits" className="field-hint">UTF-8 .txt, .md, .pdf, or .docx (extracted locally with page/paragraph anchors, up to 5 MiB binary) / up to {MAX_DOCUMENTS} documents / {MAX_DOCUMENT_CHARACTERS.toLocaleString('en-US')} characters total, including catalog metadata. {inputDocuments.reduce((total, source) => total + source.text.length, 0).toLocaleString('en-US')} characters staged.</p><input ref={fileInput} type="file" accept=".txt,.md,.pdf,.docx,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple className="sr-only" tabIndex={-1} aria-label="Upload requirement documents" aria-describedby="source-upload-limits" onChange={event => void upload(event)} disabled={busy} /></>}
        {!readOnly && limitError && <div className="inline-alert" role="alert">{limitError} Remove inputs before generation.</div>}
        {inputError && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{inputError}</span></div>}
        {!readOnly && addingText && <section className="text-entry">
          <label className="field">Document title<input value={title} onChange={event => onTextDraftChange({ ...textDraft, title: event.target.value })} maxLength={160} placeholder="Customer promise requirements" disabled={busy} /></label>
          <div className="field"><label htmlFor="generation-requirement-text">Requirement text</label><textarea id="generation-requirement-text" rows={5} value={text} onChange={event => onTextDraftChange({ ...textDraft, text: event.target.value })} maxLength={MAX_DOCUMENT_CHARACTERS} placeholder="When a quality hold is raised, identify affected customer orders..." disabled={busy} /></div>
          <div className="form-actions"><button className="button button-primary" onClick={addText} disabled={!title.trim() || !text.trim() || busy}><FilePlus2 size={15} />Add document</button><button className="button button-quiet" onClick={() => onTextDraftChange({ title: '', text: '', open: false })}>Cancel</button></div>
        </section>}
        <div className="document-list" aria-label={readOnly ? 'Retained source documents' : 'Generation input documents'}>
          {documents.map(source => <div className={`document-row ${selectedSource?.id === source.id ? 'is-selected' : ''}`} key={source.id}>
            <button onClick={() => setSelectedSourceId(source.id)} aria-pressed={selectedSource?.id === source.id}><FileText size={17} /><span><strong>{source.title}</strong><small>{source.kind} <span aria-hidden="true">/</span> {source.text.length.toLocaleString()} characters</small></span><Badge tone={source.provenance === 'synthetic' ? 'warning' : 'neutral'}>{source.provenance}</Badge></button>
            {!readOnly && <IconButton label={`Remove ${source.title} from generation inputs`} disabled={busy} onClick={() => { const remaining = request.documents.filter(item => item.id !== source.id); onRequestChange({ ...request, documents: remaining }); if (selectedSourceId === source.id) setSelectedSourceId(remaining[0]?.id ?? '') }}><Trash2 size={14} /></IconButton>}
          </div>)}
          {!documents.length && <div className="document-empty"><FileText size={24} /><p>{readOnly ? 'No retained sources in this blueprint revision.' : 'No generation inputs.'}</p>{!readOnly && <button className="text-button" disabled={busy} onClick={() => setAddingText(true)}><Plus size={14} />Add requirement text</button>}</div>}
        </div>
        {selectedSourceId && !selectedSource && <p className="inline-alert" role="alert">The requested source is not available in this revision.</p>}
        {selectedSource && <section className="source-preview" aria-label="Selected source text">
          <header className="section-heading"><h3>{selectedSource.title}</h3>{url && <a href={url} target="_blank" rel="noopener noreferrer" className="icon-button" aria-label={`Open public source: ${selectedSource.title}`} title="Open original source"><ArrowUpRight size={17} /></a>}</header>
          <div className="source-metadata"><Badge>{selectedSource.kind}</Badge><span className="mono">{selectedSource.id}</span></div>
          {(readOnly || !request.documents.some(source => source.id === selectedSource.id)) && <Badge tone="link">Reference only / not a generation input</Badge>}
          {context?.location && <p className="field-hint">{context.location}</p>}
          <pre tabIndex={0}>{selectedSource.text}</pre>
          {context?.observation && <PdfLineEvidence observation={context.observation} />}
          {context?.nested?.map(cell => <details key={selectedSource.id + '-' + cell.column} className="source-context">
            <summary>Inspect nested evidence in column {cell.column + 1}</summary>
            {cell.parts.map((part,index) => <p key={index}>
              <strong>{part.path.length ? part.path.map(([t,r,c]) => 'Table ' + t + ', row ' + r + ', cell ' + c).join(' → ') : 'Outer cell'}</strong>
              {' · '}{part.text}
            </p>)}
          </details>)}
          {context && (context.before.length > 0 || context.after.length > 0) && <details key={selectedSource.id} className="source-context">
            <summary>Show surrounding lines in {context.title}</summary>
            {context.before.map(row => <p key={row.line}>Line {row.line} · {row.text}</p>)}
            <p><strong>{context.start === context.end ? 'Line ' + context.start : 'Lines ' + context.start + '–' + context.end} · Cited passage</strong></p>
            {context.after.map(row => <p key={row.line}>Line {row.line} · {row.text}</p>)}
          </details>}
        </section>}
        {!readOnly && (job || submitting || requestError) && <section className="generation-job" aria-label="Generation job status" aria-live="polite">
          <div className="section-heading"><h3>{submitting ? 'Submitting generation request' : 'Generation job'}</h3>{job && <Badge tone={job.status === 'succeeded' ? 'success' : job.status === 'failed' ? 'danger' : 'accent'}>{job.status}</Badge>}</div>
          {submitting && <p className="icon-line"><LoaderCircle size={16} className="spin" />Waiting for the server to acknowledge the request.</p>}
          {job && <><p className="mono job-id">{job.id}</p><p className="job-current-stage">{job.stage}</p>
            <ol className="job-observations">{observations.map((observation, index) => <li key={`${observation.updatedAt}-${index}`}><span className="observation-marker">{observation.status === 'succeeded' ? <Check size={12} /> : <span className="status-dot" />}</span><span>{observation.stage}</span><time dateTime={observation.updatedAt}>{dateTime(observation.updatedAt)}</time></li>)}</ol>
            <p className="field-hint">Stages above are observations returned by the server.</p>
            {running && <div className="monitoring-control"><p>{monitoring ? 'Monitoring server status. Server cancellation is not supported by this API.' : 'Monitoring paused. The server job may still be running.'}</p><button className="button button-secondary" onClick={() => onMonitor(!monitoring)}>{monitoring ? <Pause size={14} /> : <Play size={14} />}{monitoring ? 'Stop monitoring' : 'Resume monitoring'}</button></div>}
          </>}
          {(requestError || job?.error) && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{requestError ?? job?.error}</span></div>}
          {(job?.status === 'failed' || (requestError && !running)) && <button className="button button-secondary" onClick={onRetry} disabled={!ready || submitting}><RefreshCw size={15} />Retry generation</button>}
        </section>}
      </div>
      <footer className="drawer-footer">
        {readOnly ? <><button className="button button-primary" onClick={onStage} disabled={!onStage || !documents.length || busy}><FilePlus2 size={16} />Stage for generation</button><p>No sources are staged by opening this drawer.</p></> : <>
          <fieldset className="generator-selector" aria-label="Blueprint generator">
            <legend>Generator</legend>
            <div className="tool-group">
              <label><input type="radio" name="pbc-generator" value="local-parser" checked={generatorChoice === 'local-parser'} disabled={busy} onChange={() => setGeneratorChoice('local-parser')} /> Local parser (offline)</label>
              <label><input type="radio" name="pbc-generator" value="copilot-host" checked={generatorChoice === 'copilot-host'} disabled={busy} onChange={() => setGeneratorChoice('copilot-host')} /> Copilot agent host (prose)</label>
              <label><input type="radio" name="pbc-generator" value="copilot-studio" checked={generatorChoice === 'copilot-studio'} disabled={busy} onChange={() => setGeneratorChoice('copilot-studio')} /> Copilot Studio browser</label>
            </div>
          </fieldset>
          {generatorChoice === 'copilot-host' && (
            <div className="boundary-note boundary-note-stack">
              <p>{hostStatus?.consentDisclosure ?? 'Document content is sent to GitHub Copilot endpoints under your signed-in GitHub account and uses its Copilot entitlement. A validation failure may request one extra answer in the same session and consume additional credits. Declining consent sends nothing.'}</p>
              <label className="review-acknowledgement">
                <input
                  type="checkbox"
                  checked={Boolean(hostStatus?.consent.accepted)}
                  disabled={busy}
                  onChange={event => void updateHostConsent(event.target.checked)}
                />
                <span>Allow sending staged documents from this workspace to the local Copilot agent host ({hostStatus?.available ? 'host detected' : 'start `code agent host` locally'}).</span>
              </label>
              <label className="field">
                Optional turn-scoped GitHub credential source (leave blank if host is signed in; or enter `env` / `gh:&lt;account&gt;`)
                <input
                  type="text"
                  value={hostCredentialSource}
                  disabled={busy}
                  placeholder="env or gh:<github-account>"
                  onChange={event => setHostCredentialSource(event.target.value)}
                />
              </label>
              {hostError && <div className="inline-alert" role="alert"><CircleAlert size={15} /><span>{hostError}</span></div>}
            </div>
          )}
          <div className="generation-primary">
            {generatorChoice === 'local-parser' && (
              <button className="button button-primary" onClick={onExtract} disabled={!validInput || busy}><ListExtractionIcon />Extract steps locally</button>
            )}
            {generatorChoice === 'copilot-host' && (
              <>
                <button
                  className="button button-primary"
                  onClick={() => void generateWithHost()}
                  disabled={!validInput || busy || !hostStatus?.available || !hostStatus?.consent.accepted}
                >
                  {hostBusy ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}
                  {hostBusy ? 'Generating via Copilot host…' : 'Generate verified blueprint (Copilot host)'}
                </button>
                {hostBusy && (
                  <button type="button" className="button button-secondary" onClick={() => hostAbortRef.current?.abort()}>Cancel</button>
                )}
              </>
            )}
            {generatorChoice === 'copilot-studio' && (
              <button className="button button-primary" onClick={onGenerate} disabled={!ready || !validInput || busy}>{submitting || running ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}Generate blueprint</button>
            )}
            {generatorChoice !== 'local-parser' && (
              <button className="button button-secondary" onClick={onExtract} disabled={!validInput || busy}><ListExtractionIcon />Extract steps</button>
            )}
          </div>
          <p><Badge>{generatorChoice}</Badge>Every AI-generated step must cite verbatim quotes from your staged documents. Generation inputs do not change the current blueprint.</p>
        </>}
      </footer>
    </Modal>
  )
}

function ListExtractionIcon() {
  return <ChevronDown size={16} aria-hidden="true" />
}