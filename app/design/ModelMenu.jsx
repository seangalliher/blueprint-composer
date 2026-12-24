import React from 'react'
import { portfolio, resources } from './portfolio'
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

export function ModelMenu({ companies, id, goals, models, jump, close }) {
  const [index, select] = React.useState(id)
  const company = companies[index]
  const { areas, processes, strategies, directory } = portfolio(
    company,
    goals[index],
    models[index],
  )
  const section = (name, icon, hint) => go(name, icon, ['atlas', name], hint)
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
            {section(
              'Company strategy',
              Flag,
              strategies.length + ' strategies',
            )}
            {section(
              'Strategic objectives',
              Target,
              areas.length + ' objectives',
            )}
            {section('Business OKRs', ChartColumn, areas.length + ' measures')}
          </div>
          <div className="work">
            {section(
              'Business capabilities',
              Layers,
              areas.length + ' capabilities',
            )}
            {section(
              'Business processes',
              Network,
              areas.length + ' areas · ' + processes.length + ' processes',
            )}
          </div>
          <div className="team">
            {section(
              resources[0],
              UserRound,
              directory[0].length + ' personas',
            )}
            {section(resources[1], Bot, directory[1].length + ' agents')}
          </div>
          <div className="model-tools">
            {section('Workflows', Workflow)}
            {section('Apps', Blocks)}
            {section('Skills', GraduationCap)}
          </div>
          <div className="foundation">
            {section('Business Core', Database, systemFor(company))}
          </div>
          <div className="results">
            {section(
              'Operational results',
              Activity,
              areas.length + ' indicators',
            )}
            {section('Business outcomes', Flag, areas.length + ' outcomes')}
          </div>
          <button
            className="feedback"
            onClick={() => jump(index, 'atlas', 'Company strategy')}
          >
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
