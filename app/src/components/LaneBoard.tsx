import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Bot,
  PanelsTopLeft,
  Workflow,
  UserRound,
  Minus,
  Plus,
  Scan,
  Diamond,
  Circle,
  CircleDot,
} from 'lucide-react'
import { KindIcon, nodeKinds } from '../ui/Controls'
import type { Blueprint } from '../domain/contracts'
import type { Collection } from '../domain/collections'
import type { WorkflowLink } from '../domain/process-catalog'
import type { Cadence } from '../domain/execution-plan'
import {
  cardHeight,
  laneHeight,
  laneLabel,
  laneLayout,
  layers,
  participation,
  type Layer,
} from '../ui/swimlanes'
import './LaneBoard.css'
import { LayerMenu } from './LayerMenu'
import { useLayer } from './MapLayers'

const icons = { People: UserRound, Agents: Bot, Apps: PanelsTopLeft, Workflows: Workflow }
export type Context = { collection?: Collection; workflows?: WorkflowLink[]; cadence?: Cadence }
export function LaneBoard({
  blueprint: b,
  collection,
  workflows = [],
  cadence,
  selected,
  select,
  move,
  studio = false,
  prices,
  visits,
  clashSteps,
}: Context & {
  blueprint: Blueprint
  selected: string
  select: (id: string) => void
  studio?: boolean
  prices?:Map<string,string>
  clashSteps?:ReadonlyMap<string,string>
  visits?:ReadonlySet<string>
  move?: (id: string, lane: string) => void
}) {
  const uid = useId().replaceAll(':', '')
  const pane = useRef<HTMLDivElement>(null)
  const [localLayer, filter] = useState<Layer>()
  const overlay = useLayer(b, selected)
  const layer = overlay ? overlay.lens : localLayer
  const [zoom, scale] = useState<number>()
  const [available, resize] = useState(850)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [drop, highlight] = useState(-1)
  const drag = useRef<{ id: string; y: number } | null>(null)
  const [height, setHeight] = useState(0)
  const rows = new Set(b.nodes.map((n) => n.lane)).size
  const extra = prices ? 24 : studio ? Math.min(68, Math.max(0, Math.floor((height - 228) / rows) - laneHeight)) : 0
  const graph = useMemo(() => laneLayout(b, available, extra), [b, available, extra])
  const plan = useMemo(() => participation(b, collection, cadence), [b, collection, cadence])
  const matches = (l: Layer) => graph.ordered.filter((n) => plan.get(n.id)?.tags.includes(l))
  const ratio =
    zoom ?? Math.min(1, Math.max(studio && available >= 1050 ? 0.82 : 0.96, (available - 2) / graph.width))
  // Reserve space for the focus ring. On a narrow pane the role column scrolls with the paper.
  const pinnedWidth = available >= (laneLabel + graph.taskWidth) * ratio + 18 ? laneLabel * ratio : 0
  const reveal = (id: string) => {
    const node = graph.positions.get(id)
    const el = pane.current
    if (!node || !el) return
    el.scrollTo({
      left: node.x * ratio - (el.clientWidth + pinnedWidth) / 2,
      top: node.y * ratio - el.clientHeight / 2,
    })
  }
  useEffect(() => {
    const el = pane.current!
    const observer = new ResizeObserver(() => {
      resize(el.clientWidth)
      setViewportHeight(el.clientHeight)
      setHeight(el.closest('.studio')?.clientHeight ?? 0)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const app = collection?.assets.app
  const selectedTags = plan.get(selected)
  const summary =
    selectedTags?.tags.includes('Apps') && app ? 'Human review in ' + app.name : selectedTags?.method
  const current = workflows.filter((w) => w.blueprintVersion === b.version)
  const position = graph.positions.get(selected)
  const previous = useRef('')
  const viewport = useRef({ available, viewportHeight })
  useEffect(() => {
    if (previous.current === selected && viewport.current.available === available &&
      viewport.current.viewportHeight === viewportHeight) return
    viewport.current = { available, viewportHeight }
    previous.current = selected
    const el = pane.current
    if (!el || !position) return
    const { x, y } = position
    if (
      (x - graph.taskWidth / 2) * ratio < el.scrollLeft + pinnedWidth ||
      (x + graph.taskWidth / 2) * ratio > el.scrollLeft + el.clientWidth ||
      (y - (laneHeight + extra) / 2) * ratio < el.scrollTop ||
      (y + (laneHeight + extra) / 2) * ratio > el.scrollTop + el.clientHeight
    ) {
      el.scrollTo({
        left: x * ratio - (el.clientWidth + pinnedWidth) / 2,
        top: y * ratio - el.clientHeight / 2,
      })
    }
  }, [selected, ratio, position, graph.taskWidth, extra, pinnedWidth, available, viewportHeight])
  const description =
    layer === 'Cost' || layer === 'Controls' || layer === 'Readiness'
      ? overlay?.caption
      : layer === 'Apps'
        ? app
          ? app.name + ' · Review screen design'
          : 'No app mapped to this blueprint.'
        : layer === 'Agents'
          ? (collection?.assets.agent.name ?? 'Agent-assisted steps in this design.')
          : layer === 'People'
            ? 'Human decisions, supervised tasks and exceptions.'
            : layer === 'Workflows'
              ? 'Proposed automation · ' +
                current.length +
                ' linked to v' +
                b.version +
                (current.length ? ' · ' + current.map((w) => w.name).join(', ') : '') +
                (workflows.length > current.length
                  ? ' · ' + (workflows.length - current.length) + ' on earlier revisions'
                  : '')
              : move
                ? 'Drag to reassign · Double-click or F2 to rename'
                : 'Suggested · ' + summary + ' · ' + (b.nodes.find((n) => n.id === selected)?.label ?? '')
  return (
    <div className="lane-board" data-edit={!!move}>
      <div className="lane-tools">
        {!visits && <div className="lane-layers">
          {layers.map((l) => {
            const Icon = icons[l],
              hits = matches(l)
            return (
              <button
                key={l}
                type="button"
                data-layer={l}
                aria-pressed={layer === l}
                onClick={() => {
                  if (overlay) overlay.update({ lens: layer === l ? undefined : l })
                  else filter(layer === l ? undefined : l)
                  if (layer !== l && hits.length) {
                    select(hits[0].id)
                    reveal(hits[0].id)
                  }
                }}
              >
                <Icon />
                {l}{' '}
                <span>
                  {hits.length} {hits.length === 1 ? 'step' : 'steps'}
                </span>
              </button>
            )
          })}
          <LayerMenu blueprint={b} selected={selected} />
        </div>}
        {visits && <strong>Reported visits · Blueprint v{b.version}</strong>}
        <div>
          <button
            title="Zoom out"
            aria-label="Zoom out lanes"
            onClick={() => scale(Math.max(0.3, ratio - 0.15))}
          >
            <Minus />
          </button>
          <button
            title="Fit all lanes"
            aria-label={`Fit · ${Math.round(ratio*100)}% swimlanes`}
            onClick={() => {
              const el = pane.current!
              scale(
                Math.max(
                  0.15,
                  Math.min(1.15, (el.clientWidth - 2) / graph.width, (el.clientHeight - 2) / graph.height),
                ),
              )
              el.scrollTo(0, 0)
            }}
          >
            <Scan /> Fit ·<span>{Math.round(ratio * 100)}%</span>
          </button>
          <button
            title="Zoom in"
            aria-label="Zoom in lanes"
            onClick={() => scale(Math.min(1.6, ratio + 0.15))}
          >
            <Plus />
          </button>
        </div>
      </div>
      <div
        className="lane-caption"
        data-insight={layer === 'Cost' || layer === 'Controls' || layer === 'Readiness'}
        aria-live="polite"
      >
        {visits ? visits.has(selected)?'Recorded step · '+b.nodes.find(n=>n.id===selected)?.label:'No recorded visit to this step' : description}
      </div>
      <div ref={pane} className="lane-scroll" data-pinned={pinnedWidth > 0} style={{scrollPaddingLeft: pinnedWidth + 6}} role="region" aria-label="Process swimlanes" tabIndex={0}>
        <div
          style={{ zoom: ratio, width: graph.width, minWidth: '100%', height: graph.height }}
          className="lane-paper"
        >
          {graph.roles.map((role, i) => (
            <div
              key={role}
              className="lane-band"
              data-drop={drop === i}
              style={{ height: laneHeight + extra }}
            >
              <div style={{ width: laneLabel }} title={role}>
                <strong>{role}</strong>
              </div>
            </div>
          ))}
          <svg aria-hidden="true" className="lane-lines" width={graph.width} height={graph.height}>
            <defs>
              <marker
                markerUnits="userSpaceOnUse"
                id={uid}
                viewBox="0 0 6 6"
                markerWidth="10"
                markerHeight="10"
                refX="5"
                refY="3"
                orient="auto"
              >
                <path d="M0 0L6 3L0 6Z" fill="var(--pbc-wire)" />
              </marker>
            </defs>
            {graph.routes.map((r) => (
              <path
                key={r.id}
                d={r.path}
                fill="none"
                stroke="var(--pbc-wire)"
                strokeWidth={r.from === selected ? 3 : 1.7}
                markerEnd={'url(#' + uid + ')'}
              />
            ))}
          </svg>
          {graph.routes.map(
            (r) =>
              r.label && (
                <span
                  key={r.id}
                  className="lane-route"
                  style={{ left: r.labelX, top: r.labelY }}
                  title={r.label}
                >
                  {r.label}
                </span>
              ),
          )}
          {graph.ordered.map((n) => {
            const p = graph.positions.get(n.id)!
            const { tags } = plan.get(n.id)!
            return (
              <button
                type="button"
                key={n.id}
                title={n.label + ' · ' + n.lane + (prices?' · '+(prices.get(n.id)??'No modeled charge'):'')}
                aria-label={prices?(prices.get(n.id)??'—')+' '+n.label:n.label}
                aria-pressed={selected === n.id}
                className="lane-card"
                onFocus={(event) => {
                  const card = event.currentTarget
                  if (card.matches(':focus-visible')) card.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'})
                }}
                data-clash={clashSteps?.has(n.id) || undefined}
                aria-description={clashSteps?.get(n.id)}
                data-visited={visits?.has(n.id)}
                data-kind={n.kind}
                data-dim={layer && !(overlay ? overlay.hits.has(n.id) : tags.includes(layer as Layer))}
                data-layer={layer && tags.includes(layer as Layer) ? layer : tags[0]}
                style={{
                  left: p.x,
                  top: p.y,
                  width: graph.taskWidth,
                  height: cardHeight + extra,
                  touchAction: move ? 'none' : undefined,
                }}
                onPointerDown={(e) => {
                  if (move && e.button === 0) {
                    drag.current = { id: n.id, y: e.clientY }
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }
                }}
                onPointerMove={(e) => {
                  if (!drag.current || !move || Math.abs(e.clientY - drag.current.y) < 5) return
                  const el = pane.current!
                  const y = e.clientY - el.getBoundingClientRect().top
                  if (y < 28) el.scrollTop -= 12
                  if (y > el.clientHeight - 28) el.scrollTop += 12
                  const top = el.querySelector('.lane-paper')!.getBoundingClientRect().top
                  highlight(Math.floor((e.clientY - top) / (ratio * (laneHeight + extra))))
                }}
                onLostPointerCapture={() => {
                  drag.current = null
                  highlight(-1)
                }}
                onPointerUp={() => {
                  if (drag.current?.id === n.id && graph.roles[drop] && drop !== p.row) {
                    move?.(n.id, graph.roles[drop])
                    select(n.id)
                  }
                  drag.current = null
                  highlight(-1)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'F2') select(n.id)
                }}
                onClick={(e) => {
                  // Keep the card under the pointer between clicks. Keyboard selections still auto-reveal.
                  if (studio && e.detail > 0) previous.current = n.id
                  select(n.id)
                }}
              >
                <span className="lane-kind" title={nodeKinds[n.kind].label}>
                  {n.kind === 'decision' ? (
                    <Diamond />
                  ) : n.kind === 'trigger' ? (
                    <Circle />
                  ) : n.kind === 'end' ? (
                    <CircleDot />
                  ) : (
                    <KindIcon kind={n.kind} />
                  )}
                  <span>
                    {tags.map((t) => {
                      const Icon = icons[t]
                      return <Icon key={t} data-layer={t} aria-label={t} />
                    })}
                  </span>
                </span>
                <strong
                  style={
                    studio
                      ? { WebkitLineClamp: Math.max(3, Math.floor((cardHeight + extra - 5) / 17)) }
                      : undefined
                  }
                >
                  {prices && <span className="step-price">{prices.get(n.id)??'—'} </span>}{n.label}
                </strong>
              </button>
            )
          })}
        </div>
      </div>
      <div className="lane-index">
        <span>
          REV {String(b.version).padStart(2, '0')} · {graph.roles.length} roles · {graph.ordered.length} steps
        </span>
        {position && <button onClick={() => reveal(selected)}>Locate step {position.index + 1}</button>}
      </div>
    </div>
  )
}
