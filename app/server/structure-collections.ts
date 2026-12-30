import { z } from 'zod'
import type { Blueprint } from '../src/domain/contracts.js'
import type { Collection } from '../src/domain/collections.js'
import type { CollectionSummary } from '../src/domain/enterprise-history.js'

const name = z.string().min(1).max(100)
const asset = z.strictObject({ name, step: z.string().min(1).max(200) })
const summary = z.strictObject({
  name, revision: z.int().positive(),
  app: asset.extend({ owner: name.optional() }), skill: asset, businessSkill: asset,
}).nullable()

export function saveCollectionSummary(collection?: Collection) {
  if (!collection) return 'null'
  const { app, skill, businessSkill } = collection.assets
  return JSON.stringify(summary.parse({
    name: collection.name, revision: collection.revision,
    app: { name: app.name, step: app.reviewStep, owner: app.ownerRole },
    skill: { name: skill.name, step: skill.ruleStep },
    businessSkill: { name: businessSkill.name, step: businessSkill.readStep },
  }))
}

export function readCollectionSummary(record: unknown, blueprint: Blueprint): CollectionSummary | null | undefined {
  if (typeof record !== 'string') return
  let value: unknown
  try { value = JSON.parse(record) } catch { return }
  const result = summary.safeParse(value)
  if (!result.success) return
  const c = result.data
  if (!c) return null
  const label = (id: string, kind: string) =>
    blueprint.nodes.find(step => step.id === id && step.kind === kind)?.label
  return {
    name: c.name, revision: c.revision,
    app: { name: c.app.name, owner: c.app.owner, step: label(c.app.step, 'approval') },
    skill: { name: c.skill.name, step: label(c.skill.step, 'rule') },
    businessSkill: { name: c.businessSkill.name, step: label(c.businessSkill.step, 'read') },
  }
}
