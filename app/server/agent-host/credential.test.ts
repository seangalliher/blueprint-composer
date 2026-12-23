import { inspect } from 'node:util'
import { describe, expect, it } from 'vitest'
import { DetailedApiError } from '../errors.js'
import { CREDENTIAL_VARIABLE, describeSource, ghArguments, ghEnvironment, GitHubCredential, parseCredentialSource, readCredential } from './credential.js'

const SECRET = 'gho_SENTINEL0123456789abcdefghijklmnopqr'
const environment = { kind: 'environment' } as const
const gh = (account: string) => ({ kind: 'gh', account }) as const

const rejection = async (work: Promise<unknown>): Promise<DetailedApiError> => {
  try {
    await work
  } catch (error) {
    if (error instanceof DetailedApiError) return error
    throw error
  }
  throw new Error('Expected the call to be rejected.')
}

describe('naming a credential source', () => {
  it('accepts the environment variable and a named GitHub CLI account', () => {
    expect(parseCredentialSource('env')).toEqual(environment)
    expect(parseCredentialSource(' env ')).toEqual(environment)
    expect(parseCredentialSource('gh:octocat')).toEqual(gh('octocat'))
    expect(parseCredentialSource('gh:octo-cat')).toEqual(gh('octo-cat'))
    // Enterprise managed accounts carry an underscore.
    expect(parseCredentialSource('gh:octo_corp')).toEqual(gh('octo_corp'))
    expect(parseCredentialSource(`gh:${'a'.repeat(39)}`)).toEqual(gh('a'.repeat(39)))
  })

  it('refuses anything else, including a default account and anything that could become an argument', () => {
    const bad = ['', 'gh', 'gh:', 'gh: ', 'env2', 'ENV', 'token', 'gh:-x', 'gh:--hostname', 'gh:a b', 'gh:a;b', 'gh:a|b', 'gh:$(whoami)', 'gh:../x', 'gh:a\nb', `gh:${'a'.repeat(40)}`, 'GH:name', 'gh:name:extra', 'gh:caf\u00e9']
    for (const text of bad) {
      expect(() => parseCredentialSource(text), JSON.stringify(text)).toThrowError(DetailedApiError)
      try {
        parseCredentialSource(text)
      } catch (error) {
        expect((error as DetailedApiError).code).toBe('AGENT_HOST_CREDENTIAL_SOURCE_INVALID')
      }
    }
  })

  it('describes a source in words, without any token', () => {
    expect(describeSource(environment)).toBe(`the ${CREDENTIAL_VARIABLE} environment variable`)
    expect(describeSource(gh('octocat'))).toBe('the GitHub CLI login for octocat')
  })
})

describe('a GitHub credential', () => {
  it('hands the token over only to the caller that asks for it', () => {
    const credential = new GitHubCredential(`  ${SECRET}\n`, environment)
    expect(credential.withToken(token => token)).toBe(SECRET)
  })

  it('cannot be made to show its token by logging, serializing or inspecting it', () => {
    const credential = new GitHubCredential(SECRET, environment)
    const shown = [JSON.stringify(credential), String(credential), `${credential}`, inspect(credential, { showHidden: true, depth: 5 }), JSON.stringify({ credential }), Object.keys(credential).join(), JSON.stringify(Object.getOwnPropertyNames(credential)), inspect({ credential }, { depth: 5 })]
    for (const text of shown) expect(text).not.toContain(SECRET)
    expect(JSON.parse(JSON.stringify(credential))).toEqual({ source: `the ${CREDENTIAL_VARIABLE} environment variable` })
    expect(inspect(credential)).toBe(`GitHubCredential(the ${CREDENTIAL_VARIABLE} environment variable)`)
  })

  it('removes every exact copy of the token from text a host sent back, and leaves other text alone', () => {
    const credential = new GitHubCredential(SECRET, environment)
    expect(credential.redact(`model-${SECRET}`)).toBe('model-[token]')
    expect(credential.redact(`${SECRET}${SECRET} and ${SECRET}`)).toBe('[token][token] and [token]')
    expect(credential.redact('nothing to hide')).toBe('nothing to hide')
    expect(credential.redact('')).toBe('')
    expect(credential.redact(`model-${SECRET}`)).not.toContain(SECRET)
  })

  it('also hides the start of the token when a length limit cut it off at the end of a string', () => {
    const credential = new GitHubCredential(SECRET, environment)
    expect(credential.redact(`name ${SECRET.slice(0, 20)}`)).toBe('name [token]')
    expect(credential.redact(`name ${SECRET.slice(0, 8)}`)).toBe('name [token]')
    expect(credential.redact(SECRET.slice(0, SECRET.length - 1))).toBe('[token]')
    expect(credential.redact(`${SECRET} then ${SECRET.slice(0, 12)}`)).toBe('[token] then [token]')
    // Too short to prove anything, and not at the end, so both are left alone.
    expect(credential.redact(`name ${SECRET.slice(0, 7)}`)).toBe(`name ${SECRET.slice(0, 7)}`)
    expect(credential.redact(`${SECRET.slice(0, 20)} and more`)).toBe(`${SECRET.slice(0, 20)} and more`)
  })

  it('refuses text that is not shaped like a token, without repeating it', () => {
    const bad = ['', 'short', 'has space in it', 'tab\tinside', 'new\nline-inside-token', `${SECRET}\u0007`, 'caf\u00e9-token-12345', 'x'.repeat(4097), '\u001b[31mred-token-12345']
    for (const text of bad) {
      let caught: unknown
      try {
        new GitHubCredential(text, environment)
      } catch (error) {
        caught = error
      }
      expect(caught, JSON.stringify(text).slice(0, 30)).toBeInstanceOf(DetailedApiError)
      expect((caught as DetailedApiError).code).toBe('AGENT_HOST_CREDENTIAL_UNAVAILABLE')
      expect(`${(caught as DetailedApiError).detail}${(caught as DetailedApiError).message}`).not.toContain(text.trim() || 'never-empty')
    }
    expect(() => new GitHubCredential('x'.repeat(8), environment)).not.toThrow()
    expect(() => new GitHubCredential('x'.repeat(4096), environment)).not.toThrow()
  })
})

describe('the environment GitHub CLI runs in', () => {
  it('removes every spelling of the variables that make it return a different token', () => {
    const env = ghEnvironment({
      GH_TOKEN: 'a',
      GITHUB_TOKEN: 'b',
      GH_ENTERPRISE_TOKEN: 'c',
      GITHUB_ENTERPRISE_TOKEN: 'd',
      gh_token: 'e',
      Github_Token: 'f',
      PATH: 'keep-path',
      GH_HOST: 'keep-host',
      HOME: 'keep-home',
    })
    expect(env).toEqual({ PATH: 'keep-path', GH_HOST: 'keep-host', HOME: 'keep-home' })
  })

  it('also withholds every other secret the shell happens to hold, such as the host token and cloud keys', () => {
    const secrets = [
      'AGENT_HOST_TOKEN',
      'AGENT_HOST_GITHUB_TOKEN',
      'COPILOT_GITHUB_TOKEN',
      'AZURE_CLIENT_SECRET',
      'DB_PASSWORD',
      'DB_PASSWD',
      'AWS_SECRET_ACCESS_KEY',
      'AWS_ACCESS_KEY_ID',
      'OPENAI_API_KEY',
      'STRIPE_APIKEY',
      'SIGNING_PRIVATE_KEY',
      'SERVICE_CREDENTIALS',
      'GH_PAT',
      'NPM_PAT',
      'agent_host_token',
    ]
    const kept = {
      PATH: 'p',
      PATHEXT: '.EXE',
      Path: 'p',
      HOME: 'h',
      USERPROFILE: 'u',
      SystemRoot: 'C:\\Windows',
      APPDATA: 'a',
      LOCALAPPDATA: 'l',
      GH_HOST: 'github.com',
      GH_CONFIG_DIR: 'c',
      XDG_CONFIG_HOME: 'x',
      HTTPS_PROXY: 'http://proxy.example:8080',
      NO_PROXY: '127.0.0.1',
      NODE_OPTIONS: '--no-warnings',
      TEMP: 't',
    }
    const env = ghEnvironment({ ...kept, ...Object.fromEntries(secrets.map(name => [name, 'secret-value'])) })
    expect(env).toEqual(kept)
  })

  it('asks for the named account on github.com and never reads the default one', () => {
    expect(ghArguments('octocat')).toEqual(['auth', 'token', '--hostname', 'github.com', '--user', 'octocat'])
  })
})

describe('reading a credential', () => {
  it('takes the environment variable and nothing else', async () => {
    const credential = await readCredential(environment, { env: { [CREDENTIAL_VARIABLE]: SECRET } })
    expect(credential.withToken(token => token)).toBe(SECRET)
    expect(credential.source).toEqual(environment)
    // Tokens that other tools leave in the environment for other purposes are never used.
    for (const env of [{ GH_TOKEN: SECRET }, { GITHUB_TOKEN: SECRET }, { COPILOT_GITHUB_TOKEN: SECRET }, {}, { [CREDENTIAL_VARIABLE]: '   ' }]) {
      const error = await rejection(readCredential(environment, { env }))
      expect(error.code).toBe('AGENT_HOST_CREDENTIAL_UNAVAILABLE')
      expect(`${error.detail}${error.message}`).not.toContain(SECRET)
    }
  })

  it('asks the GitHub CLI for exactly the named account, with the token variables removed', async () => {
    const calls: { account: string; env: NodeJS.ProcessEnv }[] = []
    const credential = await readCredential(gh('octocat'), {
      env: { GH_TOKEN: 'wrong', GITHUB_TOKEN: 'wrong', PATH: 'p' },
      runGh: async (account, env) => {
        calls.push({ account, env })
        return `${SECRET}\n`
      },
    })
    expect(credential.withToken(token => token)).toBe(SECRET)
    expect(calls).toEqual([{ account: 'octocat', env: { PATH: 'p' } }])
  })

  it('reports a GitHub CLI failure without repeating anything the tool said', async () => {
    const error = await rejection(
      readCredential(gh('octocat'), {
        runGh: async () => {
          throw new Error(`gh: could not read ${SECRET}`)
        },
      }),
    )
    expect(error.code).toBe('AGENT_HOST_CREDENTIAL_UNAVAILABLE')
    expect(error.detail).toContain('octocat')
    expect(`${error.detail}${error.message}`).not.toContain(SECRET)
  })

  it('refuses output that is not a token, such as a hint the tool printed to the wrong stream', async () => {
    const error = await rejection(readCredential(gh('octocat'), { runGh: async () => 'no oauth token found for github.com\n' }))
    expect(error.code).toBe('AGENT_HOST_CREDENTIAL_UNAVAILABLE')
    expect(error.detail).not.toContain('no oauth token')
  })

  it('does not run the GitHub CLI for the environment source', async () => {
    let ran = false
    await readCredential(environment, {
      env: { [CREDENTIAL_VARIABLE]: SECRET },
      runGh: async () => {
        ran = true
        return SECRET
      },
    })
    expect(ran).toBe(false)
  })
})
