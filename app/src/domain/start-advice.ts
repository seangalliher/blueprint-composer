import type { Blueprint } from './contracts'
import type { starts } from './workflow-start'

type Kind = keyof typeof starts
export type StartAdvice = {
  kind: Kind
  reason: string
  references: string[]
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
  return found
}

export function suggestStart(b: Blueprint): StartAdvice {
  const trigger = b.nodes.find(n => n.kind === 'trigger')
  const refs = new Set<string>()
  const candidates = new Set<Kind>()
  let uncertain = false
  const fallback = (reason: string): StartAdvice => ({ kind: 'manual', reason, references: [...refs].slice(0, 3) })
  for (const source of b.sources) {
    if (source.kind !== 'requirement' || !trigger?.evidenceIds.includes(source.id)) continue
    const lines = source.text.slice(0, 8000).split(/\r?\n/, 80)
    let intake = true
    let firstNumbered = true
    for (const [i, raw] of lines.entries()) {
      const line = raw.trim().replace(/^(?:[-*]|\d+[.)])\s+/, '').slice(0, 360)
      if (!line || line.startsWith('#')) continue
      const numbered = firstNumbered && /^\s*1[.)]\s+/.test(raw)
      if (numbered) firstNumbered = false
      if (!numbered && !intake && !/^(?:trigger|schedule|workflow start|start condition)\s*:/i.test(line)) continue
      intake = false
      const found = signals(line)
      if (raw.trim().length > 360 && found.size) uncertain = true
      const restricted = /\b(?:do not|don't|must not|never|cannot|can't|no)\s+(?:automate|schedule|subscribe|trigger|start|automation|subscription)\b/i.test(line)
      if (!found.size && !restricted) continue
      if (restricted) uncertain = true
      refs.add(source.title.slice(0, 90) + ' · line ' + (i + 1))
      if (/\b(?:no|not|never|without|avoid|except|instead|optional|disabled|formerly|used to)\b/i.test(line)) uncertain = true
      for (const kind of found) candidates.add(kind)
    }
  }
  if (uncertain || candidates.size > 1)
    return fallback('The source mentions alternatives or a restriction. Confirm the start with the process owner before choosing automation.')
  const [kind] = candidates
  if (kind) return { kind, reason: reasons[kind], references: [...refs].slice(0, 3) }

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
