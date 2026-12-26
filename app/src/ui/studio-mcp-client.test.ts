import { describe, expect, it } from 'vitest'
import { initialProcessCatalog } from '../domain/process-catalog'
import { getSeedBlueprints } from '../domain/seeds'
import {
  checkableDrafts,
  createStudioMcpDraft,
  describeKnownCreditCapacity,
  describeReverifyFailure,
  describeUnresolvedPublish,
  fetchStudioConnectionStatus,
  fetchStudioEnvironments,
  fetchStudioMcpInventory,
  fetchStudioMcpUnresolvedPublishes,
  publishableDrafts,
  reconcileStudioMcpPublish,
  reverifyStudioMcpDraft,
  selectStudioEnvironment,
  signedOutStatus,
  StudioMcpClientError,
  unresolvedPublishesFor,
  validateStudioMcpDraft,
  validationMatchesContext,
  type StudioConnectionStatus,
  type StudioMcpValidation,
} from './studio-mcp-client'

const ENV_ID = '11111111-1111-4111-8111-111111111111'
const FLOW_ID = '22222222-2222-4222-8222-222222222222'
const HASH = 'a'.repeat(64)

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const readyStatus: StudioConnectionStatus = {
  transport: 'mcp',
  bridgeVersion: '1.0.2',
  ring: 'prod',
  signedIn: true,
  signingIn: false,
  account: 'consultant@example.test',
  environment: { id: ENV_ID, name: 'FSCM Sandbox', type: 'Sandbox', location: 'unitedstates' },
  environmentAllowed: true,
  allowedEnvironmentTypes: ['sandbox', 'developer', 'trial'],
  onlineToolCount: 4,
  ready: true,
  checkedAt: '2026-12-12T00:00:00.000Z',
}

describe('describeKnownCreditCapacity (#91)', () => {
  const capacity = { status: 'known' as const, environmentId: ENV_ID, available: 539624.28, entitled: 375.42, used: 0, payAsYouGo: false, unit: 'credits', checkedAt: '2026-12-18T00:00:00.000Z' }

  it('states the live service figures as separate facts without implying entitlement caps availability', () => {
    expect(describeKnownCreditCapacity(capacity)).toBe('539,624.28 credits available (entitlement 375.42; used 0)')
    expect(describeKnownCreditCapacity({ ...capacity, payAsYouGo: true })).toBe('539,624.28 credits available (entitlement 375.42; used 0; pay-as-you-go enabled)')
  })

  it('omits a figure the service did not report instead of showing zero', () => {
    expect(describeKnownCreditCapacity({ ...capacity, entitled: null, used: null })).toBe('539,624.28 credits available')
    expect(describeKnownCreditCapacity({ ...capacity, available: null, unit: undefined })).toBe('Copilot Credits capacity reported (entitlement 375.42; used 0)')
  })
})

describe('signedOutStatus (#103)', () => {
  it('keeps what does not depend on the sign-in and drops what does', () => {
    const signedOut = signedOutStatus({ ...readyStatus, signInKey: 'a'.repeat(32), signingIn: true, contractVerified: true, contractCapturedAt: '2026-12-16T20:15:32.631Z' }, '2026-12-20T00:00:00.000Z')
    expect(signedOut).toEqual({
      transport: 'mcp', bridgeVersion: '1.0.2', ring: 'prod', signedIn: false, signingIn: false,
      allowedEnvironmentTypes: ['sandbox', 'developer', 'trial'], onlineToolCount: 0, ready: false, checkedAt: '2026-12-20T00:00:00.000Z',
    })
    for (const dropped of ['account', 'signInKey', 'environment', 'environmentAllowed', 'contractVerified', 'contractCapturedAt', 'lastError']) expect(signedOut, dropped).not.toHaveProperty(dropped)
  })

  it('is a status that the client accepts, also from an API that did not report the allowed types', async () => {
    const { allowedEnvironmentTypes: _omitted, ...older } = readyStatus
    for (const previous of [readyStatus, older]) {
      const signedOut = signedOutStatus(previous, '2026-12-20T00:00:00.000Z')
      expect(await fetchStudioConnectionStatus(async () => jsonResponse(signedOut))).toEqual(signedOut)
    }
  })
})

describe('Copilot Studio MCP UI client (#77)', () => {
  it('reads the workflows of the environment that the page shows, and says which, so that the service can refuse another (#108)', async () => {
    const report = { environmentId: ENV_ID, environmentName: 'FSCM Sandbox', workflows: [], unregisteredCount: 0, skippedEntries: 0, truncated: false, checkedAt: '2026-12-12T00:00:00.000Z' }
    const key = 'b'.repeat(32)
    await fetchStudioMcpInventory(async (url, init) => {
      expect(String(url)).not.toContain(key)
      expect(new Headers(init?.headers).get('X-Composer-Sign-In')).toBe(key)
      return jsonResponse(report)
    }, undefined, ENV_ID, key)
    const asked: string[] = []
    const answer = async (url: string | URL | Request) => { asked.push(String(url)); return jsonResponse(report) }
    await fetchStudioMcpInventory(answer, undefined, ENV_ID)
    await fetchStudioMcpInventory(answer)
    expect(asked).toEqual([`/api/studio/mcp/inventory?environmentId=${ENV_ID}`, '/api/studio/mcp/inventory'])
    await expect(fetchStudioMcpInventory(async () => jsonResponse({ code: 'STUDIO_ENVIRONMENT_MISMATCH', error: 'Nothing was read.' }, 409), undefined, ENV_ID))
      .rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_MISMATCH', status: 409 })
  })

  it('parses connection status and surfaces missing bridge errors clearly', async () => {
    const status = await fetchStudioConnectionStatus(async () => jsonResponse(readyStatus))
    expect(status.ready).toBe(true)
    expect(status.environment?.name).toBe('FSCM Sandbox')
    expect(status.allowedEnvironmentTypes).toEqual(['sandbox', 'developer', 'trial'])
    // The key of the sign-in is kept, because a page that loses it cannot tell that the sign-in changed.
    expect((await fetchStudioConnectionStatus(async () => jsonResponse({ ...readyStatus, signInKey: 'a'.repeat(32) }))).signInKey).toBe('a'.repeat(32))
    // An API that does not report the allowed types still parses.
    const { allowedEnvironmentTypes: _omitted, ...older } = readyStatus
    expect((await fetchStudioConnectionStatus(async () => jsonResponse(older))).allowedEnvironmentTypes).toBeUndefined()

    let caught: unknown
    try {
      await fetchStudioConnectionStatus(async () => jsonResponse({ code: 'STUDIO_BRIDGE_NOT_INSTALLED', error: 'Bridge not installed.' }, 503))
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(StudioMcpClientError)
    expect((caught as StudioMcpClientError).isBridgeMissing).toBe(true)
  })

  it('refuses ambiguous directory identities before selecting a target', async () => {
    for (const id of [' ', 'Same', 'SAME']) {
      await expect(fetchStudioEnvironments(undefined, async () => jsonResponse({
        environments: [{id:'Same', name:'North'}, {id, name:'East'}],
      }))).rejects.toThrow('missing or repeated IDs')
    }
  })

  it('lists environments, selects an environment, and surfaces refused production environments', async () => {
    const envs = await fetchStudioEnvironments('sandbox', async (url) => {
      expect(String(url)).toContain('query=sandbox')
      return jsonResponse({ environments: [{ id: ENV_ID, name: 'FSCM Sandbox', type: 'Sandbox' }] })
    })
    expect(envs).toHaveLength(1)

    const selected = await selectStudioEnvironment(ENV_ID, async () => jsonResponse(readyStatus))
    expect(selected.environmentAllowed).toBe(true)

    await expect(selectStudioEnvironment('prod-env', async () => jsonResponse({
      code: 'STUDIO_ENVIRONMENT_REFUSED',
      error: 'Production environments are not allowed.',
    }, 403))).rejects.toMatchObject({ code: 'STUDIO_ENVIRONMENT_REFUSED', status: 403 })
  })

  it('validates and creates service-verified drafts and invalidates confirmation on any context drift', async () => {
    const blueprint = getSeedBlueprints()[0]
    const process = initialProcessCatalog([blueprint])[0]
    const validationPayload: StudioMcpValidation = {
      valid: true,
      environmentId: ENV_ID,
      environmentName: 'FSCM Sandbox',
      displayName: 'PBC Quality hold v1',
      ownedFieldsHash: HASH,
      findings: [{ severity: 'info', message: 'Validated cleanly.' }],
      plan: {
        name: 'PBC Quality hold v1',
        processId: process.id,
        processVersion: process.version,
        blueprintId: blueprint.id,
        blueprintVersion: blueprint.version,
        agentCount: 4,
        unconfiguredNodeCount: 10,
      },
    }

    const validation = await validateStudioMcpDraft({
      processId: process.id,
      processVersion: process.version,
      blueprintVersion: blueprint.version,
    }, async () => jsonResponse(validationPayload))
    expect(validationMatchesContext(validation, readyStatus, process, blueprint)).toBe(true)
    expect(validationMatchesContext(validation, readyStatus, { ...process, version: process.version + 1 }, blueprint)).toBe(false)
    expect(validationMatchesContext(validation, readyStatus, process, { ...blueprint, version: blueprint.version + 1 })).toBe(false)
    expect(validationMatchesContext(validation, { ...readyStatus, environment: { id: 'other-env', name: 'Other', type: 'Sandbox' } }, process, blueprint)).toBe(false)

    const updatedProcess = {
      ...process,
      version: process.version + 1,
      workflows: [{
        name: 'PBC Quality hold v1',
        url: `https://copilotstudio.microsoft.com/environments/${ENV_ID}/flows/${FLOW_ID}`,
        blueprintVersion: blueprint.version,
        linkedAt: '2026-12-12T00:00:00.000Z',
        lifecycle: 'draft' as const,
        verification: 'service-verified' as const,
        serviceRevision: 'rev-1',
        ownedFieldsHash: HASH,
      }],
    }
    const created = await createStudioMcpDraft({
      processId: process.id,
      processVersion: process.version,
      blueprintVersion: blueprint.version,
      confirmEnvironmentId: ENV_ID,
      confirmDisplayName: 'PBC Quality hold v1',
    }, async () => jsonResponse({
      draft: {
        workflowId: FLOW_ID,
        environmentId: ENV_ID,
        environmentName: 'FSCM Sandbox',
        url: `https://copilotstudio.microsoft.com/environments/${ENV_ID}/flows/${FLOW_ID}`,
        name: 'PBC Quality hold v1',
        revision: 'rev-1',
        lifecycle: 'draft',
        verification: 'service-verified',
        ownedFieldsHash: HASH,
        verifiedAt: '2026-12-12T00:00:00.000Z',
      },
      process: updatedProcess,
    }, 201))
    expect(created.draft.verification).toBe('service-verified')
    expect(created.process.workflows[0].verification).toBe('service-verified')
  })
})

describe('recovery from an unconfirmed publish (#106)', () => {
  const process = initialProcessCatalog([getSeedBlueprints()[0]])[0]
  const OTHER_FLOW_ID = '33333333-3333-4333-8333-333333333333'
  const UNLINKED_FLOW_ID = '44444444-4444-4444-8444-444444444444'
  const read = (overrides: Record<string, unknown>) => reconcileStudioMcpPublish(
    { processId: process.id, workflowId: FLOW_ID, confirmEnvironmentId: ENV_ID },
    async () => jsonResponse({
      result: { environmentId: ENV_ID, workflowId: FLOW_ID, state: 'Draft', published: false, revision: null, released: false, blocked: true, missing: false, aligned: null, recorded: false, checkedAt: '2026-12-18T00:00:00.000Z', ...overrides },
      process,
    }),
  )
  const attempt = (workflowId: string, processIds: string[], name: string | null) => ({ environmentId: ENV_ID, workflowId, at: '2026-12-18T00:00:00.000Z', processIds, name })

  it('refuses a check answer that does not say whether a block stands or whether the workflow is missing', async () => {
    await expect(read({})).resolves.toMatchObject({ result: { blocked: true, missing: false } })
    await expect(read({ blocked: undefined })).rejects.toBeInstanceOf(StudioMcpClientError)
    await expect(read({ missing: undefined })).rejects.toBeInstanceOf(StudioMcpClientError)
  })

  it('asks the server which attempts are unconfirmed, for the environment it names, takes any number of them, and refuses an answer in another shape', async () => {
    const asked: string[] = []
    const attempts = await fetchStudioMcpUnresolvedPublishes(ENV_ID, async (url) => {
      asked.push(String(url))
      return jsonResponse({ attempts: [attempt(FLOW_ID, [process.id], 'PBC Quality hold v1'), attempt(UNLINKED_FLOW_ID, [], null)] })
    })
    expect(asked).toEqual([`/api/studio/mcp/publish/unresolved?environmentId=${ENV_ID}`])
    expect(attempts).toHaveLength(2)
    const many = Array.from({ length: 700 }, (_, index) => attempt(`00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, [], null))
    await expect(fetchStudioMcpUnresolvedPublishes(ENV_ID, async () => jsonResponse({ attempts: many }))).resolves.toHaveLength(700)
    await expect(fetchStudioMcpUnresolvedPublishes(ENV_ID, async () => jsonResponse({ attempts: [{ workflowId: FLOW_ID }] }))).rejects.toBeInstanceOf(StudioMcpClientError)
    await expect(fetchStudioMcpUnresolvedPublishes(ENV_ID, async () => jsonResponse({ code: 'INVALID_STUDIO_CONNECTION_REQUEST', error: 'Invalid.' }, 400))).rejects.toMatchObject({ status: 400 })
  })

  it('offers a check in every process that links the workflow and in all of them when none does, and in no unrelated process', () => {
    const own = attempt(FLOW_ID, [process.id], 'PBC Quality hold v1')
    const unlinked = attempt(UNLINKED_FLOW_ID, [], null)
    const anotherProcess = attempt(OTHER_FLOW_ID, ['another-process'], 'PBC Invoice v1')
    const shared = attempt('55555555-5555-4555-8555-555555555555', ['creating-process', process.id], 'PBC Shared v1')
    expect(unresolvedPublishesFor([own, unlinked, anotherProcess], process.id)).toEqual([own, unlinked])
    expect(unresolvedPublishesFor([own, unlinked, anotherProcess], 'another-process')).toEqual([unlinked, anotherProcess])
    // A reference in another process does not take the attempt away from the process that created the workflow.
    expect(unresolvedPublishesFor([shared], 'creating-process')).toEqual([shared])
    expect(unresolvedPublishesFor([shared], process.id)).toEqual([shared])
    expect(unresolvedPublishesFor([], process.id)).toEqual([])
  })

  it('names an attempt by its workflow, and by a short id when no process links it', () => {
    expect(describeUnresolvedPublish(attempt(FLOW_ID, [process.id], 'PBC Quality hold v1'))).toBe('PBC Quality hold v1')
    expect(describeUnresolvedPublish(attempt(UNLINKED_FLOW_ID, [], null))).toBe('a workflow that no process links any more (44444444)')
  })

  describe('which drafts can be checked and published', () => {
    const link = (overrides: Record<string, unknown> = {}) => ({
      name: 'PBC Quality hold v1',
      url: `https://copilotstudio.microsoft.com/environments/${ENV_ID}/flows/${FLOW_ID}`,
      blueprintVersion: 2,
      linkedAt: '2026-12-18T00:00:00.000Z',
      lifecycle: 'draft' as const,
      verification: 'service-verified' as const,
      serviceRevision: 'rev-1',
      ownedFieldsHash: HASH,
      ...overrides,
    })

    it('checks any draft that Composer created and verified in this environment, whatever blueprint revision it was made for, and publishes only one made for the current revision', () => {
      const current = link()
      const older = link({ blueprintVersion: 1, url: `https://copilotstudio.microsoft.com/environments/${ENV_ID}/flows/33333333-3333-4333-8333-333333333333` })
      expect(checkableDrafts([current, older], ENV_ID)).toEqual([current, older])
      expect(publishableDrafts([current, older], ENV_ID, 2)).toEqual([current])
      expect(publishableDrafts([current, older], ENV_ID, 1)).toEqual([older])
      // The environment is compared without regard to case, and none selected means none offered.
      expect(checkableDrafts([current], ENV_ID.toUpperCase())).toEqual([current])
      expect(checkableDrafts([current], undefined)).toEqual([])
    })

    it('offers neither for a link a person typed in, a workflow that is published already, another environment, or a link that cannot be read', () => {
      const others = [
        link({ verification: 'user-linked' }),
        link({ lifecycle: 'published' }),
        link({ url: `https://copilotstudio.microsoft.com/environments/99999999-9999-4999-8999-999999999999/flows/${FLOW_ID}` }),
        link({ url: 'https://example.test/not-a-workflow' }),
      ]
      expect(checkableDrafts(others, ENV_ID)).toEqual([])
      expect(publishableDrafts(others, ENV_ID, 2)).toEqual([])
    })

    it('can check a draft without a recorded revision but cannot publish it', () => {
      const withoutRevision = link({ serviceRevision: undefined })
      expect(checkableDrafts([withoutRevision], ENV_ID)).toEqual([withoutRevision])
      expect(publishableDrafts([withoutRevision], ENV_ID, 2)).toEqual([])
    })
  })
})

describe('verifying a draft again after its revision moved (#119)', () => {
  const process = initialProcessCatalog([getSeedBlueprints()[0]])[0]
  const request = { processId: process.id, workflowId: FLOW_ID, environmentId: ENV_ID, recordedRevision: 'rev-1' }
  const answer = (overrides: Record<string, unknown> = {}) => ({
    draft: { environmentId: ENV_ID, workflowId: FLOW_ID, previousRevision: 'rev-1', revision: 'rev-2', changed: true, checkedAt: '2026-12-19T00:00:00.000Z', ...overrides },
    process,
  })

  it('names the revision on record and reads the answer with the revision it is at now', async () => {
    const sent: { url: string; init?: RequestInit }[] = []
    const reply = await reverifyStudioMcpDraft(request, async (url, init) => {
      sent.push({ url: String(url), init })
      return jsonResponse(answer())
    })
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('/api/studio/mcp/reverify')
    expect(sent[0].init?.method).toBe('POST')
    expect(JSON.parse(String(sent[0].init?.body))).toEqual(request)
    expect(reply.draft).toMatchObject({ previousRevision: 'rev-1', revision: 'rev-2', changed: true })
    expect(reply.process.id).toBe(process.id)
  })

  it('refuses an answer that does not say what was recorded, and carries a refusal with its code', async () => {
    await expect(reverifyStudioMcpDraft(request, async () => jsonResponse(answer({ changed: undefined })))).rejects.toBeInstanceOf(StudioMcpClientError)
    await expect(reverifyStudioMcpDraft(request, async () => jsonResponse(answer({ revision: '' })))).rejects.toBeInstanceOf(StudioMcpClientError)
    await expect(reverifyStudioMcpDraft(request, async () => jsonResponse({ code: 'VERSION_CONFLICT', error: 'The blueprint has changed.' }, 409))).rejects.toMatchObject({ status: 409, code: 'VERSION_CONFLICT' })
  })

  it('says what happened in its own words, because the API messages for these codes describe other operations', () => {
    const fail = (code: string) => describeReverifyFailure(new StudioMcpClientError(409, code, 'The blueprint has changed. Reload it before saving your edits.'))
    expect(fail('VERSION_CONFLICT')).toMatch(/revision on record is not the one that you were shown/)
    expect(fail('NOT_FOUND')).toMatch(/no longer links that draft/)
    expect(fail('STUDIO_CALL_REFUSED')).toMatch(/did not record a new revision/)
    expect(fail('STUDIO_WRITE_UNCERTAIN')).toMatch(/earlier publish of this workflow/)
    expect(fail('NATIVE_BUSY')).toMatch(/busy with another Copilot Studio request/)
    expect(fail('STUDIO_CALL_FAILED')).toMatch(/could not be read, so nothing was recorded/)
    expect(fail('STUDIO_CALL_TIMEOUT')).toMatch(/could not be read, so nothing was recorded/)
    // Anything else keeps what the API said, and a failure that is not from the API keeps its own message.
    expect(fail('STUDIO_ENVIRONMENT_MISMATCH')).toBe('The blueprint has changed. Reload it before saving your edits.')
    expect(describeReverifyFailure(new Error('Network down.'))).toBe('Network down.')
    expect(describeReverifyFailure('nothing useful')).toBe('Verifying the draft again failed.')
  })
})

it('keeps the desktop preference after disconnect without claiming a saved account', async () => {
  const status = await fetchStudioConnectionStatus(async () => jsonResponse({
    ...readyStatus, rememberStudio: true, credentialsPersisted: false,
  }))
  expect(status.credentialsPersisted).toBe(false)
  const cleared = signedOutStatus({ ...status, credentialsPersisted: true }, readyStatus.checkedAt)
  expect(cleared.rememberStudio).toBe(true)
  expect(cleared).not.toHaveProperty('credentialsPersisted')
})
