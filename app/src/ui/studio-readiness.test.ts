import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StudioReadiness } from '../components/StudioReadiness'
import type { StudioConnectionStatus, StudioCreditCapacity, StudioEnvironment } from './studio-mcp-client'
import { reconcileEnvironment, environmentDirectory, adviseEnvironments, connectionScope, evaluateReadiness, type WorkflowsRead } from './studio-readiness'

const environment = (id: string, name: string, type?: string, location = 'unitedstates'): StudioEnvironment => ({ id, name, ...(type ? { type } : {}), location })

const developer = environment('dev-1', 'Maker Dev', 'Developer')
it('distinguishes matching names by full ID even when only one matches the search', () => {
  const rows = [environment('a1','Finance','Sandbox'), environment('a2',' FINANCE ','Sandbox'), environment('a3','East','Trial')]
  const { matches, label } = environmentDirectory(rows, '  UnitedSTATES  sandbox a2')
  expect(matches).toEqual([rows[1]])
  expect(label(rows[1])).toContain('a2')
  expect(label(rows[0])).toContain('a1')
  expect(label(rows[2])).toBe('East')
  expect(environmentDirectory(rows, 'a4').matches).toEqual([])
  expect(environmentDirectory(rows, '').matches).toEqual(rows)
})

const sandbox = environment('sbx-1', 'Finance Demo', 'Sandbox')
const trial = environment('tri-1', 'Trial run', 'Trial')
const production = environment('prd-1', 'Contoso Prod', 'Production')
const standard = environment('def-1', 'Contoso (default)', 'Default')
const unknown = environment('unk-1', 'Mystery')

describe('environment advice', () => {
  it('prefers a sandbox for deployment checks without bypassing target restrictions', () => {
    const maker = { ...developer, canAuthor: true }
    const targets = [maker, production, trial, sandbox]
    const deploy = adviseEnvironments(targets, undefined, maker.id, undefined, true)
    expect(deploy.recommended).toBe(sandbox)
    expect(deploy.notes.get(maker.id)).toContain('Choose a sandbox')
    expect(deploy.notes.get(trial.id)).toContain('cannot be used')
    expect(adviseEnvironments(targets, ['developer'], undefined, undefined, true).recommended).toBe(maker)
    expect(adviseEnvironments(targets, undefined, undefined, new Map([[sandbox.id, 'Denied']]), true).recommended).toBe(maker)
    for (const restriction of [{canAuthor:false}, {isDefault:true}, {typeConflict:true}] as const) {
      expect(adviseEnvironments([production, trial, {...sandbox, ...restriction}], ['any'], undefined, undefined, true).recommended).toBeUndefined()
    }
    expect(adviseEnvironments(targets).recommended).toBe(maker)
  })
  it('suggests a developer environment over a sandbox and a sandbox over a trial, and says why for each of the others', () => {
    const advice = adviseEnvironments([production, trial, sandbox, developer, standard, unknown])
    expect(advice.recommended).toBe(developer)
    expect(advice.notes.get(developer.id)).toBe('Suggested: a developer environment is for building and testing, apart from production.')
    expect(advice.notes.get(sandbox.id)).toBe('Allowed, but Maker Dev is suggested first.')
    expect(advice.notes.get(trial.id)).toBe('Allowed, but Maker Dev is suggested first.')
    expect(advice.notes.get(production.id)).toBe('A production environment. The Composer authors only in sandbox, developer or trial environments.')
    expect(advice.notes.get(standard.id)).toBe('The default environment is shared by everyone in the organization, and the Composer authors only in sandbox, developer or trial environments.')
    expect(advice.notes.get(unknown.id)).toBe('The type of this environment is not known, so it is not suggested and the API will not allow it.')
    expect(advice.notes.size).toBe(6)
    expect(adviseEnvironments([trial, sandbox]).recommended).toBe(sandbox)
    expect(adviseEnvironments([sandbox]).notes.get(sandbox.id)).toMatch(/^Suggested: a sandbox is for trying things out/)
    expect(adviseEnvironments([trial]).notes.get(trial.id)).toMatch(/^Suggested, with a caution: a trial environment expires/)
  })

  it('keeps the selected environment among equals and breaks other ties by name, whatever the case or the locale', () => {
    const first = environment('a', 'alpha', 'Sandbox')
    const second = environment('b', 'Beta', 'Sandbox')
    const third = environment('c', 'ÄPFEL', 'Sandbox')
    expect(adviseEnvironments([third, second, first]).recommended).toBe(first)
    expect(adviseEnvironments([third, second, first], undefined, 'b').recommended).toBe(second)
    expect(adviseEnvironments([third, second, first], undefined, 'missing').recommended).toBe(first)
    // A selected environment does not outrank a better type.
    expect(adviseEnvironments([second, developer], undefined, 'b').recommended).toBe(developer)
  })

  it('suggests nothing when only production, default or unknown environments are listed, and when none is listed', () => {
    const advice = adviseEnvironments([production, standard, unknown])
    expect(advice.recommended).toBeUndefined()
    expect(advice.notes.size).toBe(3)
    expect(adviseEnvironments([])).toEqual({ notes: new Map() })
  })

  it('follows the types that the API reports and never suggests an environment that it would refuse', () => {
    const sandboxOnly = adviseEnvironments([developer, sandbox], ['sandbox'])
    expect(sandboxOnly.recommended).toBe(sandbox)
    expect(sandboxOnly.notes.get(developer.id)).toBe('A Developer environment is not one of the types that the Composer authors in (sandbox).')
    expect(adviseEnvironments([developer], ['sandbox']).recommended).toBeUndefined()
    // The API is told, and reports, the lower-case types, and any case is read the same.
    expect(adviseEnvironments([developer], ['DEVELOPER']).recommended).toBe(developer)
  })

  it('never suggests a production or unknown environment, even where the API allows every type', () => {
    const advice = adviseEnvironments([production, unknown], ['any'])
    expect(advice.recommended).toBeUndefined()
    expect(advice.notes.get(production.id)).toBe('A Production environment is allowed here but is never suggested. Use a developer, sandbox or trial environment to try things out.')
    expect(advice.notes.get(unknown.id)).toBe('The type of this environment is not known, so it is not suggested.')
    expect(adviseEnvironments([production, sandbox], ['any']).recommended).toBe(sandbox)
  })
})

describe('connected environment evidence', () => {
  const active = { ...sandbox, canAuthor: true }
  it('uses maker reports only from the same environment, even with duplicate names', () => {
    expect(reconcileEnvironment(sandbox, { ...active, id: active.id.toUpperCase() })?.canAuthor).toBe(true)
    expect(reconcileEnvironment(sandbox, { ...active, id: 'other' })).toBe(sandbox)
    expect(reconcileEnvironment(undefined, active)).toBeUndefined()
  })
  it('keeps restrictions from either source', () => {
    for (const restriction of [{ canAuthor: false }, { isDefault: true }, { typeConflict: true as const }]) {
      const restricted = { ...active, ...restriction }
      expect(reconcileEnvironment(active, restricted)).toMatchObject(restriction)
      expect(reconcileEnvironment(restricted, active)).toMatchObject(restriction)
    }
    expect(reconcileEnvironment(active, { ...active, type: 'Production' })?.typeConflict).toBe(true)
  })
})

const ready: StudioConnectionStatus = {
  transport: 'mcp',
  bridgeVersion: '1.0.2',
  ring: 'prod',
  signedIn: true,
  signingIn: false,
  account: 'maker@example.test',
  environment: sandbox,
  environmentAllowed: true,
  allowedEnvironmentTypes: ['sandbox', 'developer', 'trial'],
  onlineToolCount: 12,
  ready: true,
  contractVerified: true,
  contractCapturedAt: '2026-12-16T20:15:32.631Z',
  checkedAt: '2026-12-19T07:53:13.337Z',
}

const capacity: StudioCreditCapacity = { status: 'known', environmentId: 'sbx-1', available: 539624.28, entitled: 375.42, used: 0, payAsYouGo: false, unit: 'credits', checkedAt: '2026-12-19T07:53:13.337Z' }
const workflowsRead: WorkflowsRead = { state: 'read', count: 16, truncated: false, skipped: 0 }

const states = (readiness: ReturnType<typeof evaluateReadiness>) => readiness.checks.map(check => `${check.id}:${check.state}`).join(' ')

it('prefers a reported maker role in a dedicated test environment while keeping trials last', () => {
  const known = { ...sandbox, canAuthor: true }
  const advice = adviseEnvironments([developer, known, { ...trial, canAuthor: true }])
  expect(advice.recommended).toBe(known)
  expect(advice.notes.get(known.id)).toContain('maker access is reported')
  expect(adviseEnvironments([developer, { ...trial, canAuthor: true }]).recommended).toBe(developer)
  expect(adviseEnvironments([developer, { ...known, isDefault: true }]).recommended).toBe(developer)
  for (const environment of [standard, { ...known, isDefault: true }]) {
    const result = evaluateReadiness({ ...ready, environment })
    expect(result.ready).toBe(false)
    expect(result.summary).toContain('dedicated sandbox')
  }
})

describe('readiness', () => {
  it('does not reuse capacity, author access or successful workflow reads when the connected target is absent',()=>{
    const result=evaluateReadiness({...ready,environment:{...sandbox,canAuthor:true}},capacity,workflowsRead,false)
    expect(result.ready).toBe(false)
    expect(result.summary).toContain('Refresh to check the environment list')
    expect(states(result)).toBe('signed-in:pass environment:pass allowed:fail tools:unknown contract:unknown capacity:unknown workflows:unknown')
  })
  it('requires reselection when the same environment has conflicting types',()=>{
    const environment={...sandbox,typeConflict:true as const}
    const result=evaluateReadiness({...ready,environment},capacity,workflowsRead)
    expect(result.ready).toBe(false)
    expect(result.summary).toContain('Confirm the environment type')
    expect(result.checks.find(c=>c.id==='capacity')?.state).toBe('unknown')
    expect(adviseEnvironments([environment]).recommended).toBeUndefined()
  })
  it('is ready when everything passes, and says what it read', () => {
    const readiness = evaluateReadiness({...ready, environment: {...sandbox, canAuthor:true}}, capacity, workflowsRead)
    expect(readiness.ready).toBe(true)
    expect(states(readiness)).toBe('signed-in:pass environment:pass allowed:pass tools:pass contract:pass capacity:pass workflows:pass maker:pass')
    expect(readiness.summary).toBe('Connected to Finance Demo.')
    expect(readiness.checks.map(check => check.detail)).toEqual([
      'Signed in as maker@example.test.',
      'Finance Demo (Sandbox).',
      'This environment type is allowed for drafts.',
      '12 Copilot Studio tools are online.',
      'Verified against the contract captured on 2026-12-16.',
      '539,624.28 credits available (entitlement 375.42; used 0).',
      '16 workflows are in Finance Demo. The list was read, which shows that the environment answers. It does not show that you can create workflows there.',
      'Maker access reported. Studio checks permissions again when you create a draft.',
    ])
    expect(readiness.checks.every(check => check.next === undefined)).toBe(true)
  })

  it('is ready, and says so, when the capacity has not been read, because the service decides', () => {
    for (const unread of [null, undefined, { ...capacity, status: 'unknown' as const }]) {
      const readiness = evaluateReadiness(ready, unread, workflowsRead)
      expect(readiness.ready).toBe(true)
      expect(readiness.checks[5]).toMatchObject({ id: 'capacity', state: 'unknown', next: 'Select Check capacity.' })
      expect(readiness.summary).toBe('Connected to Finance Demo. Its Copilot Credit capacity has not been read.')
    }
  })

  it('is ready when the workflows have not been read, and asks for the read as the next step of that line only', () => {
    for (const unread of [null, undefined]) {
      const readiness = evaluateReadiness(ready, capacity, unread)
      expect(readiness.ready).toBe(true)
      expect(readiness.checks[6]).toEqual({
        id: 'workflows', label: 'Workflows can be read', state: 'unknown',
        detail: 'The workflows of this environment have not been read, so the Composer has not seen it answer.',
        next: 'Select Check environment workflows (read-only).',
      })
      expect(readiness.summary).toBe('Connected to Finance Demo.')
    }
  })

  it('says how many workflows were read, in words, and what the list leaves out', () => {
    const detail = (read: WorkflowsRead) => evaluateReadiness(ready, capacity, read).checks[6].detail
    expect(detail({ state: 'read', count: 0, truncated: false, skipped: 0 })).toMatch(/^No workflows are in Finance Demo yet\. The list was read/)
    expect(detail({ state: 'read', count: 1, truncated: false, skipped: 0 })).toMatch(/^1 workflow is in Finance Demo\. The list was read/)
    expect(detail({ state: 'read', count: 1200, truncated: true, skipped: 0 })).toMatch(/^At least 1,200 workflows are in Finance Demo\. The list was read/)
    // Entries that could not be read may be workflows too, so what was read is a lower bound.
    expect(detail({ state: 'read', count: 4, truncated: false, skipped: 1 })).toMatch(/^At least 4 workflows are in Finance Demo\. 1 entry could not be read\. The list was read/)
    expect(detail({ state: 'read', count: 4, truncated: false, skipped: 3 })).toMatch(/^At least 4 workflows are in Finance Demo\. 3 entries could not be read\. The list was read/)
  })

  it('does not say that an environment is empty when the list that was read is not the whole list', () => {
    const detail = (read: WorkflowsRead) => evaluateReadiness(ready, capacity, read).checks[6].detail
    expect(detail({ state: 'read', count: 0, truncated: false, skipped: 1 })).toMatch(/^No workflows were found in what could be read of Finance Demo\. 1 entry could not be read\. The list was read/)
    expect(detail({ state: 'read', count: 0, truncated: true, skipped: 0 })).toMatch(/^No workflows were found in what could be read of Finance Demo\. The list was read/)
    expect(detail({ state: 'read', count: 0, truncated: true, skipped: 2 })).not.toContain(' yet.')
  })

  it('is not ready when the workflows could not be read, because the environment did not answer, and says what to do', () => {
    const readiness = evaluateReadiness(ready, capacity, { state: 'failed', message: 'The workflows could not be listed.' })
    expect(readiness.ready).toBe(false)
    expect(readiness.checks[6]).toEqual({
      id: 'workflows', label: 'Workflows can be read', state: 'fail',
      detail: 'The workflows could not be read: The workflows could not be listed.',
      next: 'Check that you can make workflows in this environment, then select Check environment workflows (read-only).',
    })
    expect(readiness.summary).toBe('Not ready yet: Check that you can make workflows in this environment, then select Check environment workflows (read-only).')
    // The first problem in the order that they can be fixed is told first.
    expect(evaluateReadiness({ ...ready, onlineToolCount: 0 }, capacity, { state: 'failed', message: 'x' }).summary).toBe('Not ready yet: Check that you can make agents in this environment, then select Refresh.')
  })

  it('reads the workflows only of an environment that is ready', () => {
    const readiness = evaluateReadiness({ ...ready, signedIn: false, environment: undefined, environmentAllowed: undefined, ready: false }, capacity, workflowsRead)
    expect(readiness.checks[6]).toMatchObject({ id: 'workflows', state: 'unknown', detail: 'Select an allowed environment first.' })
  })

  it.each([
    ['a connection that has not been read', null, 'signed-in:unknown environment:unknown allowed:unknown tools:unknown contract:unknown capacity:unknown', 'Not ready yet: Select Refresh.'],
    ['a signed-out connection', { ...ready, signedIn: false, environment: undefined, environmentAllowed: undefined, onlineToolCount: 0, ready: false }, 'signed-in:fail environment:unknown allowed:unknown tools:unknown contract:unknown capacity:unknown', 'Not ready yet: Select Sign in to Copilot Studio and use your Microsoft work account.'],
    ['a sign-in that is waiting for the person', { ...ready, signedIn: false, signingIn: true, environment: undefined, environmentAllowed: undefined, onlineToolCount: 0, ready: false }, 'signed-in:unknown environment:unknown allowed:unknown tools:unknown contract:unknown capacity:unknown', 'Not ready yet: Finish signing in with your Microsoft work account.'],
    ['no environment', { ...ready, environment: undefined, environmentAllowed: undefined, ready: false }, 'signed-in:pass environment:fail allowed:unknown tools:unknown contract:unknown capacity:unknown', 'Not ready yet: Choose an environment in the list and select Use environment.'],
    ['an environment of a type that is not allowed', { ...ready, environment: production, environmentAllowed: false, ready: false }, 'signed-in:pass environment:pass allowed:fail tools:unknown contract:unknown capacity:unknown', 'Not ready yet: Choose a sandbox, developer or trial environment.'],
    ['no tools online', { ...ready, onlineToolCount: 0, ready: false }, 'signed-in:pass environment:pass allowed:pass tools:fail contract:pass capacity:pass', 'Not ready yet: Check that you can make agents in this environment, then select Refresh.'],
    ['a contract that does not match', { ...ready, contractVerified: false }, 'signed-in:pass environment:pass allowed:pass tools:pass contract:fail capacity:pass', 'Not ready yet: Select Verify service contract.'],
    ['a contract that has not been checked', { ...ready, contractVerified: undefined, contractCapturedAt: undefined }, 'signed-in:pass environment:pass allowed:pass tools:pass contract:unknown capacity:pass', 'Not ready yet: Select Verify service contract.'],
    ['an environment that the API has not judged', { ...ready, environmentAllowed: undefined, ready: false }, 'signed-in:pass environment:pass allowed:unknown tools:unknown contract:unknown capacity:unknown', 'Not ready yet: Select Refresh.'],
  ])('is not ready with %s, and says what to do first', (_name, status, expected, summary) => {
    const readiness = evaluateReadiness(status, capacity)
    expect(readiness.ready).toBe(false)
    expect(states(readiness)).toBe(`${expected} workflows:unknown${expected.includes('allowed:pass') ? ' maker:unknown' : ''}`)
    expect(readiness.summary).toBe(summary)
  })

  it('is not ready when the prepaid capacity is used up and pay-as-you-go is off, whatever else passes', () => {
    const readiness = evaluateReadiness(ready, { ...capacity, status: 'exhausted', available: 0, payAsYouGo: false })
    expect(readiness.ready).toBe(false)
    expect(readiness.checks[5]).toMatchObject({ id: 'capacity', state: 'fail', detail: 'The prepaid capacity is used up and pay-as-you-go is off.', next: 'Add capacity in the Power Platform admin center, turn on pay-as-you-go, or choose another environment.' })
    expect(readiness.summary).toBe('Not ready yet: Add capacity in the Power Platform admin center, turn on pay-as-you-go, or choose another environment.')
    // A service that does not say that pay-as-you-go is on is not taken to have it on, as authoring itself does not.
    const silent = evaluateReadiness(ready, { ...capacity, status: 'exhausted', available: 0, payAsYouGo: null })
    expect(silent.ready).toBe(false)
    expect(silent.checks[5].detail).toBe('The prepaid capacity is used up and the service did not say that pay-as-you-go is on.')
  })

  it('is ready when the prepaid capacity is used up and pay-as-you-go is on, as authoring itself allows', () => {
    const readiness = evaluateReadiness(ready, { ...capacity, status: 'exhausted', available: 0, payAsYouGo: true })
    expect(readiness.ready).toBe(true)
    expect(readiness.checks[5]).toMatchObject({ id: 'capacity', state: 'pass', detail: 'The prepaid capacity is used up and pay-as-you-go is on, so billing may apply.' })
    expect(readiness.summary).toBe('Connected to Finance Demo.')
  })

  it('reads a capacity only for an environment that is ready, and tells the first problem first', () => {
    // A signed-out connection with a capacity left over from an earlier environment is not ready, and does not show the capacity.
    const readiness = evaluateReadiness({ ...ready, signedIn: false, environment: undefined, environmentAllowed: undefined, ready: false }, capacity)
    expect(readiness.checks[5]).toMatchObject({ id: 'capacity', state: 'unknown', detail: 'Select an allowed environment first.' })
    // With several problems, the summary names the first one in the order that they can be fixed.
    const several = evaluateReadiness({ ...ready, onlineToolCount: 0, contractVerified: false }, { ...capacity, status: 'exhausted' })
    expect(states(several)).toBe('signed-in:pass environment:pass allowed:pass tools:fail contract:fail capacity:fail workflows:unknown maker:unknown')
    expect(several.summary).toBe('Not ready yet: Check that you can make agents in this environment, then select Refresh.')
  })

  it('names the types that the API reports, and falls back to the defaults when it reports none', () => {
    const narrow = evaluateReadiness({ ...ready, environment: developer, environmentAllowed: false, allowedEnvironmentTypes: ['sandbox'] }, null)
    expect(narrow.checks[2].next).toBe('Choose a sandbox environment.')
    const silent = evaluateReadiness({ ...ready, environment: production, environmentAllowed: false, allowedEnvironmentTypes: undefined }, null)
    expect(silent.checks[2].next).toBe('Choose a sandbox, developer or trial environment.')
  })
})

describe('the readiness checklist', () => {
  it('names what a read of the workflows is true of: one sign-in in one environment of a connection that is ready', () => {
    expect(connectionScope(ready)).toBe('maker@example.test|sbx-1')
    // The same sign-in and environment, however they are written, are the same scope, and another account or environment is not.
    expect(connectionScope({ ...ready, account: 'Maker@Example.Test', environment: environment('SBX-1', 'Finance Demo', 'Sandbox') })).toBe('maker@example.test|sbx-1')
    expect(connectionScope({ ...ready, account: 'someone.else@example.test' })).not.toBe(connectionScope(ready))
    expect(connectionScope({ ...ready, environment: developer })).not.toBe(connectionScope(ready))
    // A connection that is not ready, or has no environment, or that has not been read, has no scope, so nothing that was read belongs to it.
    expect(connectionScope({ ...ready, ready: false })).toBeUndefined()
    expect(connectionScope({ ...ready, environment: undefined })).toBeUndefined()
    expect(connectionScope(null)).toBeUndefined()
    expect(connectionScope(undefined)).toBeUndefined()
  })

  it('writes the state of every check as text and gives the next step only for a check that has not passed', () => {
    const markup = renderToStaticMarkup(createElement(StudioReadiness, { readiness: evaluateReadiness({ ...ready, onlineToolCount: 0 }, capacity) }))
    expect(markup).toContain('<h5 id="studio-readiness-title">Readiness</h5>')
    expect(markup).toContain('role="status"')
    expect(markup).toContain('Not ready yet: Check that you can make agents in this environment, then select Refresh.')
    expect(markup.match(/Ready<\/span>: <strong>/g)).toHaveLength(5)
    expect(markup.match(/Needs attention<\/span>: <strong>/g)).toHaveLength(1)
    expect(markup.match(/Not checked yet<\/span>: <strong>/g)).toHaveLength(2)
    expect(markup.match(/Next: /g)).toHaveLength(3)
    expect(markup).not.toContain('is-ready')
    const unread = renderToStaticMarkup(createElement(StudioReadiness, { readiness: evaluateReadiness(null) }))
    expect(unread.match(/Not checked yet<\/span>: <strong>/g)).toHaveLength(7)
    expect(unread).toContain('Next: Select Refresh.')
    expect(renderToStaticMarkup(createElement(StudioReadiness, { readiness: evaluateReadiness(ready, capacity, workflowsRead) }))).not.toContain('studio-readiness-summary is-ready')
    expect(renderToStaticMarkup(createElement(StudioReadiness, { readiness: evaluateReadiness({...ready, environment: {...sandbox, canAuthor:true}}, capacity, workflowsRead) }))).toContain('studio-readiness-summary is-ready')
  })
})

it('skips explicit defaults, missing author rights and blocked candidates without probing',()=>{
 const denied={...developer,canAuthor:false}
 const fallback={...trial,isDefault:true}
 const result=adviseEnvironments([denied,sandbox,fallback])
 expect(result.recommended).toEqual(sandbox)
 expect(result.notes.get(denied.id)).toContain('No author access')
 expect(adviseEnvironments([denied,sandbox,fallback],undefined,undefined,new Map([[sandbox.id,'No credits']])).recommended).toBeUndefined()
 expect(evaluateReadiness({...ready,environment:denied}).ready).toBe(false)
 expect(evaluateReadiness({...ready,environment:{...developer,canAuthor:true}}).checks.find(c=>c.id==='maker')?.detail).toContain('Maker access reported')
 expect(evaluateReadiness({...ready,environment:developer},capacity,workflowsRead).checks.find(c=>c.id==='maker')?.detail).toContain('Maker access unverified')
 expect(connectionScope({...ready,signInKey:'new-session'})).not.toBe(connectionScope(ready))
})
