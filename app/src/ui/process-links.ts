import { managedProcessSchema, type ManagedProcess, type WorkflowLink } from '../domain/process-catalog'
import { requestJson } from './workbench'

export type WorkflowInput = Pick<WorkflowLink, 'name' | 'url' | 'blueprintVersion' | 'lifecycle'>

function validatedProcess(value: unknown): ManagedProcess {
  const result = managedProcessSchema.safeParse(value)
  if (!result.success) throw new Error(result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; '))
  return result.data
}

export function addProcessWorkflow(process: ManagedProcess, input: WorkflowInput): ManagedProcess {
  return validatedProcess({
    ...process,
    workflows: [...process.workflows, {
      name: input.name,
      url: input.url.trim(),
      blueprintVersion: input.blueprintVersion,
      lifecycle: input.lifecycle,
      linkedAt: new Date().toISOString(),
      verification: 'user-linked',
    }],
  })
}

export async function saveManagedProcess(draft: ManagedProcess, isNew: boolean, signal?: AbortSignal): Promise<ManagedProcess> {
  const payload = validatedProcess(draft)
  const response = await requestJson<unknown>('/api/process-catalog', { method: 'POST', body: JSON.stringify(payload), signal })
  const result = managedProcessSchema.safeParse(response)
  if (!result.success) throw new Error('The API returned an invalid process record. Your edits are retained.')
  if (result.data.id !== payload.id || result.data.blueprintId !== payload.blueprintId || result.data.version !== (isNew ? 1 : payload.version + 1)) {
    throw new Error('The API did not confirm this process version. Your edits are retained.')
  }
  return result.data
}
