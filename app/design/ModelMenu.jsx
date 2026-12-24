import React from 'react'
import { systemFor } from './coreStatus'
import { Database } from 'lucide-react'
import {
  Network,
  Building2,
  X,
  Flag,
  Target,
  ChartColumn,
  Layers,
  Workflow,
  UserRound,
  Bot,
  Blocks,
  GraduationCap,
  Activity,
  RefreshCcw,
  ArrowUpRight,
  GitMerge,
  Play,
  Rocket,
  ChevronRight,
} from 'lucide-react'

export function ModelButton({ open }) {
  return (
    <button className="model-trigger" aria-haspopup="dialog" onClick={open}>
      <Network />
      Company model
    </button>
  )
}

export function ModelMenu({ companies, id, goals, jump, close }) {
  const [index, select] = React.useState(id)
  const company = companies[index]
  const go = (name, Icon, destination, hint) => (
    <button aria-label={name} onClick={() => jump(index, ...destination)}>
      <Icon />
      <strong>{name}</strong>
      {hint && <span>{hint}</span>}
      <ChevronRight />
    </button>
  )
  return (
    <dialog
      aria-label="Company model"
      className="model-menu"
      ref={React.useCallback((el) => {
        if (el) el.showModal()
      }, [])}
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close()
      }}
    >
      <div className="model-inner">
        <div className="model-head">
          <Network /> Company model{' '}
          <button
            aria-label="Close menu"
            onClick={(e) => e.currentTarget.closest('dialog').close()}
          >
            <X />
          </button>
        </div>
        <div className="model-scope">
          <Building2 />
          <select
            aria-label="Model company"
            value={index}
            onChange={(e) => select(+e.target.value)}
          >
            {companies.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <button onClick={() => jump(index, 'group', 0)}>
            Structure
            <ArrowUpRight />
          </button>
        </div>
        <div className="model-flow">
          <div className="intent">
            {go('Company strategy', Flag, ['group', 1], company.strategy)}
            {go(
              'Strategic objectives',
              Target,
              [0, null, 'objective'],
              'Pay suppliers on time',
            )}
            {go(
              'Business OKRs',
              ChartColumn,
              [0, null, 'target'],
              'Review within ' + goals[index] + ' min',
            )}
          </div>
          <div className="work">
            {go(
              'Business capabilities',
              Layers,
              ['group', 2],
              'Invoice verification',
            )}
            {go('Business processes', Network, [1], 'Invoice exception review')}
          </div>
          <div className="team">
            {go('People', UserRound, [1, 3, 'people'], company.owner)}
            {go('AI agents', Bot, [1, 2, 'agent'], 'Invoice agent')}
          </div>
          <div className="model-tools">
            {go('Workflows', Workflow, ['group', 4])}
            {go('Apps', Blocks, [1, 3, 'app'])}
            {go('Skills', GraduationCap, [1, 1, 'skill'])}
          </div>
          <div className="foundation">
            {go('Business Core', Database, [5], systemFor(company))}
          </div>
          <div className="results">
            {go(
              'Operational results',
              Activity,
              [4],
              '10 min per review · sample',
            )}
            {go(
              'Business outcomes',
              Flag,
              [4, null, 'outcome'],
              'On-time payment',
            )}
          </div>
          <button className="feedback" onClick={() => jump(index, 'group', 1)}>
            <RefreshCcw />
            Feedback to strategy
          </button>
        </div>
        <div className="model-actions">
          {go('Plan change', GitMerge, ['group', 3])}
          {go('Simulate', Play, [2])}
          {go('Build', Rocket, [3])}
        </div>
      </div>
    </dialog>
  )
}
