import { describe, expect, it } from 'vitest'
import { OPERATION_STATES } from '../../server/provisioning/schemas'
import { createProvisioning, fetchProvisioning, fetchProvisioningOperation, identityMatch, isWaitedFor, operationBadge, operationScope, operationStateLabels, operationToShow, planProvisioning, planStillConfirmable, requestProblems, sendOutcomeUnknown, signInDiffers, stopProvisioningOperation, type ProvisioningOperation } from './provisioning-client'
import { StudioMcpClientError } from './studio-mcp-client'

const valid = { name: 'Composer Sandbox', type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English', domain: '' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const operation = {
  id: 'operation-1', planHash: 'a'.repeat(64), provider: 'pac', request: { name: 'Composer Sandbox', type: 'Sandbox' as const, region: 'unitedstates', currency: 'USD', language: 'English' },
  providerIdentity: { account: 'maker@example.test', tenantId: '00000000-0000-4000-8000-000000000001' },
  composerIdentity: { account: 'maker@example.test', tenantId: '00000000-0000-4000-8000-000000000001' }, hintEnvironmentIds: [],
  state: 'submitted', startedAt: '2026-12-20T12:00:00.000Z', updatedAt: '2026-12-20T12:00:05.000Z', note: 'Waiting.',
}

describe('the client of the routes that create an environment (#109)', () => {
  it('says what is wrong with each field of a request, once, and nothing for a field that is right or an empty optional one', () => {
    expect(requestProblems(valid)).toEqual({})
    expect(requestProblems({ ...valid, domain: 'composer-sbx' })).toEqual({})
    const wrong = requestProblems({ name: 'ab', type: 'Production', region: 'US East', currency: 'dollars', language: '9', domain: 'a--b' })
    expect(Object.keys(wrong).sort()).toEqual(['currency', 'domain', 'language', 'name', 'region', 'type'])
    expect(wrong.type).toBe('Choose one of: Sandbox, Developer.')
    expect(wrong.region).toContain('lower-case name')
    expect(wrong.domain).toContain('single hyphens')
  })

  it('has a label and a tone for every state of a request, and none of them says more than the service knows', () => {
    expect(Object.keys(operationStateLabels).sort()).toEqual([...OPERATION_STATES].sort())
    for (const label of Object.values(operationStateLabels)) expect(label.label).toBeTruthy()
    // `ambiguous` is also the answer for one environment that does not fit (its type is another, or it is not the one that the provider named).
    expect(operationStateLabels.ambiguous.label).toBe('Could not identify the environment')
    expect(Object.values(operationStateLabels).map(label => label.label).join(' ')).not.toMatch(/more than one/i)
  })

  it('does not show an environment that was only found by its name as available', () => {
    expect(operationBadge({ state: 'available', correlation: 'id' })).toEqual({ label: 'Available', tone: 'success' })
    expect(operationBadge({ state: 'available', correlation: 'name' })).toEqual({ label: 'Found by name', tone: 'warning' })
    expect(operationBadge({ state: 'available' })).toEqual({ label: 'Available', tone: 'success' })
    expect(operationBadge({ state: 'submitted', correlation: 'name' })).toEqual(operationStateLabels.submitted)
    expect(operationBadge({ state: 'ambiguous' })).toEqual(operationStateLabels.ambiguous)
  })

  it('does not show an environment that was found under another sign-in as available, and does not call one available when it cannot tell which sign-in it has', () => {
    expect(operationBadge({ state: 'available', correlation: 'id' }, 'different')).toEqual({ label: 'Found under another sign-in', tone: 'warning' })
    expect(operationBadge({ state: 'available', correlation: 'name' }, 'different')).toEqual({ label: 'Found under another sign-in', tone: 'warning' })
    expect(operationBadge({ state: 'available', correlation: 'id' }, 'unknown')).toEqual({ label: 'Found earlier', tone: 'warning' })
    expect(operationBadge({ state: 'available', correlation: 'name' }, 'unknown')).toEqual({ label: 'Found earlier', tone: 'warning' })
    expect(operationBadge({ state: 'submitted' }, 'different')).toEqual(operationStateLabels.submitted)
    expect(operationBadge({ state: 'uncertain' }, 'unknown')).toEqual(operationStateLabels.uncertain)
  })

  describe('which sign-in a request was made under', () => {
    const first = '00000000-0000-4000-8000-000000000001'
    const second = '00000000-0000-4000-8000-000000000002'
    const made = { composerIdentity: { account: 'maker@example.test', tenantId: first } }

    it('is the same while the account and the tenant are, whatever the case', () => {
      expect(operationScope(made, { composerAccount: 'maker@example.test', composerTenantId: first })).toBe('same')
      expect(operationScope(made, { composerAccount: 'Maker@Example.Test', composerTenantId: first.toUpperCase() })).toBe('same')
    })

    it('is different for another account or another tenant', () => {
      expect(operationScope(made, { composerAccount: 'someone.else@example.test', composerTenantId: first })).toBe('different')
      expect(operationScope(made, { composerAccount: 'maker@example.test', composerTenantId: second })).toBe('different')
      // Another account is different whether or not a tenant is known.
      expect(operationScope(made, { composerAccount: 'someone.else@example.test' })).toBe('different')
    })

    it('is not known when the service could not read the sign-in, or the tenant of it, or the request names no tenant', () => {
      expect(operationScope(made, {})).toBe('unknown')
      expect(operationScope(made, { composerTenantId: first })).toBe('unknown')
      expect(operationScope(made, { composerAccount: 'maker@example.test' })).toBe('unknown')
      expect(operationScope({ composerIdentity: { account: 'maker@example.test' } }, { composerAccount: 'maker@example.test', composerTenantId: second })).toBe('unknown')
      expect(operationScope({ composerIdentity: { account: 'maker@example.test' } }, { composerAccount: 'maker@example.test' })).toBe('unknown')
    })
  })

  describe('whether the sign-in that the page shows is the one that was read under', () => {
    it('is not claimed to have changed while the key of the sign-in is the same', () => {
      expect(signInDiffers({ composerSignInKey: 'a'.repeat(32) }, 'a'.repeat(32))).toBe(false)
    })

    it('has changed when the key is another, which is how the same account in another tenant shows, and when the page shows no sign-in at all', () => {
      expect(signInDiffers({ composerSignInKey: 'a'.repeat(32) }, 'b'.repeat(32))).toBe(true)
      expect(signInDiffers({ composerSignInKey: 'a'.repeat(32) }, undefined)).toBe(true)
    })

    it('claims nothing when nothing was read, or when the reading could not say who was signed in', () => {
      expect(signInDiffers(null, 'a'.repeat(32))).toBe(false)
      expect(signInDiffers({}, 'a'.repeat(32))).toBe(false)
      expect(signInDiffers({}, undefined)).toBe(false)
    })
  })

  describe('whether the tool acts as the sign-in of Copilot Studio', () => {
    const first = '00000000-0000-4000-8000-000000000001'
    const second = '00000000-0000-4000-8000-000000000002'
    const tool = { account: 'maker@example.test', tenantId: first }

    it('says so only when both the account and the tenant are known and the same, whatever the case', () => {
      expect(identityMatch(tool, { composerAccount: 'maker@example.test', composerTenantId: first })).toBe('same')
      expect(identityMatch({ account: 'Maker@Example.Test', tenantId: first.toUpperCase() }, { composerAccount: 'maker@example.test', composerTenantId: first })).toBe('same')
    })

    it('says what differs, and what it cannot tell', () => {
      expect(identityMatch(tool, { composerAccount: 'someone.else@example.test', composerTenantId: first })).toBe('different-account')
      // The same account name in another tenant, as a guest account has, is not the same sign-in.
      expect(identityMatch(tool, { composerAccount: 'maker@example.test', composerTenantId: second })).toBe('different-tenant')
      expect(identityMatch(undefined, { composerAccount: 'maker@example.test', composerTenantId: first })).toBe('unknown-tool')
      expect(identityMatch(tool, { composerTenantId: first })).toBe('unknown-studio')
      expect(identityMatch(tool, { composerAccount: 'maker@example.test' })).toBe('unknown-tenant')
    })
  })

  it('knows when it is not known whether a request was sent: only a refusal of the service says that it was not', () => {
    for (const status of [400, 403, 404, 409, 422]) expect(sendOutcomeUnknown(new StudioMcpClientError(status, 'PROVISIONING_BUSY', 'Refused.')), String(status)).toBe(false)
    // An error of the service itself, an answer that was not understood (a success that could not be read), a failure of the connection and a request that was ended.
    for (const failure of [
      new StudioMcpClientError(500, 'INTERNAL_ERROR', 'Failed.'), new StudioMcpClientError(504, 'STUDIO_CALL_TIMEOUT', 'Late.'), new StudioMcpClientError(202, 'INVALID_RESPONSE', 'Unexpected.'),
      new TypeError('Failed to fetch'), new DOMException('Aborted', 'AbortError'), undefined,
    ]) expect(sendOutcomeUnknown(failure), String(failure)).toBe(true)
  })

  describe('which request is shown', () => {
    const entry = (id: string, state: ProvisioningOperation['state']): ProvisioningOperation => ({ ...operation, id, state })

    it('knows which states are waited for', () => {
      expect((['submitting', 'submitted'] as const).map(state => isWaitedFor({ state }))).toEqual([true, true])
      expect((['available', 'refused', 'uncertain', 'timed-out', 'ambiguous'] as const).map(state => isWaitedFor({ state }))).toEqual([false, false, false, false, false])
      expect([isWaitedFor(null), isWaitedFor(undefined)]).toEqual([false, false])
    })

    it('shows the one that is waited for, whichever page sent it and whatever was shown, because the service takes no other while it is', () => {
      const listed = [entry('newer', 'uncertain'), entry('active', 'submitting'), entry('older', 'available')]
      expect(operationToShow(null, listed)?.id).toBe('active')
      expect(operationToShow({ id: 'older' }, listed)?.id).toBe('active')
      expect(operationToShow({ id: 'active' }, [entry('active', 'submitted')])).toMatchObject({ id: 'active', state: 'submitted' })
    })

    it('else shows the one that was shown, as the service has it now, and else the newest', () => {
      const listed = [entry('newer', 'uncertain'), entry('older', 'available')]
      expect(operationToShow({ id: 'older' }, [entry('older', 'available'), entry('oldest', 'uncertain')])?.id).toBe('older')
      // The one that was shown is brought up to date: it was waited for, and another page stopped waiting for it.
      expect(operationToShow({ id: 'newer' }, [entry('newer', 'uncertain')])?.state).toBe('uncertain')
      expect(operationToShow(null, listed)?.id).toBe('newer')
      // One that the service no longer lists is not kept, since it could not be read again.
      expect(operationToShow({ id: 'gone' }, listed)?.id).toBe('newer')
      expect(operationToShow({ id: 'gone' }, [])).toBeNull()
      expect(operationToShow(null, [])).toBeNull()
    })

    it('does not hide a request that another page made after the one that is shown, when it is not known what became of it', () => {
      const at = (id: string, state: ProvisioningOperation['state'], startedAt: string) => ({ ...entry(id, state), startedAt })
      const shown = at('shown', 'available', '2026-12-20T12:00:00.000Z')
      for (const state of ['uncertain', 'ambiguous', 'timed-out'] as const) {
        expect(operationToShow(shown, [at('newer', state, '2026-12-20T12:30:00.000Z'), shown])?.id, state).toBe('newer')
      }
      // The newest of them, and not one that is older than what is shown.
      expect(operationToShow(shown, [at('b', 'uncertain', '2026-12-20T13:00:00.000Z'), at('a', 'ambiguous', '2026-12-20T12:30:00.000Z'), shown])?.id).toBe('b')
      expect(operationToShow(shown, [shown, at('older', 'uncertain', '2026-12-20T11:00:00.000Z')])?.id).toBe('shown')
      // One whose outcome is known, or that is settled, does not take the place of what is shown.
      expect(operationToShow(shown, [at('newer', 'refused', '2026-12-20T12:30:00.000Z'), shown])?.id).toBe('shown')
      expect(operationToShow(shown, [at('newer', 'available', '2026-12-20T12:30:00.000Z'), shown])?.id).toBe('shown')
      // Nothing is shown yet, so the newest is, as before.
      expect(operationToShow(null, [at('newer', 'refused', '2026-12-20T12:30:00.000Z'), at('older', 'uncertain', '2026-12-20T12:00:00.000Z')])?.id).toBe('newer')
    })
  })

  describe('whether a plan that was reviewed can still be confirmed', () => {
    const tenant = '00000000-0000-4000-8000-000000000001'
    const plan = { plan: { providerIdentity: { account: 'maker@example.test', tenantId: tenant }, composerIdentity: { account: 'maker@example.test', tenantId: tenant } } }
    const ready = { provider: 'pac', installed: true, identity: { account: 'maker@example.test', tenantId: tenant }, problems: [] as string[] }
    const overview = { enabled: true, readiness: ready, composerAccount: 'maker@example.test' }

    it('can while nothing that it was made for has changed, whatever the case of an account, and leaves to the service what a reading cannot tell', () => {
      expect(planStillConfirmable(plan, overview)).toBe(true)
      expect(planStillConfirmable(plan, { ...overview, readiness: { ...ready, identity: { account: 'Maker@Example.Test', tenantId: tenant.toUpperCase() } } })).toBe(true)
      expect(planStillConfirmable(plan, { ...overview, composerAccount: undefined })).toBe(true)
      expect(planStillConfirmable(plan, { ...overview, readiness: { ...ready, identity: undefined } })).toBe(true)
    })

    it('cannot once creating is turned off, the tool is not ready, or the tool or the sign-in is another account', () => {
      expect(planStillConfirmable(plan, { ...overview, enabled: false })).toBe(false)
      expect(planStillConfirmable(plan, { enabled: true, composerAccount: 'maker@example.test' })).toBe(false)
      expect(planStillConfirmable(plan, { ...overview, readiness: { ...ready, installed: false } })).toBe(false)
      expect(planStillConfirmable(plan, { ...overview, readiness: { ...ready, problems: ['Sign in.'] } })).toBe(false)
      expect(planStillConfirmable(plan, { ...overview, readiness: { ...ready, identity: { account: 'someone.else@example.test', tenantId: tenant } } })).toBe(false)
      expect(planStillConfirmable(plan, { ...overview, readiness: { ...ready, identity: { account: 'maker@example.test', tenantId: '00000000-0000-4000-8000-000000000002' } } })).toBe(false)
      expect(planStillConfirmable(plan, { ...overview, composerAccount: 'someone.else@example.test' })).toBe(false)
      expect(planStillConfirmable(plan, { ...overview, composerTenantId: '00000000-0000-4000-8000-000000000002' })).toBe(false)
      // The same account and tenant with another profile of the tool: the service tells them apart by the identifier of the account, and so does a reading.
      const profile = { account: 'maker@example.test', tenantId: tenant, objectId: '00000000-0000-4000-8000-0000000000a1' }
      const named = { plan: { ...plan.plan, providerIdentity: profile } }
      expect(planStillConfirmable(named, { ...overview, readiness: { ...ready, identity: profile } })).toBe(true)
      expect(planStillConfirmable(named, { ...overview, readiness: { ...ready, identity: { ...profile, objectId: '00000000-0000-4000-8000-0000000000a2' } } })).toBe(false)
      expect(planStillConfirmable(named, { ...overview, readiness: { ...ready, identity: { account: profile.account, tenantId: tenant } } })).toBe(false)
      expect(planStillConfirmable(plan, { ...overview, readiness: { ...ready, identity: profile } })).toBe(false)
    })
  })

  it('reads the answers of the routes and keeps the code of a refusal', async () => {
    const overview = { enabled: true, provider: 'pac', types: ['Sandbox'], regions: ['unitedstates'], defaults: { type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' }, operations: [operation] }
    expect((await fetchProvisioning(async () => json(overview))).operations[0]!.state).toBe('submitted')
    const plan = { planId: crypto.randomUUID(), planHash: 'b'.repeat(64), plan: { provider: 'pac', providerIdentity: operation.providerIdentity, composerIdentity: operation.composerIdentity, request: operation.request, blockers: [], notes: [], cost: 'Not known.', issuedAt: '2026-12-20T12:00:00.000Z', expiresAt: '2026-12-20T12:10:00.000Z' } }
    expect((await planProvisioning(operation.request, async () => json(plan))).plan.cost).toBe('Not known.')
    expect((await createProvisioning({ planId: plan.planId, planHash: plan.planHash, confirmName: 'Composer Sandbox' }, async () => json(operation, 202))).id).toBe('operation-1')
    expect((await fetchProvisioningOperation('operation-1', async input => { expect(String(input)).toBe('/api/studio/provisioning/operations/operation-1'); return json(operation) })).state).toBe('submitted')
    const stopped = await stopProvisioningOperation('operation-1', async (input, init) => {
      expect(String(input)).toBe('/api/studio/provisioning/operations/operation-1/stop')
      expect(init).toMatchObject({ method: 'POST', body: '{}' })
      return json({ ...operation, state: 'uncertain' })
    })
    expect(stopped.state).toBe('uncertain')

    const refused = await createProvisioning({ planId: plan.planId, planHash: plan.planHash, confirmName: 'x' }, async () => json({ code: 'PROVISIONING_PLAN_EXPIRED', error: 'This plan has expired.' }, 409)).catch(error => error)
    expect(refused).toBeInstanceOf(StudioMcpClientError)
    expect(refused).toMatchObject({ status: 409, code: 'PROVISIONING_PLAN_EXPIRED', message: 'This plan has expired.' })
  })

  it('refuses an answer that is not what the routes say', async () => {
    const answer = await fetchProvisioningOperation('operation-1', async () => json({ ...operation, state: 'finished' })).catch(error => error)
    expect(answer).toMatchObject({ code: 'INVALID_RESPONSE' })
  })
})
