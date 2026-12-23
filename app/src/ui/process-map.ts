import type { ManagedProcess } from '../domain/process-catalog'
import type { RevisionReference } from './navigation'

export type ProcessMapRecord = { process: ManagedProcess; blueprint?: RevisionReference; unsaved: boolean; isNew: boolean }
export type ProcessMapNode = {
  id: string
  kind: 'catalog' | 'area' | 'process'
  label: string
  area?: string
  process?: RevisionReference
  blueprint?: RevisionReference
  processCount: number
  workflowCount: number
  currentWorkflowCount?: number
  owner?: string
  unsaved: boolean
  isNew: boolean
}
export type ProcessMapGraph = {
  nodes: ProcessMapNode[]
  edges: { id: string; source: string; target: string; relationship: 'contains' }[]
  areas: { key: string; label: string; count: number }[]
  missingArea: boolean
}

export function buildProcessMap(records: ProcessMapRecord[], focusedArea?: string): ProcessMapGraph {
  const grouped = new Map<string, ProcessMapRecord[]>()
  for (const record of records) {
    const area = record.process.businessArea.trim()
    const members = grouped.get(area)
    if (members) members.push(record)
    else grouped.set(area, [record])
  }
  const areas = [...grouped].map(([key, members]) => ({ key, label: key || 'Unassigned processes', count: members.length }))
    .sort((left, right) => left.label.localeCompare(right.label))
  const base = { areas, missingArea: focusedArea !== undefined && !grouped.has(focusedArea) }
  if (!records.length || base.missingArea) return { ...base, nodes: [], edges: [] }
  const areaNode = (area: typeof areas[number]): ProcessMapNode => ({
    id: `area:${encodeURIComponent(area.key)}`, kind: 'area', area: area.key, label: area.label,
    processCount: area.count, workflowCount: grouped.get(area.key)!.reduce((sum, record) => sum + record.process.workflows.length, 0),
    unsaved: grouped.get(area.key)!.some(record => record.unsaved), isNew: false,
  })
  const root: ProcessMapNode = focusedArea === undefined ? {
    id: 'catalog', kind: 'catalog', label: 'Business processes', processCount: records.length,
    workflowCount: records.reduce((sum, record) => sum + record.process.workflows.length, 0), unsaved: records.some(record => record.unsaved), isNew: false,
  } : areaNode(areas.find(area => area.key === focusedArea)!)
  const children: ProcessMapNode[] = focusedArea === undefined ? areas.map(areaNode)
    : grouped.get(focusedArea)!.map(({ process, blueprint, unsaved, isNew }) => {
      const source = blueprint?.id === process.blueprintId ? { id: blueprint.id, version: blueprint.version } : undefined
      return {
        id: `process:${process.id}`, kind: 'process' as const, label: process.name || 'Untitled process', area: focusedArea,
        process: { id: process.id, version: process.version }, blueprint: source, owner: process.ownerRole || 'Owner required',
        processCount: 1, workflowCount: process.workflows.length,
        currentWorkflowCount: source ? process.workflows.filter(link => link.blueprintVersion === source.version).length : undefined,
        unsaved, isNew,
      }
    }).sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id))
  return {
    ...base, nodes: [root, ...children],
    edges: children.map(child => ({ id: `${root.id}/${child.id}`, source: root.id, target: child.id, relationship: 'contains' as const })),
  }
}