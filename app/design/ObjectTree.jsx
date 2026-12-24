import React from 'react'
import {
  Search,
  X,
  Bot,
  UserRound,
  Workflow,
  Blocks,
  GraduationCap,
  Database,
  Flag,
  Target,
  ChartColumn,
  Layers,
  Activity,
  Network,
} from 'lucide-react'
import { resources } from './portfolio'
import { systemFor } from './coreStatus'

export function ObjectTree({
  close,
  go,
  entity,
  areas,
  processes,
  directory,
  strategies,
  page,
  item,
}) {
  const [term, filter] = React.useState('')
  const query = term.toLowerCase().trim()
  const match = (name) => name.toLowerCase().includes(query)
  const leaf = (title, destination, id, Icon, usage) => (
    <button
      key={destination + '-' + title}
      aria-current={page === destination && item === id ? 'page' : undefined}
      onClick={() => go(destination, id)}
    >
      {Icon && <Icon />}
      <span>{title}</span>
      {usage != null && (
        <span className="uses" aria-label={'Used by ' + usage + ' processes'}>
          {usage}
        </span>
      )}
    </button>
  )
  const mapped = areas
    .map((a) => ({
      a,
      rows: processes.filter(
        (p) =>
          p.area === a &&
          (match('Business processes') ||
            match(a.name) ||
            match(p.name) ||
            p.links.flat().some(match)),
      ),
    }))
    .filter((x) => x.rows.length)
  const groups = resources
    .map((name, i) => ({
      name,
      i,
      entries: directory[i].filter((e) => match(name) || match(e.name)),
    }))
    .filter((g) => g.entries.length)
  const extras = [
    ['Company strategy', Flag, strategies],
    ['Strategic objectives', Target, areas.map((a) => a.objective)],
    ['Business OKRs', ChartColumn, areas.map((a) => a.metric)],
    ['Business capabilities', Layers, areas.map((a) => a.capability)],
    ['Business Core', Database, [systemFor(entity)]],
    ['Operational results', Activity, areas.map((a) => a.metric)],
    ['Business outcomes', Flag, areas.map((a) => a.outcome)],
  ].filter(([name, , values]) => match(name) || values.some(match))
  const icons = [UserRound, Bot, Workflow, Blocks, GraduationCap]
  return (
    <aside className="object-tree" aria-label="Company Explorer">
      <div className="tree-head">
        <strong>Company Explorer</strong>
        <button aria-label="Close explorer" onClick={close}>
          <X />
        </button>
      </div>
      <label>
        <Search />
        <input
          aria-label="Search company"
          placeholder="Find a process, agent or role"
          value={term}
          onChange={(e) => filter(e.target.value)}
        />
      </label>
      <div className="tree-scroll" key={query}>
        {extras
          .filter(
            ([name]) =>
              ![
                'Business Core',
                'Operational results',
                'Business outcomes',
              ].includes(name),
          )
          .map(([name, I]) => leaf(name, name, undefined, I))}
        {!!mapped.length && (
          <details open={!!query || page === 'Process' || page === 'Area'}>
            <summary>
              {leaf(
                'Business processes',
                'Business processes',
                undefined,
                Network,
              )}
            </summary>
            {mapped.map(({ a, rows }) => (
              <details
                key={a.id}
                open={
                  !!query ||
                  (page === 'Area' && item === a.id) ||
                  (page === 'Process' && processes[item].area === a)
                }
              >
                <summary>{a.name}</summary>
                {leaf('View area', 'Area', a.id, Layers)}
                {rows.map((p) => (
                  <details
                    key={p.id}
                    open={!!query || (page === 'Process' && item === p.id)}
                  >
                    <summary>{p.name}</summary>
                    {leaf('View process', 'Process', p.id, Network)}
                    {p.links.map((names, i) =>
                      names.map((n) =>
                        leaf(
                          n,
                          resources[i],
                          n,
                          icons[i],
                          directory[i].find((x) => x.name === n).uses.length,
                        ),
                      ),
                    )}
                    {leaf(
                      'Business Core',
                      'Business Core',
                      undefined,
                      Database,
                    )}
                  </details>
                ))}
              </details>
            ))}
          </details>
        )}
        {groups.map(({ name, i, entries }) => (
          <details key={name} open={!!query || page === name}>
            <summary>{leaf(name, name, undefined, icons[i])}</summary>
            {entries.map((e) =>
              leaf(e.name, name, e.name, icons[i], e.uses.length),
            )}
          </details>
        ))}
        {extras
          .filter(([name]) =>
            [
              'Business Core',
              'Operational results',
              'Business outcomes',
            ].includes(name),
          )
          .map(([name, I]) => leaf(name, name, undefined, I))}
        {!mapped.length && !groups.length && !extras.length && (
          <p>No matches in this company</p>
        )}
      </div>
      <small>Numbers show how many processes use each item.</small>
    </aside>
  )
}
