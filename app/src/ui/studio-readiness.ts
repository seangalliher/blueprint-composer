import { describeKnownCreditCapacity, type StudioConnectionStatus, type StudioCreditCapacity, type StudioEnvironment } from './studio-mcp-client'

/** What the API allows when its administrator has not set COPILOT_STUDIO_ENVIRONMENT_TYPES. */
const DEFAULT_ALLOWED_TYPES: readonly string[] = ['sandbox', 'developer', 'trial']

/** The types that are suggested, best first. A production or default environment is never suggested, even where the API allows it. */
const SUGGESTED_TYPES: readonly string[] = ['developer', 'sandbox', 'trial']

const lower = (value: string | undefined): string | undefined => value?.trim().toLowerCase() || undefined
/** Reconcile only the connected target. Neither read can erase a restriction from the other. */
export function reconcileEnvironment(active?: StudioEnvironment, listed?: StudioEnvironment): StudioEnvironment | undefined {
  if (!active || !listed || !lower(active.id) || lower(active.id) !== lower(listed.id)) return active
  const a = lower(active.type)
  const b = lower(listed.type)
  const merged = { ...active }
  if (listed.typeConflict || (a && b && a !== b)) merged.typeConflict = true
  if (listed.isDefault || a === 'default' || b === 'default') merged.isDefault = true
  if (listed.canAuthor !== undefined && active.canAuthor !== false) merged.canAuthor = listed.canAuthor
  return merged
}

const compareText = (first: string, second: string): number => (first < second ? -1 : first > second ? 1 : 0)
const numberText = (value: number): string => value.toLocaleString('en-US')

/** "a", "a or b" and "a, b or c". */
function orList(words: readonly string[]): string {
  if (words.length <= 1) return words.join('')
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`
}

function allowedList(types: readonly string[]): string {
  return types.includes('any') ? 'any type' : orList(types)
}

// Resolve duplicate names against the full directory, even during a search.
export function environmentDirectory(list: readonly StudioEnvironment[], query: string) {
  const names = new Map<string, number>()
  for (const row of list) {
    const key = lower(row.name) ?? ''
    names.set(key, (names.get(key) ?? 0) + 1)
  }
  const words = query.toLowerCase().trim().split(/\s+/)
  const matches = list.filter(row => {
    const text = [row.name, row.id, row.type, row.location].join(' ').toLowerCase()
    return words.every(word => text.includes(word))
  })
  const label = (row: StudioEnvironment) =>
    (names.get(lower(row.name) ?? '') ?? 0) > 1 ? row.name + ' · ' + row.id : row.name
  return { matches, label }
}

export interface EnvironmentAdvice {
  /** The environment to start with, when one of the listed ones is allowed and is not a production or default environment. */
  readonly recommended?: StudioEnvironment
  /** One sentence for each listed environment, by identifier. */
  readonly notes: ReadonlyMap<string, string>
}

/**
 * Says which environment to start with and why each of the others is or is not suggested. The API decides what is allowed; this
 * reads the types that it reports, and never recommends an environment that it would refuse.
 */
export function adviseEnvironments(environments: readonly StudioEnvironment[], allowedTypes?: readonly string[], selectedId?: string, blockers:ReadonlyMap<string,string>=new Map(), deployment = false): EnvironmentAdvice {
  const allowed = (allowedTypes ?? DEFAULT_ALLOWED_TYPES).map(type => type.toLowerCase())
  const isAllowed = (environment: StudioEnvironment): boolean => allowed.includes('any') || (lower(environment.type) !== undefined && allowed.includes(lower(environment.type)!))
  const rank = (environment: StudioEnvironment): number => SUGGESTED_TYPES.indexOf(lower(environment.type) ?? '')
  const recommended = environments
    .filter(environment => (!deployment || lower(environment.type) !== 'trial') && isAllowed(environment) && rank(environment) >= 0 && !environment.isDefault && !environment.typeConflict && environment.canAuthor!==false && !blockers.has(environment.id))
    .sort((first, second) =>
      (deployment ? Number(lower(second.type) === 'sandbox') - Number(lower(first.type) === 'sandbox') : 0)
      || Number(rank(first) === 2) - Number(rank(second) === 2)
      || Number(second.canAuthor === true) - Number(first.canAuthor === true)
      || rank(first) - rank(second)
      || Number(second.id === selectedId) - Number(first.id === selectedId)
      || compareText(first.name.toLowerCase(), second.name.toLowerCase())
      || compareText(first.id, second.id))[0]

  const note = (environment: StudioEnvironment): string => {
    const type = lower(environment.type)
    if(environment.typeConflict)return 'Conflicting environment types. Confirm the type and select the environment again.'
    if(environment.isDefault)return 'Shared default environment. Choose a dedicated test environment.'
    if(environment.canAuthor===false)return 'No author access reported. Ask an administrator to check the maker role.'
    if(blockers.has(environment.id))return blockers.get(environment.id)!
    if (deployment && isAllowed(environment)) {
      if (type === 'trial') return 'Trial environments cannot be used for deployment review. Choose a sandbox or developer environment.'
      if (type === 'developer') return (recommended?.id === environment.id ? 'Suggested for workflow drafts. ' : '') +
        'Choose a sandbox for collection support checks and linked workflow checks.'
      if (type === 'sandbox' && recommended?.id === environment.id)
        return 'Suggested for collection support and linked workflow checks. Confirm maker access before creating a draft.'
    }
    if (recommended?.id === environment.id) {
      if (environment.canAuthor === true && type !== 'trial')
        return 'Suggested because maker access is reported for this test environment. Studio checks permissions when you create a draft.'
      if (type === 'developer') return 'Suggested: a developer environment is for building and testing, apart from production.'
      if (type === 'sandbox') return 'Suggested: a sandbox is for trying things out and is kept apart from production.'
      return 'Suggested, with a caution: a trial environment expires, so work done here may not be kept.'
    }
    if (!type) return `The type of this environment is not known, so it is not suggested${isAllowed(environment) ? '' : ` and the API will not allow it`}.`
    if (isAllowed(environment)) {
      return rank(environment) >= 0 && recommended
        ? `Allowed, but ${recommended.name} is suggested first.`
        : `A ${environment.type} environment is allowed here but is never suggested. Use a ${orList(SUGGESTED_TYPES.filter(suggested => allowed.includes(suggested) || allowed.includes('any')))} environment to try things out.`
    }
    if (type === 'production') return `A production environment. The Composer authors only in ${allowedList(allowed)} environments.`
    if (type === 'default') return `The default environment is shared by everyone in the organization, and the Composer authors only in ${allowedList(allowed)} environments.`
    return `A ${environment.type} environment is not one of the types that the Composer authors in (${allowedList(allowed)}).`
  }

  return { ...(recommended ? { recommended } : {}), notes: new Map(environments.map(environment => [environment.id, note(environment)])) }
}

export type CheckState = 'pass' | 'fail' | 'unknown'

export interface ReadinessCheck {
  readonly id: 'signed-in' | 'environment' | 'allowed' | 'tools' | 'contract' | 'capacity' | 'workflows' | 'maker'
  readonly label: string
  readonly state: CheckState
  readonly detail: string
  /** What to do when the check does not pass. */
  readonly next?: string
}

export interface Readiness {
  readonly checks: readonly ReadinessCheck[]
  /** Whether a draft can be authored in the selected environment now. */
  readonly ready: boolean
  readonly summary: string
}

/** What the read of the workflows of the selected environment came to: the harmless read that shows that the environment answers. */
export type WorkflowsRead =
  | { readonly state: 'read'; readonly count: number; readonly truncated: boolean; readonly skipped: number }
  | { readonly state: 'failed'; readonly message: string }

/**
 * What a read of the workflows is true of: one sign-in in one environment of a connection that is ready. A connection that is not
 * ready, or that has no environment, has no such scope, and a read that was made in another is not its read.
 */
export function connectionScope(status: Pick<StudioConnectionStatus, 'ready' | 'account' | 'environment' | 'signInKey'> | null | undefined): string | undefined {
  if (!status?.ready || !status.environment) return undefined
  return `${(status.account ?? '').toLowerCase()}|${status.environment.id.toLowerCase()}${status.signInKey?'|'+status.signInKey:''}`
}

/**
 * The checks that stand between a person and a first draft, in the order to fix them, each with what to do next. It only reads what
 * the connection, the capacity and the workflows report, and changes nothing. A capacity or a list of workflows that has not been read
 * does not block, because the service decides, and neither does an exhausted prepaid capacity when pay-as-you-go is on, which is the
 * rule that authoring itself applies. A list of workflows that could not be read does block: the environment did not answer.
 */
export function evaluateReadiness(status: StudioConnectionStatus | null, capacity?: StudioCreditCapacity | null, workflows?: WorkflowsRead | null, listed = true): Readiness {
  const signedIn = status?.signedIn === true
  const environment = status?.environment
  const allowedTypes = status?.allowedEnvironmentTypes ?? DEFAULT_ALLOWED_TYPES
  const environmentOk = signedIn && listed && environment !== undefined && !environment.typeConflict && status?.environmentAllowed === true
  const unknown = (id: ReadinessCheck['id'], label: string, detail: string, next?: string): ReadinessCheck => ({ id, label, state: 'unknown', detail, ...(next ? { next } : {}) })
  const checks: ReadinessCheck[] = []

  if (!status) checks.push(unknown('signed-in', 'Signed in', 'The connection has not been read yet.', 'Select Refresh.'))
  else if (status.signingIn) checks.push(unknown('signed-in', 'Signed in', 'The sign-in is waiting for you in the browser window.', 'Finish signing in with your Microsoft work account.'))
  else if (signedIn) checks.push({ id: 'signed-in', label: 'Signed in', state: 'pass', detail: status.account ? `Signed in as ${status.account}.` : 'Signed in.' })
  else checks.push({ id: 'signed-in', label: 'Signed in', state: 'fail', detail: 'Not signed in.', next: 'Select Sign in to Copilot Studio and use your Microsoft work account.' })

  if (!signedIn) checks.push(unknown('environment', 'Environment selected', 'Sign in first.'))
  else if (environment) checks.push({ id: 'environment', label: 'Environment selected', state: 'pass', detail: `${environment.name}${environment.type ? ` (${environment.type})` : ''}.` })
  else checks.push({ id: 'environment', label: 'Environment selected', state: 'fail', detail: 'No environment is selected.', next: 'Choose an environment in the list and select Use environment.' })

  if (!signedIn || !environment) checks.push(unknown('allowed', 'Environment type allowed', 'Select an environment first.'))
  else if (!listed) checks.push({
    id:'allowed', label:'Environment list', state:'fail',
    detail:'The current list has not confirmed this environment.',
    next:'Select Refresh to check the environment list. If the target is still missing, check access or choose another sandbox.',
  })
  else if (environment.typeConflict) checks.push({
    id: 'allowed', label: 'Environment type', state: 'fail',
    detail: 'Studio and the directory reported different types for this environment.',
    next: 'Confirm the environment type with your administrator, then select Use environment again or choose another sandbox.',
  })
  else if (environment.isDefault || lower(environment.type) === 'default')
    checks.push({id:'allowed',label:'Dedicated environment',state:'fail',detail:'This is the shared default environment.',next:'Select a dedicated sandbox or developer environment.'})
  else if (environment.canAuthor===false) checks.push({id:'allowed',label:'Author access',state:'fail',detail:'Maker access is unavailable.',next:'Ask an administrator to check the maker role. After access is restored, select Use environment again or choose another environment.'})
  else if (status?.environmentAllowed === true) checks.push({
    id: 'allowed', label: 'Environment type allowed', state: 'pass',
    detail: 'This environment type is allowed for drafts.',
  })
  else if (status?.environmentAllowed === false) checks.push({ id: 'allowed', label: 'Environment type allowed', state: 'fail', detail: `A ${environment.type ?? 'unknown'} environment is not allowed for authoring.`, next: `Choose ${allowedTypes.includes('any') ? 'another' : `a ${orList(allowedTypes)}`} environment.` })
  else checks.push(unknown('allowed', 'Environment type allowed', 'The API has not said whether this type is allowed.', 'Select Refresh.'))

  if (!environmentOk) checks.push(unknown('tools', 'Copilot Studio tools online', 'Select an allowed environment first.'))
  else if ((status?.onlineToolCount ?? 0) > 0) checks.push({ id: 'tools', label: 'Copilot Studio tools online', state: 'pass', detail: `${numberText(status!.onlineToolCount)} Copilot Studio tools are online.` })
  else checks.push({ id: 'tools', label: 'Copilot Studio tools online', state: 'fail', detail: 'No Copilot Studio tools are online in this environment.', next: 'Check that you can make agents in this environment, then select Refresh.' })

  if (!environmentOk) checks.push(unknown('contract', 'Service contract verified', 'Select an allowed environment first.'))
  else if (status?.contractVerified === true) checks.push({ id: 'contract', label: 'Service contract verified', state: 'pass', detail: status.contractCapturedAt ? `Verified against the contract captured on ${status.contractCapturedAt.slice(0, 10)}.` : 'Verified.' })
  else if (status?.contractVerified === false) checks.push({ id: 'contract', label: 'Service contract verified', state: 'fail', detail: 'The Copilot Studio tools have not been verified, or they have changed since they were.', next: 'Select Verify service contract.' })
  else checks.push(unknown('contract', 'Service contract verified', 'The contract has not been checked.', 'Select Verify service contract.'))

  if (!environmentOk) checks.push(unknown('capacity', 'Copilot Credit capacity', 'Select an allowed environment first.'))
  else if (capacity?.status === 'known') checks.push({ id: 'capacity', label: 'Copilot Credit capacity', state: 'pass', detail: `${describeKnownCreditCapacity(capacity)}.` })
  else if (capacity?.status === 'exhausted' && capacity.payAsYouGo === true) {
    checks.push({ id: 'capacity', label: 'Copilot Credit capacity', state: 'pass', detail: 'The prepaid capacity is used up and pay-as-you-go is on, so billing may apply.' })
  } else if (capacity?.status === 'exhausted') {
    const payAsYouGo = capacity.payAsYouGo === false ? 'pay-as-you-go is off' : 'the service did not say that pay-as-you-go is on'
    checks.push({ id: 'capacity', label: 'Copilot Credit capacity', state: 'fail', detail: `The prepaid capacity is used up and ${payAsYouGo}.`, next: 'Add capacity in the Power Platform admin center, turn on pay-as-you-go, or choose another environment.' })
  } else checks.push(unknown('capacity', 'Copilot Credit capacity', 'The capacity has not been read, so the service may refuse a run for lack of credits.', 'Select Check capacity.'))

  if (!environmentOk) checks.push(unknown('workflows', 'Workflows can be read', 'Select an allowed environment first.'))
  else if (workflows?.state === 'read') {
    // A list that was cut short, or that had entries that could not be read, says no more than what was read.
    const incomplete = workflows.truncated || workflows.skipped > 0
    const found = workflows.count === 0
      ? (incomplete ? `No workflows were found in what could be read of ${environment!.name}.` : `No workflows are in ${environment!.name} yet.`)
      : `${incomplete ? 'At least ' : ''}${numberText(workflows.count)} ${workflows.count === 1 ? 'workflow is' : 'workflows are'} in ${environment!.name}.`
    const skipped = workflows.skipped > 0 ? ` ${numberText(workflows.skipped)} ${workflows.skipped === 1 ? 'entry' : 'entries'} could not be read.` : ''
    checks.push({ id: 'workflows', label: 'Workflows can be read', state: 'pass', detail: `${found}${skipped} The list was read, which shows that the environment answers. It does not show that you can create workflows there.` })
  } else if (workflows?.state === 'failed') {
    checks.push({ id: 'workflows', label: 'Workflows can be read', state: 'fail', detail: `The workflows could not be read: ${workflows.message}`, next: 'Check that you can make workflows in this environment, then select Check environment workflows (read-only).' })
  } else checks.push(unknown('workflows', 'Workflows can be read', 'The workflows of this environment have not been read, so the Composer has not seen it answer.', 'Select Check environment workflows (read-only).'))

  // What has not been read does not block: the service decides.
  if (checks.some(check => check.id === 'allowed' && check.state === 'pass')) {
    checks.push(environment?.canAuthor === true
      ? { id: 'maker', label: 'Maker access', state: 'pass', detail: 'Maker access reported. Studio checks permissions again when you create a draft.' }
      : unknown('maker', 'Maker access', 'Maker access unverified.', 'Ask your administrator to confirm the maker role before creating a draft.'))
  }
  const unreadIsFine = (check: ReadinessCheck) => check.id === 'maker' || check.id === 'capacity' || check.id === 'workflows'
  const blocking = checks.find(check => check.state === 'fail' || (check.state === 'unknown' && !unreadIsFine(check)))
  const capacityCheck = checks.find(check => check.id === 'capacity')!
  const summary = blocking
    ? `Not ready yet: ${blocking.next ?? blocking.detail}`
    : `Connected to ${environment!.name}.${capacityCheck.state === 'unknown' ? ' Its Copilot Credit capacity has not been read.' : ''}`
  return { checks, ready: !blocking, summary }
}
