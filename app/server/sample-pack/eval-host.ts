import { stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Blueprint } from '../../src/domain/contracts.js'
import { DEFAULT_DATA_DIRECTORY } from '../paths.js'
import type { PackRendition } from './eval.js'
import { HOST_ERROR_KINDS } from '../agent-host/generation-diagnostic.js'

export class HostedTurnFailure extends Error {
  readonly category
  constructor(status: number, header: string | null) {
    super(`/api/agent-host/generate answered ${status} AGENT_HOST_TURN_FAILED`)
    this.category = HOST_ERROR_KINDS.find(kind => kind === header)
  }
}

interface HostStatus {
  readonly available: boolean
  readonly consent: { readonly workspaceId: string; readonly accepted: boolean; readonly acknowledgedDisclosure: boolean }
}

async function call<T>(apiBase: string, path: string, init?: { method: 'POST'; body: unknown; timeoutMs?: number; onCorrection?:()=>void }): Promise<T> {
  // The address is resolved as a URL, so a trailing slash on the base never doubles the one that starts the path.
  const response = await fetch(new URL(path, apiBase), {
    method: init?.method ?? 'GET',
    headers: init ? { 'Content-Type': 'application/json', 'X-Composer-Evaluation': '1' } : undefined,
    body: init ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(init?.timeoutMs ?? 20_000),
  })
  if(response.headers.get('X-Composer-Correction')==='1')init?.onCorrection?.()
  const payload = await response.json().catch(() => ({})) as T & { error?: string; code?: string }
  if (!response.ok && path === '/api/agent-host/generate' && payload.code === 'AGENT_HOST_TURN_FAILED') {
    throw new HostedTurnFailure(response.status, response.headers.get('X-Composer-Host-Kind'))
  }
  if (!response.ok) throw new Error(`${path} answered ${response.status}${payload.code ? ` ${payload.code}` : ''}${payload.error ? `: ${payload.error}` : ''}`)
  return payload
}

export const readHostStatus = (apiBase: string): Promise<HostStatus> => call<HostStatus>(apiBase, '/api/agent-host/status')

const sameDirectory = (left: string, right: string): boolean => resolve(left).toLowerCase() === resolve(right).toLowerCase()

/** A file in a data directory that sets the directory apart as an evaluation workspace. */
export const EVALUATION_WORKSPACE_MARKER = '.pbc-sample-eval'

async function isEvaluationWorkspace(directory: string): Promise<boolean> {
  try {
    return (await stat(join(directory, EVALUATION_WORKSPACE_MARKER))).isFile()
  } catch {
    return false
  }
}

/**
 * Consent belongs to a workspace, and sending a document to GitHub Copilot is the user's decision. A data directory that
 * differs from the default can still be the user's own workspace (PBC_DATA_DIR), so consent is recorded only where the
 * directory holds the evaluation marker, and never in the default directory.
 */
export async function acceptEvaluationConsent(apiBase: string, status: HostStatus): Promise<void> {
  const workspace = status.consent.workspaceId
  if (sameDirectory(workspace, DEFAULT_DATA_DIRECTORY)) {
    throw new Error('Refusing to record consent in your own workspace. Start a separate API with its own PBC_DATA_DIR and point --api at it.')
  }
  if (!await isEvaluationWorkspace(workspace)) {
    throw new Error(`Refusing to record consent in ${workspace}, which is not marked as an evaluation workspace. Create an empty ${EVALUATION_WORKSPACE_MARKER} file in a separate data directory, start the API with it, and point --api at it (see --help).`)
  }
  await call(apiBase, '/api/agent-host/consent', { method: 'POST', body: { accepted: true, acknowledgedDisclosure: true, disclosureVersion:2 } })
}

/** Generates a blueprint from one sample file with the Copilot-hosted generator, the way the Sources drawer would. */
export async function generateWithHost(apiBase: string, rendition: PackRendition, onCorrection?:()=>void): Promise<Blueprint> {
  const title = rendition.expectations.title
  const { blueprint } = await call<{ blueprint: Blueprint }>(apiBase, '/api/agent-host/generate', {
    method: 'POST',
    timeoutMs: 240_000, onCorrection,
    body: {
      name: title,
      domain: rendition.expectations.domain,
      documents: [{ id: 'requirement-document', title, text: rendition.text, ...(rendition.structure ? {structure: rendition.structure} : {}), kind: 'requirement', provenance: 'user' }],
    },
  })
  return blueprint
}
