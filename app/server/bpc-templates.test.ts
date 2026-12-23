import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { requireValidBlueprint, toMermaid } from '../src/domain/blueprint'
import { BPC_END_TO_END_AREAS, BPC_RELEASE, COWORK_COOKBOOK_URL, findBpcArea } from '../src/domain/bpc-taxonomy'
import { DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS, projectBlueprintCreditOutcomes } from '../src/domain/credit-simulation'
import type { ManagedProcess } from '../src/domain/process-catalog'
import { buildBlueprintReport } from '../src/domain/report'
import { getSeedBlueprints } from '../src/domain/seeds'
import { buildStudioDraftPlan } from '../src/domain/studio-draft'
import { arrangeBlueprintGraph } from '../src/ui/blueprint-layout'
import { BlueprintStore } from './store'
import { compileStudioWorkflowDefinition, EMBEDDED_AGENT_NODE_BINDING, verifyWorkflowDefinitionReadback } from './studio-mcp/workflow-compiler'
import { blueprintSchema as serverBlueprintSchema, hasUnsafeNarrative } from './validation'

describe('October 2026 Dynamics 365 BPC 16-area launch templates (#79, #80)', () => {
  const blueprints = getSeedBlueprints()

  it('covers all 16 October 2026 BPC Level 1 end-to-end areas including Rent to return with Cowork Cookbook slugs', () => {
    expect(BPC_END_TO_END_AREAS).toHaveLength(16)
    expect(blueprints).toHaveLength(16)
    expect(COWORK_COOKBOOK_URL).toBe('https://coworkcookbook.com/')

    const coveredAreaIds = new Set(blueprints.map(bp => bp.bpc?.bpcAreaId))
    for (const area of BPC_END_TO_END_AREAS) {
      expect(coveredAreaIds.has(area.bpcAreaId), `Missing template for BPC area ${area.bpcAreaId}`).toBe(true)
      expect(area.bpcSequenceId).toMatch(/^\d{2}\.00\.000\.000$/)
    }
    expect(findBpcArea('rent-to-return')?.bpcSequenceId).toBe('93.00.000.000')
    expect(coveredAreaIds.has('rent-to-return')).toBe(true)
  })

  it('backfills BPC metadata on legacy 3-seed SQLite databases via append-only revisions while preserving user edits', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pbc-bpc-upgrade-'))
    let legacyStore: BlueprintStore | undefined
    let upgradedStore: BlueprintStore | undefined
    try {
      const legacySeeds = blueprints.slice(0, 3).map(bp => {
        const clone = structuredClone(bp)
        delete clone.bpc
        return clone
      })
      legacyStore = new BlueprintStore(dir, legacySeeds)
      // Simulate a user edit on legacy quality-hold-recovery before upgrading.
      const edited = structuredClone(legacyStore.getBlueprint('quality-hold-recovery')!)
      edited.nodes[0].label = 'Custom quality hold trigger'
      legacyStore.saveEditedBlueprint(edited)
      await legacyStore.close()
      legacyStore = undefined

      // Remove the new migration flag so opening with 16 seeds runs the legacy upgrade path.
      const rawDb = new DatabaseSync(join(dir, 'blueprints.sqlite'))
      rawDb.prepare('DELETE FROM metadata WHERE key = ?').run('seeds-bpc-2026-10-v2')
      rawDb.close()

      upgradedStore = new BlueprintStore(dir, blueprints)
      const allUpgraded = upgradedStore.listBlueprints()
      expect(allUpgraded).toHaveLength(16)
      expect(new Set(allUpgraded.map(bp => bp.bpc?.bpcAreaId))).toEqual(new Set(BPC_END_TO_END_AREAS.map(a => a.bpcAreaId)))

      // User edit preserved on v3 while v1 and v2 remain retained in append-only history.
      const upgradedQuality = upgradedStore.getBlueprint('quality-hold-recovery')!
      expect(upgradedQuality.version).toBe(3)
      expect(upgradedQuality.nodes[0].label).toBe('Custom quality hold trigger')
      expect(upgradedQuality.bpc?.bpcAreaId).toBe('plan-to-produce')
      expect(upgradedStore.getBlueprintRevision('quality-hold-recovery', 1)?.snapshot.bpc).toBeUndefined()

      // Starter process records also receive backfilled BPC metadata via append-only v2 revisions.
      const upgradedProcesses = upgradedStore.listProcesses()
      expect(upgradedProcesses).toHaveLength(3)
      for (const proc of upgradedProcesses) {
        expect(proc.bpc).toBeDefined()
        expect(proc.version).toBe(2)
      }
      await upgradedStore.close()
      upgradedStore = undefined
    } finally {
      await legacyStore?.close()
      await upgradedStore?.close()
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    }
  })

  it.each(blueprints.map(bp => [bp.bpc?.bpcAreaId ?? bp.id, bp.id, bp] as const))(
    'validates, compiles, verifies readback, simulates credits/ROI, lays out, and exports report/Mermaid for %s (%s)',
    (_areaId, _id, blueprint) => {
      // 1. BPC taxonomy metadata matches canonical October 2026 taxonomy
      expect(blueprint.bpc).toBeDefined()
      const area = findBpcArea(blueprint.bpc!.bpcAreaId)
      expect(area).toBeDefined()
      expect(blueprint.bpc!.bpcRelease).toBe(BPC_RELEASE)
      expect(blueprint.bpc!.bpcAreaTitle).toBe(area!.bpcAreaTitle)
      expect(blueprint.bpc!.bpcSequenceId).toBe(area!.bpcSequenceId)

      // 2. Domain + server schema validation + narrative safety
      expect(() => requireValidBlueprint(blueprint)).not.toThrow()
      expect(serverBlueprintSchema.safeParse(blueprint).success).toBe(true)
      expect(hasUnsafeNarrative(blueprint)).toBe(false)

      // 3. Copilot Studio draft plan + MCP Logic Apps compiler + strict readback verification, compiled the way the app
      // validates and creates drafts (binary decisions included, embedded `shared_agentnode` binding)
      const process: ManagedProcess = {
        id: `process-${blueprint.id}`,
        version: 1,
        name: blueprint.name,
        businessArea: blueprint.bpc!.bpcAreaTitle,
        ownerRole: 'Process owner',
        blueprintId: blueprint.id,
        outcome: {
          description: `Governed ${blueprint.bpc!.bpcAreaTitle} workflow`,
          metric: 'Cycle time from trigger to approved draft',
          direction: 'reduce',
        },
        bpc: blueprint.bpc,
        workflows: [],
      }
      const plan = buildStudioDraftPlan(process, blueprint, { includeDecisions: true })
      expect(plan.agents.length).toBeGreaterThanOrEqual(1)
      expect(plan.agents.length).toBeLessThanOrEqual(4)
      expect(plan.decisions?.length ?? 0, `Template ${blueprint.id} must compile at least one decision condition`).toBeGreaterThanOrEqual(1)
      const compiled = compileStudioWorkflowDefinition(plan, EMBEDDED_AGENT_NODE_BINDING)
      const verification = verifyWorkflowDefinitionReadback(plan, EMBEDDED_AGENT_NODE_BINDING, compiled)
      expect(verification.matches, `Readback verification failed for ${blueprint.id}: ${verification.driftReasons.join('; ')}`).toBe(true)

      // 4. Credit, token & D365 ERP MCP simulation + Outcomes ROI
      const projection = projectBlueprintCreditOutcomes(blueprint, DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS)
      expect(projection.paths.normal.stoppedEarly).toBe(false)
      expect(projection.paths.rejected.stoppedEarly).toBe(true)
      expect(projection.paths.normal.totalCredits).toBeGreaterThan(0)
      expect(projection.monthlyCredits).toBeGreaterThan(0)

      // 5. HTML report + Mermaid export + deterministic map layout
      const report = buildBlueprintReport(blueprint, { generatedAt: '2026-10-15T00:00:00.000Z' })
      expect(report).toContain('<!doctype html>')
      expect(report).toContain(blueprint.name)
      expect(report).not.toContain('<script')

      const mermaid = toMermaid(blueprint)
      expect(mermaid).toContain('flowchart TD')

      const overviewLayout = arrangeBlueprintGraph(blueprint, 'LR', true)
      expect(overviewLayout.nodes.length).toBeGreaterThanOrEqual(3)
      const detailedLayout = arrangeBlueprintGraph(blueprint, 'LR', false)
      expect(detailedLayout.nodes).toHaveLength(blueprint.nodes.length)
      for (const positioned of [...overviewLayout.nodes, ...detailedLayout.nodes]) {
        expect(Number.isFinite(positioned.position.x)).toBe(true)
        expect(Number.isFinite(positioned.position.y)).toBe(true)
      }
    },
  )
})
