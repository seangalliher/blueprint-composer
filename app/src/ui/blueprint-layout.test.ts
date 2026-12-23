import { describe, expect, it } from 'vitest'
import { createGuidedDemo } from '../domain/guided-demo'
import { getSeedBlueprints } from '../domain/seeds'
import { arrangeBlueprintGraph, estimateStageLabelSize, getOverviewBounds, OVERVIEW_NODE_HEIGHT, OVERVIEW_NODE_WIDTH, type OverviewEdge } from './blueprint-layout'

function overlaps(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

describe('blueprint stage overview layout', () => {
  it('sizes branch labels wide enough to wrap at word boundaries without mid-word splits', () => {
    const rejected = estimateStageLabelSize('Rejected or incomplete')
    expect(rejected.width).toBeGreaterThanOrEqual(86)
    expect(rejected.width).toBeLessThanOrEqual(164)
    expect(rejected.height).toBeGreaterThanOrEqual(36)

    const approved = estimateStageLabelSize('Approved and complete')
    expect(approved.width).toBeGreaterThanOrEqual(86)

    const wideWord = estimateStageLabelSize('mammogram')
    expect(wideWord.width).toBeGreaterThanOrEqual(90)
    expect(wideWord.height).toBe(24)

    const uppercaseWord = estimateStageLabelSize('UNKNOWN')
    expect(uppercaseWord.width).toBeGreaterThanOrEqual(84)
    expect(uppercaseWord.height).toBe(24)

    const unspaced = estimateStageLabelSize('a'.repeat(80))
    expect(unspaced.width).toBe(164)
    expect(unspaced.height).toBeGreaterThan(40)

    const cjk = estimateStageLabelSize('审批通过后确认订单金额并检查预算余额和交付日期，所有条件满足后继续采购流程，否则退回申请人补充资料。'.repeat(4))
    expect(cjk.width).toBe(164)
    expect(cjk.height).toBeGreaterThanOrEqual(280)

    const emoji = estimateStageLabelSize('✅'.repeat(200))
    expect(emoji.width).toBe(164)
    expect(emoji.height).toBeGreaterThanOrEqual(400)
  })

  it('keeps overview nodes and labeled edges non-overlapping across seeded and guided-demo blueprints', () => {
    const blueprints = [...getSeedBlueprints(), createGuidedDemo().blueprint]
    for (const blueprint of blueprints) {
      const { nodes, edges } = arrangeBlueprintGraph(blueprint, 'LR', true)
      const boxes = nodes.map(node => ({
        id: node.id,
        left: node.position.x,
        right: node.position.x + (node.width ?? OVERVIEW_NODE_WIDTH),
        top: node.position.y,
        bottom: node.position.y + (node.height ?? OVERVIEW_NODE_HEIGHT),
      }))

      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          expect(overlaps(boxes[i], boxes[j]), `${blueprint.id}: ${boxes[i].id} overlaps ${boxes[j].id}`).toBe(false)
        }
      }

      for (const edge of edges as OverviewEdge[]) {
        if (!edge.label || !edge.data) continue
        const size = estimateStageLabelSize(String(edge.label))
        expect(edge.data.labelWidth).toBe(size.width)
        const labelBox = {
          left: edge.data.labelX - size.width / 2,
          right: edge.data.labelX + size.width / 2,
          top: edge.data.labelY - size.height / 2,
          bottom: edge.data.labelY + size.height / 2,
        }
        for (const box of boxes) {
          expect(overlaps(labelBox, box), `${blueprint.id}: label "${String(edge.label)}" overlaps ${box.id}`).toBe(false)
        }
      }
    }
  })

  it('arranges detailed graph cleanly in both horizontal and vertical directions', () => {
    const blueprint = createGuidedDemo().blueprint
    for (const direction of ['LR', 'TB'] as const) {
      const { nodes, edges } = arrangeBlueprintGraph(blueprint, direction, false)
      expect(nodes).toHaveLength(blueprint.nodes.length)
      expect(edges).toHaveLength(blueprint.edges.length)
    }
  })

  it('includes tall overview edge labels in getOverviewBounds so framing does not clip them', () => {
    const base = createGuidedDemo().blueprint
    const tallLabel = '✅'.repeat(200)
    const blueprint = {
      ...base,
      edges: base.edges.map((edge, index) => (index === 0 ? { ...edge, label: tallLabel } : edge)),
    }
    const { nodes, edges } = arrangeBlueprintGraph(blueprint, 'LR', true)
    const bounds = getOverviewBounds(nodes, edges)
    for (const edge of edges as OverviewEdge[]) {
      if (!edge.label || !edge.data) continue
      expect(bounds.x).toBeLessThanOrEqual(edge.data.labelX - edge.data.labelWidth / 2)
      expect(bounds.x + bounds.width).toBeGreaterThanOrEqual(edge.data.labelX + edge.data.labelWidth / 2)
      expect(bounds.y).toBeLessThanOrEqual(edge.data.labelY - edge.data.labelHeight / 2)
      expect(bounds.y + bounds.height).toBeGreaterThanOrEqual(edge.data.labelY + edge.data.labelHeight / 2)
    }
  })
})
