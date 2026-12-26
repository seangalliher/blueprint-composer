import { ownerReferences,type TreeEntry } from '../domain/object-tree'
import { SupplierSample } from './SupplierSample'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  Bot,
  Blocks,
  GraduationCap,
  Network,
  UserRound,
  Workflow,
  ChevronRight,
} from 'lucide-react'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import type { Strategy } from '../domain/strategy'

const modes = {
  Processes: Network,
  People: UserRound,
  'AI agents': Bot,
  Workflows: Workflow,
  Apps: Blocks,
  Skills: GraduationCap,
}
type Mode = keyof typeof modes
export type IndexPlace = { mode: Mode; process: string; title: string; step?: string; workflowUrl?:string; relation?:string }
type Entry = {
  existing?:TreeEntry['existing']
  p: ManagedProcess
  b?: Blueprint
  s?: Strategy
  valid: boolean
  name: string
  links: { type: string; asset: { name: string }; step: string }[]
}
type Item = {
  title: string
  detail: string
  step?: string
  workflow?: boolean
  workflowUrl?:string
  relation?:string
  missing?: boolean
}

function items(e: Entry, mode: Mode): Item[] {
  if (mode === 'Processes')
    return [
      {
        title: e.p.name,
        detail:
          e.valid && e.s
            ? e.s.objective
            : e.s
              ? 'Review previous strategy'
              : 'Strategy not set',
      },
    ]
  const rows: Item[] = []
  const nodes = new Map(e.b?.nodes.map((n) => [n.id, n]))
  if (mode === 'People' || mode === 'AI agents') {
    const assignments = new Map(
      e.valid ? e.s?.assignments.map((a) => [a.stepId, a]) : [],
    )
    for (const n of nodes.values()) {
      const a = assignments.get(n.id)
      const agent = n.kind === 'agent'
      if (
        agent !== (mode === 'AI agents') ||
        (!agent && n.kind !== 'approval' && !a?.owner)
      )
        continue
      const linked = e.links.find((l) => l.type === 'Agent' && l.step === n.id)
      rows.push({
        title: linked?.asset.name || (agent ? n.label : a?.owner || n.label),
        detail: [agent && a?.owner, a?.contribution || n.label, a?.authority]
          .filter(Boolean)
          .join(' · '),
        step: n.id,
      })
    }
  } else {
    for (const link of e.links) {
      if (
        (mode === 'Apps' && link.type === 'App') ||
        (mode === 'Workflows' && link.type === 'Workflow') ||
        (mode === 'Skills' && ['Skill', 'Business skill'].includes(link.type))
      ) {
        const node = nodes.get(link.step)
        rows.push({
          title: link.asset.name,
          detail: link.type + ' · ' + (node?.label ?? 'Step missing'),
          step: link.step,
          missing: !node,
        })
      }
    }
    if (mode === 'Workflows')
      for (const w of e.p.workflows)
        rows.push({ title: w.name, detail: 'Linked workflow', workflow: true })
  }
  for(const ref of e.existing ?? [])if(ref.mode===mode)
    rows.push({title:ref.title,step:ref.step,detail:ref.detail,relation:ref.id})
  for(const w of e.p.workflows)for(const ref of ownerReferences(w,e.b))
    if(ref.mode===mode)rows.push({title:ref.title,detail:ref.kind+' · '+ref.detail,workflow:true,step:ref.step,workflowUrl:w.url,relation:ref.kind})
  return rows
}
export function ModelIndex({
  sample,
  matches,
  active,
  select,
  inspect,
  workflows,
  term,
  restore,
}: {
  sample?:boolean
  restore?: IndexPlace
  matches: Entry[]
  active?: Entry
  select: (p: ManagedProcess) => void
  inspect: (p: ManagedProcess, step: string | undefined, place: IndexPlace) => void
  workflows: (p: ManagedProcess, place: IndexPlace) => void
  term: string
}) {
  const [mode, setMode] = useState<Mode>(restore?.mode ?? 'Processes')
  const source = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => { source.current?.focus() }, [])
  const results = matches.flatMap((e) => {
    const all = items(e, mode)
    const hits = all.filter((x) =>
      (x.title + ' ' + x.detail)
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
    )
    return (hits.length ? hits : all).map((item) => ({ e, item }))
  })
  return (
    <>
      <div
        className="model-modes"
        role="group"
        aria-label="Browse company model"
      >
        {(Object.keys(modes) as Mode[]).map((name) => {
          const Icon = modes[name]
          return (
            <button
              key={name}
              aria-pressed={mode === name}
              onClick={() => setMode(name)}
            >
              <Icon />
              {name}
            </button>
          )
        })}
      </div>
      <div className="model-count" role="status">
        {mode === 'Processes' ? (
          <>
            {matches.length} {matches.length === 1 ? 'process' : 'processes'} ·{' '}
            {matches.filter((e) => e.valid).length} with current strategy
          </>
        ) : results.length ? (
          mode + ' · ' + results.length + ' process links'
        ) : (
          'No ' + mode.toLowerCase() + ' linked to these processes'
        )}
      </div>
      {sample && mode==='AI agents' && !term.trim() && <SupplierSample/>}
      <div
        className="model-index"
        key={mode}
        aria-label={mode + ' in company model'}
        role="group"
      >
        {results.map(({ e, item }, i) => (
          <button
            key={e.p.id + '-' + i}
            aria-pressed={mode === 'Processes' ? active === e : undefined}
            disabled={item.missing}
            ref={restore?.mode===mode && restore.process===e.p.id &&
              restore.step===item.step && restore.title===item.title && restore.workflowUrl===item.workflowUrl && restore.relation===item.relation ? source : undefined}
            onClick={() => {
              if (!item.workflow && !item.step) return select(e.p)
              const place = {mode,process:e.p.id,title:item.title,step:item.step,workflowUrl:item.workflowUrl,relation:item.relation}
              if (item.workflow) workflows(e.p, place)
              else inspect(e.p,item.step, place)
            }}
          >
            <span>
              <small>
                {e.name} · {mode === 'Processes' ? e.p.businessArea : e.p.name}
              </small>
              <strong>{item.title}</strong>
              {item.detail}
            </span>
            <ChevronRight />
          </button>
        ))}
      </div>
    </>
  )
}
