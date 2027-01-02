import { describe, expect, it } from 'vitest'
import { processMapReturn, contextForView, navigationSearch, parseNavigation, resolveRevision, sameRevision, type NavigationContext } from './navigation'

describe('exact workspace navigation', () => {
  it('returns only unscoped portfolio process links to the single workspace map', () => {
    const base='?from=portfolio&view=processes'
    expect(processMapReturn(base)).toBe('?view=portfolio&section=Portfolio')
    expect(processMapReturn(base+'&theme=dark')).toBe('?view=portfolio&section=Portfolio&theme=dark')
    for(const suffix of ['&processId=p&processVersion=2','&blueprintId=b','&view=processes','&from=portfolio','&workflowId=w','&nodeId=n']){
      expect(processMapReturn(base+suffix)).toBeUndefined()
    }
    expect(processMapReturn('?view=processes')).toBeUndefined()
  })

  it('starts on Home without selecting a sample, process or blueprint', () => {
    expect(parseNavigation('')).toEqual({ context: { view: 'home' } })
    expect(parseNavigation('?view=processes')).toEqual({ context: { view: 'processes' } })
    expect(parseNavigation('?processId=equipment&processVersion=2')).toEqual({ context: { view: 'processes', process: { id: 'equipment', version: 2 } } })
  })

  it('round trips exact process, blueprint, view, and optional node context', () => {
    const context: NavigationContext = {
      view: 'blueprint', process: { id: 'process-equipment', version: 3 },
      blueprint: { id: 'equipment', version: 7 }, nodeId: 'review-request',
    }
    expect(parseNavigation(navigationSearch(context)).context).toEqual(context)
    expect(parseNavigation(navigationSearch({ ...context, view: 'decision-lab' })).context.view).toBe('decision-lab')
  })

  it('retains only the nonsecret context and supported theme parameter', () => {
    const search = navigationSearch({ view: 'templates' }, '?token=private&theme=dark&name=Private+name')
    expect(search).toBe('?theme=dark&view=templates')
    expect(navigationSearch({ view: 'observations' }, '?theme=unknown')).toBe('?view=observations')
  })

  it.each(['home', 'templates', 'observations', 'demo'] as const)('returns from %s to the exact retained context without encoding that selection in the independent URL', view => {
    const workspace: NavigationContext = { view: 'blueprint', process: { id: 'process-equipment', version: 3 }, blueprint: { id: 'equipment', version: 7 }, nodeId: 'review-request' }
    const independent = contextForView(workspace, view, workspace)
    expect(independent).toEqual({ view })
    expect(navigationSearch({ ...workspace, view })).toBe(`?view=${view}`)
    expect(parseNavigation(`?view=${view}&processId=process-equipment&processVersion=3&blueprintId=equipment&blueprintVersion=7&nodeId=review-request`).context).toEqual({ view })
    expect(contextForView(independent, 'blueprint', workspace)).toEqual(workspace)
    expect(contextForView(independent, 'processes', workspace)).toEqual({ ...workspace, view: 'processes' })
  })

  it('pins workflow navigation to its process, blueprint revision and environment', () => {
    const context: NavigationContext = {
      view: 'workflow', process: { id: 'process-equipment', version: 3 }, blueprint: { id: 'equipment', version: 7 },
      workflow: { environmentId: '11111111-1111-4111-8111-111111111111', workflowId: '22222222-2222-4222-8222-222222222222' },
    }
    expect(parseNavigation(navigationSearch(context)).context).toEqual(context)
    const workflows = contextForView(context, 'workflows', context)
    expect(workflows.workflow).toBeUndefined()
    expect(parseNavigation(navigationSearch(workflows)).context).toEqual({ view: 'workflows', process: context.process, blueprint: context.blueprint })
  })

  it.each([
    '?view=workflows',
    '?view=workflows&processId=equipment&processVersion=1',
    '?view=workflow&processId=equipment&processVersion=1&blueprintId=equipment&blueprintVersion=2',
    '?view=workflow&environmentId=invalid&workflowId=invalid',
    '?view=processes&environmentId=11111111-1111-4111-8111-111111111111&workflowId=22222222-2222-4222-8222-222222222222',
  ])('rejects detached workflow navigation: %s', search => {
    expect(parseNavigation(search).error).toBeTruthy()
  })

  it.each(['0', '-1', '1.5', '1e2', '01', '', '9007199254740992'])('rejects invalid revision %s without substituting a revision', version => {
    const result = parseNavigation(`?view=blueprint&blueprintId=equipment&blueprintVersion=${version}`)
    expect(result.error).toMatch(/exact positive revision/)
    expect(result.context.blueprint).toBeUndefined()
  })

  it.each([
    '?view=recovery', '?view=samples', '?blueprintId=equipment', '?processVersion=1',
    '?nodeId=step', '?view=blueprint&view=processes',
    '?blueprintId=equipment&blueprintId=other&blueprintVersion=1',
    '?blueprintId=https%3A%2F%2Fexample.com&blueprintVersion=1',
  ])('reports invalid context for %s', search => {
    expect(parseNavigation(search).error).toBeTruthy()
  })

  it('resolves only the exact revision and never the first or latest record', () => {
    const revisions = [{ id: 'equipment', version: 1 }, { id: 'equipment', version: 4 }, { id: 'invoice', version: 2 }]
    expect(resolveRevision(revisions, { id: 'equipment', version: 1 })).toBe(revisions[0])
    expect(resolveRevision(revisions, { id: 'equipment', version: 3 })).toBeUndefined()
    expect(resolveRevision(revisions, { id: 'missing', version: 1 })).toBeUndefined()
    expect(resolveRevision(revisions)).toBeUndefined()
    expect(sameRevision(revisions[0], revisions[1])).toBe(false)
  })
})