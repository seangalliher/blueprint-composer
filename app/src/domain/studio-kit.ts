import { knownRevision } from './studio-evidence.js'
import { z } from 'zod'
import { studioWorkflowIdentity, type ManagedProcess } from './process-catalog.js'
import type { Blueprint } from './contracts'

const match = z.strictObject({
  displayName: z.literal(true),
  name: z.literal(true),
  goal: z.literal(true),
  references: z.literal(true),
  structure: z.literal(true),
  changedSteps: z.array(z.never()).length(0),
  extraSteps: z.literal(0),
  checkedAt: z.iso.datetime(),
})

export function exactStudioMatch(report: unknown) {
  return match.safeParse(report).success
}

// A matched agent map can support inspection. Kit export still requires workflow-only evidence.
export function inspectionMatch(report: unknown) {
  const parsed = match.extend({standalone:z.object({ unresolved:z.literal(false) }).optional()}).safeParse(report)
  return parsed.success
}

export interface StudioKitInput {
  processId: string
  processVersion: number
  blueprintId: string
  blueprintVersion: number
  environment: string
  links: { id: string; revision: string }[]
  comparison: unknown
}

export function studioSetup(
  input: StudioKitInput,
  process: ManagedProcess | undefined,
  b: Blueprint,
  builtAt: string,
) {
  const result = match.safeParse(input.comparison)
  if (
    !result.success ||
    !process ||
    process.id !== input.processId ||
    process.version !== input.processVersion ||
    b.id !== process.blueprintId ||
    b.id !== input.blueprintId ||
    b.version !== input.blueprintVersion ||
    Date.parse(result.data.checkedAt) > Date.parse(builtAt) ||
    !Array.isArray(input.links) ||
    !input.links.length ||
    input.links.length > 10 ||
    new Set(input.links.map((l) => l.id)).size !== input.links.length
  ) {
    throw Error('Compare the saved Studio process again before downloading this kit.')
  }
  for (const link of input.links) {
    const candidates = process.workflows.filter((w) => {
      const identity = studioWorkflowIdentity(w.url)
      return identity && identity.environmentId === input.environment && identity.workflowId === link.id
    })
    const w = candidates[0]
    if (
      candidates.length !== 1 ||
      w.verification !== 'service-verified' ||
      !w.ownedFieldsHash ||
      w.blueprintVersion !== b.version ||
      !knownRevision(w.serviceRevision) ||
      w.serviceRevision !== link.revision
    ) {
      throw Error('A workflow link or revision changed. Refresh the portfolio and compare again.')
    }
  }
  // Construct an allowlisted summary. Never serialize the supplied comparison or references.
  return { checkedAt: result.data.checkedAt, workflows: input.links.length }
}

export function setupGuide(summary: ReturnType<typeof studioSetup>) {
  return [
    '# Set up the Studio process',
    '',
    'Composer compared a saved process in the source sandbox on ' + summary.checkedAt + '.',
    'Its name, goal, ordered steps and references matched the preview at that time.',
    'Workflow references checked — ' + summary.workflows + '.',
    'This comparison does not establish publication, successful runs or business outcomes.',
    '',
    '## In the receiving organization',
    '',
    '1. Confirm the process owner, goal and metric in kit.yaml. Review the steps and approvals with the team.',
    '2. Locate the corresponding workflows in one target sandbox. Verify the revision and ownership of each one.',
    '3. Look for an existing Studio process before creating one. If absent, ask an authorized owner to create a draft process in Studio with the agreed goal and steps.',
    '4. Link the target workflows as references only. Never instruct a process agent to invoke them. Keep inline agents inside their workflows.',
    '5. In Composer, open the process, choose Workflows and Preview a Studio process. Select verified links, enter the target process agent ID and choose Compare with Studio.',
    '6. Resolve differences before a separate owner review. No approval, connection, deployment or run transfers with this kit.',
    '',
  ].join('\n')
}
