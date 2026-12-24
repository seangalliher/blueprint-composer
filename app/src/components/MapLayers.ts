import { createContext, useContext } from 'react'
import type { Blueprint, NodeKind } from '../domain/contracts'
import { simulateBlueprintCredits } from '../domain/credit-simulation'
import { layers, participation } from '../ui/swimlanes'
import type { Context } from './LaneBoard'

const guidance: Record<NodeKind, string> = {
  trigger: 'Check who may start this process and which company they can act for.',
  read: 'Verify the source, company scope and read permissions in the source system.',
  rule: 'Compare this workflow rule with the policy version enforced by the system of record.',
  decision: 'Check both branches and the escalation path when evidence is missing.',
  agent: 'Treat agent advice as a proposal. Verify its delegated permissions and escalation limits.',
  approval: 'Verify the reviewer’s identity, independence and approval of the exact requested change.',
  action: 'Verify authorization in the system of record and reconcile its receipt before retrying.',
  end: 'Confirm the business result against the source record before recording success.',
}

export const choices = [...layers, 'Controls', 'Cost', 'Readiness'] as const
export type Lens = (typeof choices)[number]
export type Focus = { step?: string; lens?: Lens; flow?: boolean }
export type Trail = Focus & { update: (change: Focus) => void; implementation: (id: string) => void }
export function inspect(b: Blueprint, { collection, cadence, workflows = [] }: Context, lens?: Lens) {
  const plan = participation(b, collection, cadence)
  const estimate = lens === 'Cost' ? simulateBlueprintCredits(b, 'normal') : undefined
  const charged = new Set(
    estimate?.steps
      .filter((step) => step.totalCredits > 0 || step.humanMinutes > 0)
      .map((step) => step.nodeId),
  )
  const hits = b.nodes.filter((n) => {
    switch (lens) {
      case 'Controls':
        return ['rule', 'decision', 'approval', 'agent', 'action'].includes(n.kind)
      case 'Cost':
        return charged.has(n.id)
      case 'Readiness':
        return (
          !n.evidenceIds.some((id) => b.sources.some((s) => s.id === id)) ||
          !n.lane.trim() ||
          /^unassigned$/i.test(n.lane)
        )
      default:
        return !lens || plan.get(n.id)?.tags.includes(lens)
    }
  })
  const current = workflows.filter((w) => w.blueprintVersion === b.version)
  const count = hits.length
  const caption =
    lens === 'Cost'
      ? 'Cost unknown · Normal path estimate · ' +
        estimate?.totalCredits +
        ' credits · ' +
        estimate?.humanMinutes +
        ' human min'
      : lens === 'Readiness'
        ? count +
          ' steps missing a role or source · ' +
          b.reviewStatus +
          ' · ' +
          current.length +
          ' workflows linked to v' +
          b.version +
          ' · runtime unverified'
        : lens === 'Controls'
          ? count + ' control points · Review rules, approvals and delegated actions'
          : lens
            ? count + ' mapped ' + (count === 1 ? 'step' : 'steps') + ' · ' + lens
            : ''
  return { hits: new Set(hits.map((n) => n.id)), caption, estimate }
}
export const LayerContext = createContext<{ trail: Trail; context: Context } | null>(null)
export function useLayer(b: Blueprint, selected: string) {
  const value = useContext(LayerContext)
  if (!value) return null
  const result = inspect(b, value.context, value.trail.lens)
  const node = b.nodes.find(n=>n.id===selected)
  if(value.trail.lens==='Controls' && node) {
    const role = node.lane.trim() || 'Unassigned'
    return {...value.trail,...result,caption:role+' · '+guidance[node.kind]+' · Enforcement unverified'}
  }
  const step = result.estimate?.steps.find((s) => s.nodeId === selected)
  const selectedCost = step
    ? ' · Selected step: ' + step.totalCredits + ' credits, ' + step.humanMinutes + ' min'
    : ' · Selected step outside path'
  return { ...value.trail, ...result, caption: result.caption + (result.estimate ? selectedCost : '') }
}
