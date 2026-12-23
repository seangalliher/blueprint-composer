import { describe, expect, it } from 'vitest'
import { BRIDGE_TOOLS, processAgentOutline, reviewedProcessDraft, authoringGrants, connectionGrants, probeGrants, StudioPolicy, type ToolDescriptor } from './policy.js'

const descriptor = (name: string, annotations?: Record<string, unknown>): ToolDescriptor => ({ name, inputSchema: { type: 'object' }, ...(annotations ? { annotations } : {}) })

describe('studio policy', () => {
  it('only reads saved agent outlines for the interactive process review', () => {
    const tool = 'manage_agents'
    const policy = new StudioPolicy([processAgentOutline])
    const parameters = { agentId:'11111111-1111-4111-8111-111111111111', view:'outline' }
    const read = {action:'get_definition', parameters}
    expect(policy.decide(tool,descriptor(tool),read)).toEqual({allowed:true,sideEffect:'read'})
    for(const patch of [{view:'full'},{view:undefined},{agentId:'name'},{includeSkillFiles:true},{components:[]}])
      expect(policy.decide(tool,descriptor(tool),{...read,parameters:{...parameters,...patch}}).allowed).toBe(false)
    for(const action of ['create','update','delete','publish','get_summary','list','search','test'])
      expect(policy.decide(tool,descriptor(tool),{...read,action}).allowed).toBe(false)
  })
  it('limits the interactive grant to unpublished process references', () => {
    const tool = 'manage_processes'
    const policy = new StudioPolicy([...authoringGrants, reviewedProcessDraft])
    const assets = [{kind:'Workflow', id:'11111111-1111-4111-8111-111111111111'}]
    const definition = {schemaVersion:'1.0',goal:'Check',name:'Review',assets,
      steps:[{id:'step-1',label:'Check',mode:'assisted',assets}]}
    const parameters = {displayName:'Review', definition, publish:false}
    const call = {action:'create', parameters}
    expect(policy.decide(tool,descriptor(tool),call)).toEqual({allowed:true,sideEffect:'authoring-write'})
    for (const change of [{publish:true},{publish:undefined},{confirmAuthenticationChange:true},
      {confirmAgentWorkIqDefaults:true},{agentDefinition:{}},{definition:{...definition,workIqSources:[]}},
      {definition:{...definition,assets:[{kind:'Agent',schemaName:'standalone'}]}}])
      expect(policy.decide(tool,descriptor(tool),{action:'create',parameters:{...parameters,...change}}).allowed).toBe(false)
    for (const action of ['publish','delete','update','link','share','unlink'])
      expect(policy.decide(tool,descriptor(tool),{action,parameters}).allowed).toBe(false)
    for (const grants of [authoringGrants,probeGrants])
      expect(new StudioPolicy(grants).decide(tool,descriptor(tool),call).allowed).toBe(false)
  })
  it('limits process access to inspection and definition reads in generic authoring', () => {
    const tool = 'manage_processes'
    const policy = new StudioPolicy(authoringGrants)
    expect(policy.decide(tool, descriptor(tool), {action:'inspect'})).toEqual({allowed:true, sideEffect:'read'})
    expect(policy.decide(tool, descriptor(tool), {action:'get'})).toEqual({allowed:true, sideEffect:'read'})
    expect(new StudioPolicy(probeGrants).decide(tool, descriptor(tool), {action:'get'}).allowed).toBe(false)
    for (const action of ['create','delete','link','list','prepare','unlink','update']) {
      expect(policy.decide(tool, descriptor(tool), {action}).allowed).toBe(false)
    }
    expect(new StudioPolicy(probeGrants).decide(tool, descriptor(tool), {action:'inspect'}).allowed).toBe(false)
  })

  it('refuses a tool that is not in the current tool list, even when it is granted', () => {
    const policy = new StudioPolicy(connectionGrants)
    expect(policy.decide(BRIDGE_TOOLS.status, undefined, {})).toEqual({ allowed: false, reason: expect.stringContaining('not in the current tool list') })
  })

  it('denies by default and allows only what a grant names', () => {
    const none = new StudioPolicy([])
    expect(none.decide(BRIDGE_TOOLS.status, descriptor(BRIDGE_TOOLS.status), {}).allowed).toBe(false)
    const reads = new StudioPolicy([{ tool: BRIDGE_TOOLS.status, sideEffect: 'read' }])
    expect(reads.decide(BRIDGE_TOOLS.status, descriptor(BRIDGE_TOOLS.status), {})).toEqual({ allowed: true, sideEffect: 'read' })
    expect(reads.decide(BRIDGE_TOOLS.connect, descriptor(BRIDGE_TOOLS.connect), {}).allowed).toBe(false)
  })

  it('can never enable connection setup, which creates real Power Platform records', () => {
    expect(() => new StudioPolicy([{ tool: BRIDGE_TOOLS.setupConnection, sideEffect: 'connection-write' }])).toThrow('cannot be granted')
    const policy = new StudioPolicy(probeGrants)
    const tool = descriptor(BRIDGE_TOOLS.setupConnection, { readOnlyHint: true })
    expect(policy.decide(BRIDGE_TOOLS.setupConnection, tool, { planId: 'x', confirm: true })).toMatchObject({ allowed: false, reason: expect.stringContaining('disabled') })
  })

  it('opens sign-in but never lets it replace an existing sign-in, which bridge 1.0.4 offers as reauthenticate (#103)', () => {
    const connect = descriptor(BRIDGE_TOOLS.connect, { destructiveHint: true })
    for (const grants of [connectionGrants, probeGrants]) {
      const policy = new StudioPolicy(grants)
      expect(policy.decide(BRIDGE_TOOLS.connect, connect, {})).toEqual({ allowed: true, sideEffect: 'session' })
      expect(policy.decide(BRIDGE_TOOLS.connect, connect, { reauthenticate: false })).toEqual({ allowed: true, sideEffect: 'session' })
      for (const value of [true, 'true', 1, null, {}]) {
        expect(policy.decide(BRIDGE_TOOLS.connect, connect, { reauthenticate: value }), String(value)).toMatchObject({ allowed: false, reason: expect.stringContaining('replace an existing sign-in') })
      }
    }
  })

  it('rejects a grant that misdescribes a known bridge tool', () => {
    expect(() => new StudioPolicy([{ tool: BRIDGE_TOOLS.selectEnvironment, sideEffect: 'read' }])).toThrow('is a session tool')
    expect(() => new StudioPolicy([{ tool: BRIDGE_TOOLS.listEnvironments, sideEffect: 'read' }])).toThrow('is a session tool')
    expect(() => new StudioPolicy([{ tool: BRIDGE_TOOLS.status, sideEffect: 'session' }])).toThrow('is a read tool')
  })

  it('serializes environment listing with the other calls that change or occupy the bridge connection', () => {
    const policy = new StudioPolicy(connectionGrants)
    expect(policy.decide(BRIDGE_TOOLS.listEnvironments, descriptor(BRIDGE_TOOLS.listEnvironments), {})).toEqual({ allowed: true, sideEffect: 'session' })
    expect(policy.decide(BRIDGE_TOOLS.status, descriptor(BRIDGE_TOOLS.status), {})).toEqual({ allowed: true, sideEffect: 'read' })
  })

  it('never grants access because of a tool annotation, only by name', () => {
    const readOnly = { readOnlyHint: true, destructiveHint: false }
    for (const grants of [connectionGrants, probeGrants]) {
      const policy = new StudioPolicy(grants)
      expect(policy.decide('some_new_service_tool', descriptor('some_new_service_tool', readOnly), {}).allowed).toBe(false)
      expect(policy.decide('manage_workflows', descriptor('manage_workflows', readOnly), {}).allowed).toBe(false)
      expect(policy.decide(BRIDGE_TOOLS.prepareConnection, descriptor(BRIDGE_TOOLS.prepareConnection, readOnly), {}).allowed).toBe(false)
      expect(policy.decide(BRIDGE_TOOLS.connectionSetupStatus, descriptor(BRIDGE_TOOLS.connectionSetupStatus, readOnly), { planId: 'x' }).allowed).toBe(false)
    }
    expect(new StudioPolicy(connectionGrants).decide('get_consumption', descriptor('get_consumption', readOnly), {}).allowed).toBe(false)
    expect(new StudioPolicy(probeGrants).decide('get_consumption', descriptor('get_consumption'), {})).toEqual({ allowed: true, sideEffect: 'read' })
  })

  it('limits an action-dispatched tool to the granted actions', () => {
    const policy = new StudioPolicy(probeGrants)
    const discover = descriptor('discover_resources', { readOnlyHint: false })
    expect(policy.decide('discover_resources', discover, { action: 'describe_actions' })).toEqual({ allowed: true, sideEffect: 'read' })
    expect(policy.decide('discover_resources', discover, { action: 'describe_actions', parameters: { tool: 'manage_workflows', actions: ['publish'] } })).toEqual({ allowed: true, sideEffect: 'read' })
    expect(policy.decide('manage_agents', discover, { action: 'describe_actions' }).allowed).toBe(false)
    expect(policy.decide('manage_workflows', descriptor('manage_workflows', { readOnlyHint: false }), { action: 'describe_actions' }).allowed).toBe(false)
    expect(policy.decide('manage_workflows', descriptor('manage_workflows', { readOnlyHint: false }), { action: 'publish' }).allowed).toBe(false)
    expect(policy.decide('discover_resources', discover, { action: 'delete_everything' }).allowed).toBe(false)
    expect(policy.decide('discover_resources', discover, {}).allowed).toBe(false)
    expect(policy.decide('discover_resources', discover, { action: ['describe_actions'] }).allowed).toBe(false)
  })

  it('allows skills only with an explicit skills grant', () => {
    expect(new StudioPolicy(connectionGrants).allowsSkills).toBe(false)
    expect(new StudioPolicy(probeGrants).allowsSkills).toBe(true)
  })
})
