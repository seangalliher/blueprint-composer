import { pdfReviewIndex, type PdfObservation } from './pdf-review'
import { parseRequirementDocument, STEP_LINE } from './blueprint'
import type { Blueprint } from './contracts'
export const categories = ['Task', 'Rule', 'Approval'] as const
export type Passage = { observation?:PdfObservation & {nextLine:string}; action: string; role: string; kind: (typeof categories)[number]; quote: string }
export function initialPassages(b: Blueprint): Passage[] {
  const observations=pdfReviewIndex(b.sources.find(source=>source.id==='requirement-document')?.structure)
  return b.nodes
    .filter((n) => n.id.startsWith('step-'))
    .map((n) => ({
      observation: observations.get(Number(n.evidenceIds[0]?.match(/^requirement-line-(\d+)$/)?.[1])),
      action: n.label,
      role: n.lane === 'Unassigned' ? '' : n.lane,
      kind: 'Task',
      quote: b.sources.find((s) => s.id === n.evidenceIds[0])?.text ?? '',
    }))
}
// Suggest only explicit subjects and verbs. Never feed a guess into parser replay.
export function candidatePassages(source: string): Passage[] {
  if (/[\x60<>]|~~~/.test(source)) return []
  const headings = [...source.matchAll(/^(?:#{1,6}[ \t]+)?Procedure[ \t]*\r?$/gim)]
  if (headings.length > 1) return []
  let scope = source
  if (headings.length) {
    const rest = source.slice(headings[0].index + headings[0][0].length)
    const stop = rest.search(/^(?:#{1,6}[ \t]+.+|Controls|Exceptions|Records|Related documents|Examples?|References|Appendix|Notes)[ \t]*\r?$/im)
    if (stop < 0 && source.includes('|')) return []
    scope = stop < 0 ? rest : rest.slice(0, stop)
  }
  if (/\||^\s*(?:[-*+•] |\d+[.)] |Step \d+:)/im.test(scope)) return []
  const rows: Passage[] = []
  const actor =
    /^(?:(?:the|an?) )?((?:[A-Z][A-Za-z&-]* ){0,4}(?:clerk|analyst|manager|specialist|controller|reviewer|buyer|operator|inspector|supervisor|lead|planner|accountant|director|engineer|coordinator|officer|auditor|dispatcher)(?: and the (?:[A-Z][A-Za-z&-]* ){0,3}manager)?) (?:then )?((?:(?:must|shall) )?(?:log|read|perform|examine|record|request|submit|prepare|verif(?:y|ies)|check|compare|review|retain|flag|stage|approve|reject|decide|confirm|route|assess|determine|authorize|escalate|inspect|validate|issue|enter|send|reconcile|calculate|explain|propose|trace|apply|draft|hold|applies)s?\b.+)$/i
  const split = headings.length ? /(?<=\])\r?\n|\r?\n(?=[ \t]*\r?\n|\[|#|Page \d+ of )|(?<=[.!?])\s+/ : /\r?\n|(?<=[.!?])\s+/
  for (const part of scope.split(split)) {
    const quote = part.trim()
    if (
      !quote ||
      quote.length > 1200 ||
      /^(?:#|\[)|\b(?:never|unless|not|cannot|ignore|disregard|example)\b/i.test(quote)
    )
      continue
    const sentence = quote.replace(/\s+/g, ' ').replace(
      /^(?:when|after|before|once|if|based on|next|then|finally|first)\b.{0,350}?,\s+(?=(?:the|an?) )/i,
      '',
    )
    const match = actor.exec(sentence)
    if (!match) continue
    const [, role, action] = match
    if (/ and the /i.test(role) && !/^approves?\b/i.test(action)) continue
    const kind = /^(?:(?:must|shall) )?(?:approve|reject|authorize)s?\b/i.test(action)
      ? 'Approval'
      : /^(?:(?:must|shall) )?(?:decide|determine)s?\b/i.test(action)
        ? 'Rule'
        : 'Task'
    rows.push({ quote, role, kind, action: quote.length <= 150 ? quote.replace(/\s+/g, ' ') : '' })
    if (rows.length === 200) break
  }
  return rows
}

// Only suggest from a single, unchanged list item. Keep table roles, wrapped
// lines, evidence pointers and any manual wording out of this shortcut.
export function listSuggestion(row:Passage) {
  if (row.quote.length>1200 || /[\r\n|]/.test(row.quote) || row.observation) return
  const text = row.quote.match(STEP_LINE)?.[1].trim()
  if (!text || text!==row.action || text.length>150 ||
      /\b(?:never|unless|not|cannot|ignore|disregard|example|without|except|skip|no)\b|n['’]t\b|[;`<>]|[.!?]\s/i.test(text)) return
  if (/^Decision:\s+\S/i.test(text)) return {role:'',kind:'Rule' as const}
  const candidates=candidatePassages(text)
  const candidate=candidates[0]
  if (candidates.length!==1 || candidate.quote!==text || candidate.role.length>120 ||
    /\b(?:if|before|after|when|once|then|and|or|each|every|any|only|either|both)\b/i.test(candidate.role)) return
  // A rejection instruction is not by itself an approval request.
  const kind = candidate.kind==='Approval' && /\brejects?\b/i.test(text) ? 'Task' : candidate.kind
  return {role:candidate.role,kind}
}

// The same excerpt can appear at several places. Without source offsets we
// cannot prove which occurrence the reviewer meant. Keep those cues visible.
export function approvalCues(source:string, rows:Passage[]){
  return procedureCues(source,rows).approvals
}

export function procedureCues(source:string, rows:Passage[]){
  const text=source.replace(/\r\n?/g,'\n')
  const spans=rows.flatMap((row,index)=>{
    const quote=row.quote.replace(/\r\n?/g,'\n').trim()
    if(!quote)return []
    const start=text.indexOf(quote)
    if(start<0 || text.indexOf(quote,start+1)>=0)return []
    return [{start,end:start+quote.length,index,kind:row.kind}]
  })
  type Cue = {start:number;end:number;index?:number}
  const approvals:Cue[]=[]
  const restrictions:Cue[]=[]
  for(const match of text.matchAll(/[^\n]+/g)){
    const line=match[0]
    const start=match.index
    for(const sentence of line.matchAll(/.+?(?:[.!?](?=\s|$)|$)/g)){
      const body=sentence[0].trim()
      const approval=/\b(?:approv(?:e[sd]?|al[s]?|ing)|authori[sz](?:e[sd]?|ation)|sign[ -]?off|countersign[s]?)\b/i.test(body)
      const restriction=/\b(?:never|cannot|(?:must|may|do|does|shall|should|can|will)\s+not|not\s+(?:allowed|permitted|authorized|authorised|approved)|prohibited|forbidden|unless|except|only\s+(?:if|when|after|once)|without|on\s+hold|hold\s+until|no\s+(?:payments?|postings?|refunds?|approvals?|credits?|invoices?))\b|n['’]t\b/i.test(body)
      if(!approval && !restriction)continue
      const offset=start+sentence.index+sentence[0].indexOf(body)
      const end=offset+body.length
      const links=spans.filter(s=>s.start<=offset && end<=s.end)
      const cue={start:offset,end,index:links[0]?.index}
      if(approval && !links.some(s=>s.kind==='Approval'))approvals.push(cue)
      if(restriction && !links.some(s=>s.kind==='Rule'))restrictions.push(cue)
    }
  }
  return {approvals,restrictions}
}

export function suggestedRoles(rows:Passage[]) {
  return rows.flatMap((row,index)=>{
    if (row.role.trim()) return []
    const role=listSuggestion(row)?.role
    return role ? [{index,role}] : []
  })
}

export function incompleteStep(row:Pick<Passage,'action'|'role'>) {
  if(!row.action.trim())return 'action'
  if(!row.role.trim() || row.role.trim().toLowerCase()==='unassigned')return 'role'
  return undefined
}

function cell(value: string) {
  return value.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/\s+/g, ' ').trim()
}
export function reconcileProcedure(title: string, source: string, rows: Passage[]) {
  if (!rows.length || rows.length > 200) throw Error('Choose between 1 and 200 steps.')
  const lines = [
    'Human interpretation of the procedure. Excerpts use normalized whitespace. Confirm all controls separately.',
    '',
    '| Step | Classification | Action | Role | Source excerpt |',
    '|---|---|---|---|---|',
  ]
  const original = source.replace(/\r\n?/g, '\n')
  for (const [i, r] of rows.entries()) {
    if (!categories.includes(r.kind) || incompleteStep(r))
      throw Error('Complete action and role for step ' + (i + 1) + '.')
    if (!r.quote.trim() || !original.includes(r.quote.replace(/\r\n?/g, '\n')) || r.quote.length > 1200)
      throw Error('Select a source passage of up to 1,200 characters for step ' + (i + 1) + '.')
    lines.push(
      '| ' +
        (i + 1) +
        ' | ' +
        r.kind +
        ' | ' +
        cell(r.action) +
        ' | ' +
        cell(r.role) +
        ' | ' +
        cell(r.quote) +
        ' |',
    )
  }
  const text = lines.join('\n')
  const parsed = initialPassages(parseRequirementDocument(title, text))
  if (
    parsed.length !== rows.length ||
    rows.some((r, i) => r.action.trim() !== parsed[i].action || r.role.trim() !== parsed[i].role)
  )
    throw Error('Use short, plain wording for each action and role. No changes were saved.')
  return text
}
