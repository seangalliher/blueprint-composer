import { expect, it } from 'vitest'
import { deliveryEvidence, examineCreation, inspectDeliveryInputs } from './collection-support.js'

function tool(name: string, ...actions: unknown[]) {
  return { name, inputSchema: { properties: { action: { enum: actions } } } }
}

it('requires unambiguous creation evidence even when the saved and current descriptions agree', async () => {
  const name = 'manage_workflows'
  const properties = { definition: { type: 'object' } }
  const valid = { properties, required: ['definition'] }
  let reads = 0
  async function check(actions: string[], inputSchema: unknown = valid) {
    const response = { actions: [{ action: 'create', inputSchema }] }
    return examineCreation(name, [tool(name, ...actions)], {
      schemaVersion: 1, capturedAt: '', bridge: { version: '' }, ring: '', fingerprint: '',
      localTools: [], onlineTools: [], calls: [{
        tool: 'discover_resources', outcome: 'ok', text: JSON.stringify(response),
        arguments: { action: 'describe_actions', parameters: { tool: name } },
      }],
    }, async () => { reads++; return response })
  }
  for (const actions of [[], ['create', 'create'], ['create', 'list', 'list'], ['create', ' ']]) {
    expect(await check(actions)).toBe('unverified')
  }
  expect(await check(['list'])).toBe('absent')
  for (const invalid of [{ ...valid, type: 'array' }, { properties, required: ['definition', 'definition'] },
    { properties, required: ['definition', 'missing'] }]) {
    expect(await check(['create'], invalid)).toBe('unverified')
  }
  expect(reads).toBe(0)
  expect(await check(['list', 'create'])).toBe('matched')
  expect(reads).toBe(1)
})

it('describes only fixed management actions and returns aggregate requirements', async () => {
  const calls: string[] = []
  const result = await inspectDeliveryInputs([
    tool('manage_business_skills', 'publish'), tool('manage_managed_runtime_apps', 'deploy'),
    tool('manage_apps', 'publish', 'create'), tool('manage_skills', 'install'),
    tool('create_secret'), tool('manage_agents','publish_skill'),
  ], async (name, action) => {
    calls.push(name + '/' + action)
    return { status: 'succeeded', data: { actions: [{ action, inputSchema: {
      properties: { definition: { type: 'object' }, id: { type: 'string' }, privateName: { description: 'sensitive' } },
      required: ['definition', 'privateName'],
    } }] } }
  })
  expect(calls).toEqual(['manage_apps/create', 'manage_managed_runtime_apps/deploy',
    'manage_skills/install', 'manage_business_skills/publish'])
  expect(result.app).toEqual({ action: 'create', definition: true, reference: false, required: 2 })
  expect(result.runtime?.action).toBe('deploy')
  expect(result.skill?.action).toBe('install')
  expect(result.businessSkill?.action).toBe('publish')
  expect(JSON.stringify(result)).not.toMatch(/privateName|sensitive/)
})

it('keeps ambiguous, unsupported and malformed descriptions at hint level', async () => {
  const tools = [tool('manage_apps', 'create'), tool('manage_studio_apps', 'publish'),
    tool('manage_skills', 'install', 'install'), tool('manage_business_skills', 'delete'),
    tool('publish_managed_runtime'), tool('manage_agents', 'install_business_skill')]
  expect(await inspectDeliveryInputs(tools, async () => { throw Error('unexpected read') })).toEqual({})
  const row = { action: 'install', inputSchema: { properties: { skillId: { type: 'string' } }, required: ['skillId'] } }
  const read = (value: unknown) => inspectDeliveryInputs([tool('manage_skills', 'install')], async () => value)
  expect(await read({actions:[row]})).toEqual({skill:{action:'install',required:1,definition:false,reference:true}})
  for (const value of [undefined, {status:'failed',data:{actions:[row]}}, {actions:[row,row]},
    {actions:[{...row, action:'delete'}]}, ...[[], ['unknown'], ['skillId','skillId']].map(required =>
      ({actions:[{...row, inputSchema:{ ...row.inputSchema, required }}]}))])
    expect(await read(value)).toEqual({})
})

it('separates app, runtime, skill and business skill delivery hints', () => {
  expect(deliveryEvidence([
    tool('manage_apps', 'list'),
    tool('deploy_managed_runtime_app'),
    tool('manage_agents', 'install_business_skill'),
    tool('manage_workflows', 'create'),
  ])).toEqual({ app: 'management', runtime: 'candidate', skill: 'unseen', businessSkill: 'candidate' })
})

it('recognizes management verbs without leaking descriptors or interpreting their descriptions', () => {
  const report = deliveryEvidence([
    { ...tool('manage_studio_apps', 'publish'), description: 'install_business_skill' },
    tool('manage_skills', 'create', 'private'),
    tool('manage_managed_runtimes', 'deploy', 42),
    tool('uninstall_business_skill'),
  ])
  expect(report).toEqual({ app: 'candidate', runtime: 'management', skill: 'candidate', businessSkill: 'unseen' })
})

it('does not mistake guidance or preview operations for delivery', () => {
  expect(deliveryEvidence([tool('get_skills', 'publish_app_preview', 'create_skill_guide', 'create_application')]))
    .toEqual({ app: 'unseen', runtime: 'unseen', skill: 'unseen', businessSkill: 'unseen' })
})
