import { markLines } from './blueprint'
import { splitTableRow } from './table-text'
import { sourceRows } from './source-structure'
import type { Blueprint, EvidenceSource } from './contracts'
import type { starts } from './workflow-start'

type Kind = keyof typeof starts
export type StartAdvice = {
  kind: Kind
  reason: string
  references: string[]
  excerpts?: string[]
}

const reasons: Record<Kind, string> = {
  manual: 'A person initiates this work. Confirm who may start it and what evidence they supply.',
  finance: 'Check the business event catalog for the right company. If no event covers this case, consider a scheduled check.',
  event: 'The intake describes an incoming record. Verify the connector event and filter before subscribing.',
  schedule: 'The process has a recurring start. Check the time zone, missed intervals and cost of empty runs.',
  agent: 'An agent requests the work. Define who can call it, what the caller receives and when to stop waiting.',
}

// Match explicit intake language only. Later steps often describe notifications,
// follow-up schedules or an agent inside the workflow rather than a start.
function signals(line: string) {
  const found = new Set<Kind>()
  if (/\b(?:manually|manual(?: trigger| only)?|on demand|user[- ]initiated|at (?:a |the )?user['’]s request)\b/i.test(line)) found.add('manual')
  if (/\b(?:every (?:\d{1,3} )?(?:weekdays?|days?|hours?|minutes?|weeks?|months?|morning|night|monday|tuesday|wednesday|thursday|friday)|on a schedule)\b/i.test(line) ||
      /^(?:(?:trigger|schedule|workflow start|start condition)\s*:\s*)?(?:daily|hourly|weekly|monthly|nightly)\b(?!\s+(?:report|summary|review|statement|invoice|file)\b)/i.test(line)) found.add('schedule')
  if (/\b(?:agent (?:calls|invokes|requests|starts) (?:a |the |this )?(?:workflow|flow|lookup|check|process|status)|called by (?:an? |the )?agent|agent[- ](?:call|triggered))\b/i.test(line)) found.add('agent')
  if (/\bbusiness event\b/i.test(line) && /\b(?:F&O|Finance and Operations|Dynamics 365 Finance|D365FO)\b/i.test(line)) found.add('finance')
  else if (/\b(?:connector event|business event|(?:message|mail|email|file|record|row|ticket|request|order) (?:is )?(?:arrives|received|created|added|uploaded|submitted))\b/i.test(line)) found.add('event')
  if (!found.has('finance') && /\b(?:when|once|whenever|after) (?:an? |the )?(?:vendor |supplier )?invoice (?:arrives|is (?:received|submitted|uploaded|created))\b/i.test(line)) found.add('event')
  return found
}

// A generated page or paragraph marker is not the first business instruction.
// Trust record boundaries only after reconstructing the staged text.
function positions(source: EvidenceSource) {
  const result = new Map<number, string>()
  const tables = source.structure && sourceRows(source.text, source.structure)
  if (!source.structure || !tables) return { markers: result, tables }
  let marker = 0
  for (const record of source.structure.records) {
    result.set(marker, record.position)
    marker += 2 + ('text' in record ? record.text.split(/\r\n?|\n/).length : 1)
  }
  return { markers: result, tables }
}

function restrictedStart(line: string) {
  return /\bonly\s+.{1,80}?\s+(?:may|can|must|is allowed to)\s+(?:start|launch|initiate|trigger|run)\s+(?:(?:the|this) )?(?:workflow|process|intake)\b/i.test(line) ||
    /\b(?:workflow|process|intake)\s+(?:(?:can|may|must)\s+only\s+be|(?:can be|may be|must be|is)\s+only)\s+(?:started|launched|initiated|triggered|run)\b/i.test(line) ||
    /\b(?:automatic|automated)\s+(?:execution|starts?|triggers?|scheduling)\s+(?:(?:is|are)\s+(?:not permitted|not allowed|disabled|prohibited|forbidden)|requires?\s+(?:prior\s+)?approval)\b/i.test(line) ||
    /\b(?:workflow|process|intake)\s+(?:may not|must not|cannot|should not)\s+(?:run|start|launch)\s+automatically\b/i.test(line) ||
    /\b(?:start|launch|trigger|run|initiate)\s+(?:(?:this|the)\s+)?(?:workflow|process|intake)\s+only\s+(?:after|when|if|with)\b/i.test(line)
}

export function suggestStart(b: Blueprint): StartAdvice {
  const trigger = b.nodes.find(n => n.kind === 'trigger')
  const refs = new Set<string>()
  const cautions = new Set<string>()
  const candidates = new Set<Kind>()
  const excerpts = new Map<string,string>()
  function evidence() {
    const references = [...new Set([...cautions,...refs])].slice(0,3)
    return { references, excerpts: references.map(ref=>excerpts.get(ref) ?? '') }
  }
  const fallback = (reason: string): StartAdvice => ({ kind: 'manual', reason, ...evidence() })
  for (const source of b.sources) {
    if (source.kind !== 'requirement' || !trigger?.evidenceIds.includes(source.id)) continue
    const lines = source.text.split(/\r\n?|\n/)
    const marks = markLines(lines)
    const { markers, tables } = positions(source)
    let position = ''
    let intake = true
    let firstNumbered = true
    let fields = false
    let previous: string[] | undefined
    for (const [i, raw] of lines.entries()) {
      const marker = markers.get(i)
      if (marker) {
        position = marker + ' · '
        continue
      }
      if (marks.raw[i] || marks.fenced[i]) {
        fields=false
        previous=undefined
        continue
      }
      const table = tables?.get(i)
      // Markdown needs a field/value header and a separator. An example
      // column, a loose pipe or a pasted step matrix is not an intake form.
      const row = !source.structure ? splitTableRow(raw,true) : undefined
      const separator = row?.length && row.every(cell=>/^:?-+:?$/.test(cell))
      if (!row) fields=false
      else if (separator) fields=row.length===2 && previous?.length===2 &&
        /^(?:field|property|setting|parameter)$/i.test(previous[0]) && /^value$/i.test(previous[1])
      previous=row
      const cells = table?.cells.slice(table.offset) ?? row
      const field = cells?.[0]?.replaceAll('**','').replace(/:$/, '').trim()
      const startField = field && /^(?:trigger|schedule|workflow start|start condition)$/i.test(field)
      // Other cells can be headings, examples or reminders. Only a simple,
      // explicit key/value row can propose a start. Keep restrictions visible.
      const simple = cells?.length === 2 && (table ? !table.layout?.length && !table.nested?.length : fields)
      const input = startField && simple ? field + ': ' + cells[1] : raw
      const line = input.trim().replace(/^(?:[-*]|\d+[.)])\s+/, '').replace(/^#{1,6}\s+/, '').replaceAll('**','')
      if (!line) continue
      const declaration = startField || (!table && /^(?:trigger|schedule|workflow start|start condition)\s*:/i.test(line))
      const heading = raw.trimStart().startsWith('#')
      const numbered = firstNumbered && /^\s*1[.)]\s+/.test(raw)
      if (numbered) firstNumbered = false
      const opening = !table && !row && !heading && (intake || numbered)
      if (!heading) intake = false
      // A later step can prohibit automation without defining a second trigger.
      // Keep ordinary reminder schedules and follow-up actions out of the intake.
      const restriction = /\b(?:do not|don['’]t|must not|never|cannot|can['’]t|no)\s+(?:automatically\s+)?(?:automate|schedule|subscribe|trigger|start|automation|subscription)\b/i.test(line)
      const manualOnly = restrictedStart(line) || /\b(?:manual[- ](?:start|trigger|only)|(?:initiated|started|triggered|launched) manually|(?:automated|automatic) (?:starts?|triggers?|scheduling) (?:is|are) (?:disabled|prohibited|forbidden))\b/i.test(line)
      const concernsStart = /\b(?:intake|workflow|process|automation|subscription|trigger|start)\b/i.test(line)
      const standalone = /^(?:do not|don['’]t|never) (?:automate|schedule|subscribe|trigger|start)[.!]?$/i.test(line)
      if (!opening && !declaration && !manualOnly && !standalone && !(restriction && concernsStart)) continue
      const found = signals(line)
      const uncertain = (startField && !simple) || restriction || (declaration && !found.size) || (manualOnly && !found.has('manual')) ||
        (found.size>0 && (line.length>360 || /\b(?:no|not|never|without|avoid|except|instead|optional|disabled|formerly|used to|don['’]t|can['’]t|cannot)\b/i.test(line)))
      if (!found.size && !uncertain) continue
      const ref = source.title.slice(0, 90) + ' · ' + position + 'line ' + (i + 1)
      if (uncertain || (candidates.size && [...found].some(kind=>!candidates.has(kind)))) cautions.add(ref)
      refs.add(ref)
      const excerpt=line.length>220 ? line.slice(0,217)+'…' : line
      if(!excerpts.has(ref)) excerpts.set(ref,excerpt)
      else if(excerpts.get(ref)!==excerpt) excerpts.set(ref,'Multiple sources share this reference. Check the original documents.')
      for (const kind of found) candidates.add(kind)
    }
  }
  if (cautions.size || candidates.size > 1)
    return fallback('Check the start with the process owner. The source contains a restriction, conflicting instructions or an unclear trigger.')
  const [kind] = candidates
  if (kind) return { kind, reason: reasons[kind], ...evidence() }

  const catalog = b.bpc
  if (catalog && trigger) {
    const name = catalog.bpcProcess || b.name
    refs.add([catalog.bpcAreaTitle.slice(0, 80), catalog.bpcSequenceId, name.slice(0, 90)].filter(Boolean).join(' · '))
    if (/\b(?:period[- ]end|month[- ]end|year[- ]end|periodic|recurring)\b/i.test(name))
      return { kind: 'schedule', reason: 'The catalog describes periodic work. Confirm the business calendar with the owner before scheduling.', references: [...refs] }
    if (catalog.bpcAreaId === 'source-to-pay' && /\binvoices?\b/i.test(name))
      return { kind: 'finance', reason: 'For Dynamics 365 invoice intake, ' + reasons.finance.replace(/^Check/, 'check'), references: [...refs] }
  }
  return fallback('No clear start was found. Ask the owner what initiates a case before choosing automation.')
}
