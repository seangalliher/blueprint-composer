import JSZip from 'jszip'
import type { Blueprint } from './contracts'
import { draftBusinessSkill, renderAgentSkill, validateAgentSkill } from './business-skill'

const encoder = new TextEncoder()

/** What every file of the archive carries as its date, so that the same skill gives the same bytes on any day and in any time zone. */
const ARCHIVE_DATE = new Date('2000-01-01T00:00:00.000Z')

/** What a `.skill` file does not carry, in words for the person who downloads it. */
const LEFT_OUT: readonly string[] = [
  'Only the skill is in this file. The prompts, the evidence excerpts and the modeled cost and value are in the process kit.',
  'The skill is a draft that has not been reviewed as a skill, whether or not its blueprint was, and the file says so in its front matter. The Composer does not yet record who reviews a skill.',
  'Who may use the skill is set in the service that it is uploaded to, and not in this file.',
]

export interface AgentSkillPackage {
  /** The name of the file, which is the name of the skill and `.skill`. */
  readonly fileName: string
  readonly skillName: string
  /** A ZIP archive with one folder, named as the skill, that holds `SKILL.md`. */
  readonly bytes: Uint8Array
  readonly leftOut: readonly string[]
}

/**
 * The draft business skill of one blueprint revision as a `.skill` file, which Copilot Cowork takes as an upload and which holds a skill
 * the way any Agent Skills host reads one. Its `SKILL.md` is the one that the process kit holds, written by the same code, and it is
 * checked against the same limits, so a skill that Copilot Cowork would refuse is refused here and is not cut. The blueprint is read
 * and copied before anything is awaited. Nothing is approved, uploaded or run.
 */
export async function packageAgentSkill(source: Blueprint): Promise<AgentSkillPackage> {
  const skill = draftBusinessSkill(source)
  const text = renderAgentSkill(skill)
  const check = validateAgentSkill(text)
  if (!check.valid || check.name !== skill.name) throw new Error(`The draft skill is not a valid Agent Skill: ${check.errors.join(' ') || 'its name is not the one that was written.'}`)
  const archive = new JSZip()
  // The file is encoded as a whole before it is given to JSZip, which would otherwise encode a string in chunks and could split a
  // character outside the Basic Multilingual Plane.
  archive.file(`${skill.name}/SKILL.md`, encoder.encode(text), { date: ARCHIVE_DATE, createFolders: false })
  const bytes = await archive.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 }, platform: 'UNIX' })
  return { fileName: `${skill.name}.skill`, skillName: skill.name, bytes, leftOut: LEFT_OUT }
}
