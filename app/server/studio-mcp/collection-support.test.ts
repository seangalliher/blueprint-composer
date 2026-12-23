import { expect, it } from 'vitest'
import { deliveryEvidence } from './collection-support.js'

function tool(name: string, ...actions: unknown[]) {
  return { name, inputSchema: { properties: { action: { enum: actions } } } }
}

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
