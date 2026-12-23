import { recommendAgentModel } from './agent-models'
import { requireValidBlueprint } from './blueprint'
import type { Blueprint, EvidenceSource, NodeKind, ProcessNode } from './contracts'

export interface BlueprintReportOptions {
  /**
   * When the report was produced, as an ISO timestamp. It is shown in the footer, and model retirements are judged as of
   * its date, so the same blueprint and time always give the same file.
   */
  generatedAt: string
}

const kindLabels: Record<NodeKind, string> = {
  trigger: 'Trigger', read: 'Read', agent: 'Agent review', rule: 'Rule', decision: 'Decision', approval: 'Approval', action: 'Action', end: 'End',
}
const generatorLabels: Record<Blueprint['generator'], string> = {
  curated: 'Curated sample',
  'local-parser': 'Extracted from numbered and bulleted requirement lines',
  'copilot-studio': 'Interpreted by a Copilot Studio agent from the provided documents',
  'copilot-host': 'Interpreted by a Copilot host helper agent from the provided documents',
}
const provenanceLabels: Record<EvidenceSource['provenance'], string> = {
  public: 'Public source', synthetic: 'Synthetic example', user: 'Provided by the author',
}
const MAX_QUOTE = 800

const styles = `
:root { color-scheme: light dark; }
body { font: 16px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 60rem; padding: 2rem 1.5rem 3rem; color: CanvasText; background: Canvas; }
h1 { font-size: 1.8rem; line-height: 1.2; margin: 0.25rem 0 0.5rem; }
h2 { font-size: 1.25rem; margin: 2.25rem 0 0.75rem; padding-bottom: 0.25rem; border-bottom: 1px solid GrayText; }
h3 { font-size: 1rem; margin: 1.25rem 0 0.25rem; }
p, ul, ol { margin: 0.5rem 0; }
.eyebrow, .meta, .note, caption, dt { color: GrayText; }
.eyebrow { margin: 0; font-size: 0.85rem; letter-spacing: 0.04em; text-transform: uppercase; }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr)); gap: 0.75rem 1.5rem; margin: 1rem 0 0; }
.facts div { border-top: 1px solid GrayText; padding-top: 0.25rem; }
dt { font-size: 0.8rem; }
dd { margin: 0; font-size: 1.1rem; font-weight: 700; }
table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
caption { text-align: left; padding-bottom: 0.25rem; }
th, td { border: 1px solid GrayText; padding: 0.35rem 0.5rem; text-align: left; vertical-align: top; }
th { font-weight: 700; }
blockquote { margin: 0.25rem 0; padding-left: 0.75rem; border-left: 3px solid GrayText; }
a { color: LinkText; }
.boundary { border: 1px solid GrayText; padding: 0.5rem 0.75rem; margin: 1rem 0; }
@media print {
  body { max-width: none; padding: 0; }
  h2 { break-after: avoid; }
  tr, blockquote, .boundary { break-inside: avoid; }
}
`.trim()

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!)
}

/** A source link is shown only for http and https. Anything else is shown as plain text, never as a link. */
function webLink(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined
  } catch {
    return undefined
  }
}

function shorten(value: string, limit: number): string {
  const text = value.trim().replace(/\s+/g, ' ')
  return text.length <= limit ? text : `${text.slice(0, limit).trimEnd()}...`
}

/**
 * Steps in the order a reader meets them: the trigger first, then breadth-first along the flow so branches sit together,
 * with the end steps last. A validated blueprint has one trigger and reaches every step from it, so each step appears once.
 */
export function orderSteps(blueprint: Blueprint): ProcessNode[] {
  const byId = new Map(blueprint.nodes.map(node => [node.id, node]))
  const queue = blueprint.nodes.filter(node => node.kind === 'trigger')
  const seen = new Set(queue.map(node => node.id))
  for (let index = 0; index < queue.length; index += 1) {
    const node = queue[index]!
    for (const edge of blueprint.edges) {
      const next = edge.from === node.id ? byId.get(edge.to) : undefined
      if (next && !seen.has(next.id)) { seen.add(next.id); queue.push(next) }
    }
  }
  return [...queue.filter(node => node.kind !== 'end'), ...queue.filter(node => node.kind === 'end')]
}

function list(items: string[], empty: string): string {
  return items.length ? `<ul>${items.map(item => `<li>${item}</li>`).join('')}</ul>` : `<p class="note">${escapeHtml(empty)}</p>`
}

/**
 * A single self-contained HTML page that describes one blueprint for a reader who does not use the Composer. It has no
 * script, no external resource and only system colors, so it opens anywhere and prints to PDF from a browser. Every piece
 * of blueprint text is escaped. It reports what the blueprint says and what supports it, and it never claims approval.
 */
export function buildBlueprintReport(blueprint: Blueprint, options: BlueprintReportOptions): string {
  requireValidBlueprint(blueprint)
  const e = escapeHtml
  const steps = orderSteps(blueprint)
  const byId = new Map(blueprint.nodes.map(node => [node.id, node]))
  const stepNumber = new Map(steps.map((step, index) => [step.id, index + 1]))
  const sourceNumber = new Map(blueprint.sources.map((source, index) => [source.id, index + 1]))
  const lanes = [...new Set(steps.map(step => step.lane))]
  const agents = steps.filter(step => step.kind === 'agent')
  const controls = steps.filter(step => step.kind === 'decision' || step.kind === 'approval' || step.kind === 'rule')

  const evidenceLinks = (step: ProcessNode) => step.evidenceIds.map(id => `<a href="#source-${sourceNumber.get(id)}">[${sourceNumber.get(id)}]</a>`).join(' ')
  const nextSteps = (step: ProcessNode) => {
    const edges = blueprint.edges.filter(edge => edge.from === step.id)
    return edges.length ? edges.map(edge => `${edge.label ? `${e(edge.label)}: ` : ''}${stepNumber.get(edge.to)}. ${e(byId.get(edge.to)!.label)}`).join('<br>') : 'End of the process'
  }

  const roleRows = lanes.map(lane => {
    const owned = steps.filter(step => step.lane === lane)
    return `<tr><th scope="row">${e(lane)}</th><td>${owned.map(step => `${stepNumber.get(step.id)}. ${e(step.label)}`).join('<br>')}</td></tr>`
  }).join('')
  const stepRows = steps.map(step => `<tr id="step-${stepNumber.get(step.id)}"><th scope="row">${stepNumber.get(step.id)}</th><td>${e(step.label)}</td><td>${kindLabels[step.kind]}</td><td>${e(step.lane)}</td><td>${e(step.description)}</td><td>${evidenceLinks(step)}</td><td>${nextSteps(step)}</td></tr>`).join('')
  const controlItems = controls.map(step => `<strong>${e(step.label)}</strong> (${kindLabels[step.kind].toLowerCase()}, step ${stepNumber.get(step.id)}, ${e(step.lane)}): ${e(step.description)} Evidence: ${evidenceLinks(step)}`)
  const agentRows = agents.map(step => {
    const recommendation = recommendAgentModel(blueprint, step, undefined, options.generatedAt)
    const model = recommendation.effectiveModel?.label ?? (recommendation.selection.mode === 'selected' ? recommendation.selection.modelId : 'Unavailable')
    return `<tr><th scope="row">${stepNumber.get(step.id)} ${e(step.label)}</th><td>${e(model)}</td><td>${recommendation.selection.mode === 'selected' ? 'Selected by the author' : 'Recommended starting point'}</td><td>${e(recommendation.complexity)}</td><td>${recommendation.warnings.length ? recommendation.warnings.map(warning => e(warning)).join('<br>') : '<span class="note">None</span>'}</td></tr>`
  }).join('')
  const sourceItems = blueprint.sources.map((source, index) => {
    const href = webLink(source.url)
    return `<li id="source-${index + 1}"><strong>[${index + 1}] ${e(source.title)}</strong> <span class="note">${e(source.kind)} / ${provenanceLabels[source.provenance]}</span>${href ? `<br><a href="${e(href)}" rel="noopener noreferrer">${e(href)}</a>` : source.url ? `<br><span class="note">${e(source.url)}</span>` : ''}<blockquote>${e(shorten(source.text, MAX_QUOTE))}</blockquote></li>`
  }).join('')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="generator" content="Process Blueprint Composer">
<title>${e(blueprint.name)} - process blueprint report</title>
<style>
${styles}
</style>
</head>
<body>
<main>
<header>
<p class="eyebrow">Process blueprint report</p>
<h1>${e(blueprint.name)}</h1>
<p class="meta">${e(blueprint.domain)} / Blueprint v${blueprint.version} / ${blueprint.reviewStatus === 'reviewed' ? 'Reviewed' : 'Draft'} / ${generatorLabels[blueprint.generator]}</p>
</header>
<section aria-labelledby="summary">
<h2 id="summary">Summary</h2>
<p>${e(blueprint.summary)}</p>
<dl class="facts">
<div><dt>Steps</dt><dd>${steps.length}</dd></div>
<div><dt>Roles</dt><dd>${lanes.length}</dd></div>
<div><dt>Agent review steps</dt><dd>${agents.length}</dd></div>
<div><dt>Decisions, approvals and rules</dt><dd>${controls.length}</dd></div>
<div><dt>Sources</dt><dd>${blueprint.sources.length}</dd></div>
</dl>
<p class="boundary">${blueprint.reviewStatus === 'reviewed' ? 'A person recorded a review of this blueprint in the Composer. That is not business approval.' : 'This blueprint has not been reviewed.'} Nothing in it has been executed, published or connected to a business system.</p>
</section>
<section aria-labelledby="roles">
<h2 id="roles">Roles</h2>
<table>
<caption>Steps by role</caption>
<thead><tr><th scope="col">Role</th><th scope="col">Steps</th></tr></thead>
<tbody>${roleRows}</tbody>
</table>
</section>
<section aria-labelledby="steps">
<h2 id="steps">Process steps</h2>
<table>
<caption>Steps in the order the process reaches them</caption>
<thead><tr><th scope="col">No.</th><th scope="col">Step</th><th scope="col">Type</th><th scope="col">Role</th><th scope="col">What happens</th><th scope="col">Evidence</th><th scope="col">Next</th></tr></thead>
<tbody>${stepRows}</tbody>
</table>
</section>
<section aria-labelledby="controls">
<h2 id="controls">Decisions, approvals and rules</h2>
${list(controlItems, 'This blueprint has no decision, approval or rule steps.')}
</section>
<section aria-labelledby="agents">
<h2 id="agents">Agent review steps</h2>
${agents.length ? `<p>These are the steps a Copilot Studio review draft would run as inline agents. The model is a starting point, not a measured best choice, and it is checked against the target environment when a draft is created.</p>
<table>
<caption>Agent steps and their model choices</caption>
<thead><tr><th scope="col">Step</th><th scope="col">Model</th><th scope="col">How chosen</th><th scope="col">Complexity</th><th scope="col">Notes</th></tr></thead>
<tbody>${agentRows}</tbody>
</table>` : '<p class="note">This blueprint has no agent review steps.</p>'}
</section>
<section aria-labelledby="assumptions">
<h2 id="assumptions">Assumptions and open questions</h2>
${list(blueprint.assumptions.map(assumption => e(assumption)), 'No assumptions are recorded.')}
</section>
<section aria-labelledby="evidence">
<h2 id="evidence">Evidence</h2>
<ol>${sourceItems}</ol>
</section>
<footer>
<h2>About this report</h2>
<p class="note">Generated ${e(options.generatedAt)} by Process Blueprint Composer from blueprint ${e(blueprint.id)} version ${blueprint.version}. It describes what the blueprint says and the sources linked to each step. It does not verify the sources, and it is not an approval, an audit or a record that any step ran.</p>
</footer>
</main>
</body>
</html>
`
}
