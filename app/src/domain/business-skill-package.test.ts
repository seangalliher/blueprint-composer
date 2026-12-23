import JSZip from 'jszip'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateAgentSkill } from './business-skill'
import { packageAgentSkill } from './business-skill-package'
import { buildProcessKit } from './process-kit'
import { escapeHeavyBlueprint } from './process-kit-fixtures'
import { getSeedBlueprints } from './seeds'

const blueprints = getSeedBlueprints()

afterEach(() => vi.useRealTimers())

describe('business skill package (.skill)', () => {
  it('holds the skill that the process kit holds, alone in a folder that is named as the skill, for every template', async () => {
    for (const blueprint of blueprints) {
      const made = await packageAgentSkill(blueprint)
      const kit = await buildProcessKit(blueprint, { builtAt: '2026-12-18T12:00:00.000Z' })
      expect(made.skillName, blueprint.id).toBe(kit.skillName)
      expect(made.fileName, blueprint.id).toBe(`${kit.skillName}.skill`)
      const archive = await JSZip.loadAsync(made.bytes)
      expect(Object.keys(archive.files), blueprint.id).toEqual([`${kit.skillName}/SKILL.md`])
      const text = await archive.file(`${kit.skillName}/SKILL.md`)!.async('string')
      expect(text, blueprint.id).toBe(kit.files.find(file => file.path === `skills/${kit.skillName}/SKILL.md`)!.content)
      expect(validateAgentSkill(text).valid, blueprint.id).toBe(true)
    }
  })

  it('gives the same bytes for the same blueprint on any day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T05:00:00.000Z'))
    const first = await packageAgentSkill(blueprints[2])
    vi.setSystemTime(new Date('2031-03-01T23:59:59.000Z'))
    const later = await packageAgentSkill(blueprints[2])
    expect(Buffer.from(later.bytes).equals(Buffer.from(first.bytes))).toBe(true)
    const archive = await JSZip.loadAsync(first.bytes)
    for (const entry of Object.values(archive.files)) expect(entry.date.toISOString()).toBe('2000-01-01T00:00:00.000Z')
  })

  it('reads the blueprint before anything is awaited, so a caller that changes it meanwhile cannot change the file', async () => {
    const blueprint = structuredClone(blueprints[1])
    const pending = packageAgentSkill(blueprint)
    blueprint.nodes[0].label = 'A label that was changed after the call'
    blueprint.name = 'A name that was changed after the call'
    const made = await pending
    const text = await (await JSZip.loadAsync(made.bytes)).file(`${made.skillName}/SKILL.md`)!.async('string')
    expect(text).not.toContain('was changed after the call')
    expect(text).toContain(blueprints[1].nodes[0].label)
  })

  it('refuses a blueprint that is not valid, and a skill that Copilot Cowork would refuse, instead of cutting it', async () => {
    await expect(packageAgentSkill({ ...blueprints[0], nodes: [] })).rejects.toThrow()
    await expect(packageAgentSkill(escapeHeavyBlueprint())).rejects.toThrow(/more than the 1,000,000 that Copilot Cowork takes/)
  })
})
