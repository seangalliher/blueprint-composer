import { describe, expect, it } from 'vitest'
import { GitHubCredential } from './credential.js'
import { fakeRootState } from './fake-host.js'
import { credentialNeeds, isGitHubResource, redactAgents, summarizeAgents, summarizeRoot } from './root.js'
import { cleanText, hasControlCharacters } from './text.js'

describe('root summary', () => {
  it('reads the documented shape', () => {
    expect(summarizeRoot(fakeRootState)).toEqual({
      agents: [
        {
          provider: 'copilotcli',
          displayName: 'Copilot',
          modelCount: 0,
          models: [],
          authentication: [
            { resource: 'https://api.github.com', required: true },
            { resource: 'https://api.github.com/repos', required: false },
          ],
        },
      ],
      activeSessions: 0,
    })
  })

  it('drops everything that is not the documented shape instead of trusting it', () => {
    expect(summarizeRoot(null)).toEqual({ agents: [], activeSessions: undefined })
    expect(summarizeRoot({ agents: 'many', activeSessions: -1 })).toEqual({ agents: [], activeSessions: undefined })
    expect(summarizeRoot({ activeSessions: 1.5 }).activeSessions).toBeUndefined()
    expect(summarizeRoot({ activeSessions: 3 }).activeSessions).toBe(3)
    const summary = summarizeRoot({
      agents: [
        42,
        { displayName: 'No provider' },
        { provider: 'ok', models: [1, 2, 3], protectedResources: [{ resource: 'http://insecure.example/x' }, { resource: 'not a url' }, { resource: 7 }, 'text', { resource: 'https://api.example.com/v1?secret=1#frag', required: false }] },
      ],
    })
    expect(summary.agents).toHaveLength(1)
    expect(summary.agents[0]).toEqual({
      provider: 'ok',
      displayName: 'ok',
      modelCount: 3,
      models: [],
      authentication: [
        { resource: '(invalid)', required: true },
        { resource: '(invalid)', required: true },
        { resource: '(invalid)', required: true },
        { resource: 'https://api.example.com/v1', required: false },
      ],
    })
  })

  it('strips control characters so host text cannot drive a terminal', () => {
    expect(cleanText('Copi\u001b[31mlot\u0007\u009b', 50)).toBe('Copi[31mlot')
    expect(summarizeRoot({ agents: [{ provider: 'a\u001bb', displayName: '\u001b]0;pwned\u0007Name' }] }).agents[0]).toMatchObject({ provider: 'ab', displayName: ']0;pwnedName' })
  })

  it('bounds how much a hostile host can make the Composer hold', () => {
    const agents = Array.from({ length: 500 }, (_, index) => ({ provider: `p${index}`, protectedResources: Array.from({ length: 500 }, () => ({ resource: 'https://a.example' })) }))
    const summary = summarizeRoot({ agents })
    expect(summary.agents).toHaveLength(50)
    expect(summary.agents[0]?.authentication).toHaveLength(20)
  })
})

describe('model summary', () => {
  const agent = (models: unknown) => summarizeAgents([{ provider: 'copilotcli', models }])[0]!

  it('keeps the id and name, and the context window and policy when they are well formed', () => {
    expect(
      agent([
        { id: 'model-alpha', provider: 'copilotcli', name: 'Model Alpha', maxContextWindow: 200_000, policyState: 'enabled', configSchema: { secret: 'ignored' }, _meta: { pricing: 'ignored' } },
        { id: 'model-beta', name: 'Model Beta', policyState: 'disabled' },
        { id: 'model-gamma' },
      ]),
    ).toMatchObject({
      modelCount: 3,
      models: [
        { id: 'model-alpha', name: 'Model Alpha', contextWindow: 200_000, policy: 'enabled' },
        { id: 'model-beta', name: 'Model Beta', policy: 'disabled' },
        { id: 'model-gamma', name: 'model-gamma' },
      ],
    })
  })

  it('does not carry anything else the host sent about a model', () => {
    const [model] = agent([{ id: 'm', name: 'M', configSchema: { a: 1 }, _meta: { pricing: 1 }, supportsVision: true }]).models
    expect(Object.keys(model ?? {}).sort()).toEqual(['id', 'name'])
  })

  it('drops a context window or policy that is not well formed', () => {
    const models = agent([
      { id: 'a', maxContextWindow: -5, policyState: 'surprise' },
      { id: 'b', maxContextWindow: 1.5, policyState: 7 },
      { id: 'c', maxContextWindow: 'big' },
      { id: 'd', maxContextWindow: Number.MAX_SAFE_INTEGER + 2 },
    ]).models
    for (const model of models) expect(Object.keys(model).sort(), model.id).toEqual(['id', 'name'])
  })

  it('skips entries that are not models and counts only what the host really listed', () => {
    const summary = agent([7, null, 'text', { name: 'No id' }, { id: '\u001b\u0007' }, { id: 'real' }])
    expect(summary.modelCount).toBe(6)
    expect(summary.models.map(model => model.id)).toEqual(['real'])
    expect(agent('many')).toMatchObject({ modelCount: 0, models: [] })
  })

  it('strips control characters from model text and bounds its length', () => {
    const [model] = agent([{ id: 'x\u001b[31m'.padEnd(500, 'y'), name: '\u001b]0;pwned\u0007Name'.padEnd(500, 'z') }]).models
    expect(hasControlCharacters(model?.id ?? '\u0000')).toBe(false)
    expect(model?.id.length).toBeLessThanOrEqual(100)
    expect(hasControlCharacters(model?.name ?? '\u0000')).toBe(false)
    expect(model?.name.length).toBeLessThanOrEqual(80)
  })

  it('keeps only the first models of a very long list, and says how many there were', () => {
    const summary = agent(Array.from({ length: 5000 }, (_, index) => ({ id: `m${index}` })))
    expect(summary.modelCount).toBe(5000)
    expect(summary.models).toHaveLength(100)
  })
})

describe('redacting host text', () => {
  const token = 'gho_REDACTME0123456789abcdefghijklmnopq'
  const redact = (text: string) => new GitHubCredential(token, { kind: 'environment' }).redact(text)

  it('removes the token from every piece of host text in an agent list, and changes nothing else', () => {
    const agents = summarizeAgents([
      {
        provider: `p-${token}`,
        displayName: `Name ${token}`,
        models: [{ id: `id-${token}`, name: `${token} and ${token}`, maxContextWindow: 1000, policyState: 'enabled' }],
        protectedResources: [{ resource: `https://api.github.com/${token}`, required: false }],
      },
    ])
    const redacted = redactAgents(agents, redact)
    expect(JSON.stringify(redacted)).not.toContain(token)
    expect(redacted[0]).toMatchObject({
      provider: 'p-[token]',
      displayName: 'Name [token]',
      modelCount: 1,
      models: [{ id: 'id-[token]', name: '[token] and [token]', contextWindow: 1000, policy: 'enabled' }],
      authentication: [{ resource: 'https://api.github.com/[token]', required: false }],
    })
  })

  it('leaves text without the token alone', () => {
    const agents = summarizeAgents([{ provider: 'copilotcli', displayName: 'Copilot', models: [{ id: 'm', name: 'M' }] }])
    expect(redactAgents(agents, redact)).toEqual(agents)
  })
})

describe('credential needs', () => {
  const state = (...agents: unknown[]) => ({ agents })
  const copilot = { provider: 'copilotcli', protectedResources: [{ resource: 'https://api.github.com', required: true }, { resource: 'https://api.github.com/repos', required: false }] }

  it('lists only the required resources, with the agents that need them', () => {
    expect(credentialNeeds(state(copilot, { provider: 'claude', protectedResources: [{ resource: 'https://api.github.com', required: false }] }))).toEqual([
      { resource: 'https://api.github.com', label: 'https://api.github.com', github: true, providers: ['copilotcli'] },
    ])
  })

  it('treats a resource as required unless the host says it is optional', () => {
    expect(credentialNeeds(state({ provider: 'a', protectedResources: [{ resource: 'https://api.github.com' }] })).map(need => need.resource)).toEqual(['https://api.github.com'])
  })

  it('merges agents that need the same resource', () => {
    const needs = credentialNeeds(state(copilot, { provider: 'other', protectedResources: [{ resource: 'https://api.github.com' }] }))
    expect(needs).toHaveLength(1)
    expect(needs[0]?.providers).toEqual(['copilotcli', 'other'])
  })

  it('offers a GitHub token only to resources on the GitHub API origin', () => {
    const resources = [
      'https://api.github.com',
      'https://api.github.com/',
      'https://api.github.com/repos',
      'https://API.GITHUB.COM/x',
      'https://api.github.com:443/x',
      'https://api.github.com:8443',
      'https://api.github.com.evil.example',
      'https://evil.example/api.github.com',
      'https://api.github.com@evil.example',
      'https://user:secret@api.github.com',
      'https://github.com',
      'https://uploads.github.com',
      'https://api.githubusercontent.com',
    ]
    const github = Object.fromEntries(credentialNeeds(state({ provider: 'a', protectedResources: resources.map(resource => ({ resource, required: true })) })).map(need => [need.resource, need.github]))
    expect(github).toEqual({
      'https://api.github.com': true,
      'https://api.github.com/': true,
      'https://api.github.com/repos': true,
      'https://API.GITHUB.COM/x': false,
      'https://api.github.com:443/x': false,
      'https://api.github.com:8443': false,
      'https://api.github.com.evil.example': false,
      'https://evil.example/api.github.com': false,
      'https://api.github.com@evil.example': false,
      'https://user:secret@api.github.com': false,
      'https://github.com': false,
      'https://uploads.github.com': false,
      'https://api.githubusercontent.com': false,
    })
  })

  it('accepts only the spelling GitHub advertises, not one that merely parses to the same origin', () => {
    const spellings = [
      'https://api.github.com\\@evil.example/',
      'https:api.github.com',
      'https://api%2egithub.com',
      'https://api.github.com\u200b',
      'https://\uff41pi.github.com',
      'https://api.github.com./x',
      ' https://api.github.com',
      'https://api.github.com ',
      'https://api.github.com\n',
      'https://api.github.com/\tx',
      'https://api.github.com/a b',
      'https://api.github.com/%2e%2e/x',
      'https://api.github.com?x=1',
      'https://api.github.com#x',
      'https://api.github.com/x?y',
      'HTTPS://api.github.com',
      'https://api.github.com:',
      'https://api.github.com/\\x',
    ]
    for (const spelling of spellings) expect(isGitHubResource(spelling), JSON.stringify(spelling)).toBe(false)
    for (const spelling of ['https://api.github.com', 'https://api.github.com/', 'https://api.github.com/repos', 'https://api.github.com/a/b-c_d.e~f']) {
      expect(isGitHubResource(spelling), spelling).toBe(true)
    }
  })

  it('ignores resources that are not https URLs, or are absurdly long', () => {
    const needs = credentialNeeds(state({ provider: 'a', protectedResources: [{ resource: 'http://api.github.com' }, { resource: 'api.github.com' }, { resource: 7 }, { resource: `https://api.github.com/${'a'.repeat(3000)}` }, null] }))
    expect(needs).toEqual([])
  })

  it('bounds how many resources it keeps', () => {
    const resources = Array.from({ length: 20 }, (_, index) => ({ resource: `https://r${index}.example` }))
    const agents = Array.from({ length: 10 }, (_, index) => ({ provider: `p${index}`, protectedResources: resources.map(item => ({ resource: item.resource.replace('.example', `-${index}.example`) })) }))
    expect(credentialNeeds(state(...agents))).toHaveLength(20)
  })

  it('shows a label without the query or fragment', () => {
    expect(credentialNeeds(state({ provider: 'a', protectedResources: [{ resource: 'https://api.github.com/x?token=abc#frag' }] }))[0]?.label).toBe('https://api.github.com/x')
  })
})
