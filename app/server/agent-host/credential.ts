import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { inspect } from 'node:util'
import { DetailedApiError } from '../errors.js'

/** The environment variable that supplies a token when the person chooses `env`. It is deliberately not GITHUB_TOKEN or GH_TOKEN, which other tools set for other purposes. */
export const CREDENTIAL_VARIABLE = 'AGENT_HOST_GITHUB_TOKEN'

/**
 * Where a GitHub token comes from. The person always names it. There is no default and no search, so the Composer can
 * never pick up an account the person did not choose, such as a work login that happens to be the GitHub CLI's default.
 */
export type CredentialSource = { readonly kind: 'environment' } | { readonly kind: 'gh'; readonly account: string }

// Enterprise managed accounts carry an underscore, so it is allowed. A leading hyphen is not, because the name becomes a command argument.
const ACCOUNT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/
const TOKEN = /^[\x21-\x7e]{8,4096}$/
/** The shortest piece of a token that is still hidden when it ends a cut-off string. Shorter than this proves nothing. */
const MIN_PARTIAL_COPY = 8

export function parseCredentialSource(text: string): CredentialSource {
  const value = text.trim()
  if (value === 'env') return { kind: 'environment' }
  const account = /^gh:(.+)$/.exec(value)?.[1]
  if (account !== undefined && ACCOUNT.test(account)) return { kind: 'gh', account }
  throw new DetailedApiError('AGENT_HOST_CREDENTIAL_SOURCE_INVALID', 'The source must be "env" or "gh:<account>".')
}

export function describeSource(source: CredentialSource): string {
  return source.kind === 'environment' ? `the ${CREDENTIAL_VARIABLE} environment variable` : `the GitHub CLI login for ${source.account}`
}

/**
 * A GitHub token the person chose to lend to the agent host. The token is a private field, so serializing, logging or
 * inspecting a credential can never reveal it. Only `withToken` hands it over, and only for the duration of that call.
 */
export class GitHubCredential {
  readonly #token: string

  constructor(
    token: string,
    readonly source: CredentialSource,
  ) {
    const cleaned = token.trim()
    if (!TOKEN.test(cleaned)) throw new DetailedApiError('AGENT_HOST_CREDENTIAL_UNAVAILABLE', 'The source returned something that is not a token.')
    this.#token = cleaned
  }

  get label(): string {
    return describeSource(this.source)
  }

  withToken<T>(reveal: (token: string) => T): T {
    return reveal(this.#token)
  }

  /**
   * Replaces every copy of the token in `text`. A host that echoes back the token it was given, for example in the name
   * of a model, then cannot put it in a report or a terminal. The Composer cuts host text to a fixed length, which can
   * leave the start of a copy at the very end of a string, so a trailing piece of at least eight characters goes too. A
   * copy that was altered in any other way is not caught.
   */
  redact(text: string): string {
    const token = this.#token
    const whole = text.split(token).join('[token]')
    for (let length = Math.min(token.length - 1, whole.length); length >= MIN_PARTIAL_COPY; length -= 1) {
      if (whole.endsWith(token.slice(0, length))) return `${whole.slice(0, whole.length - length)}[token]`
    }
    return whole
  }

  toJSON(): { source: string } {
    return { source: this.label }
  }

  [inspect.custom](): string {
    return `GitHubCredential(${this.label})`
  }
}

/**
 * The environment the GitHub CLI runs in. It prefers a token from its environment over its stored logins, which would
 * hand over a different account than the one that was named, so those variables must go. It also has no need of any other
 * secret the person's shell happens to hold, such as the host's own token, so every variable whose name says it is a
 * secret is removed, whatever its case. Everything else stays, because the CLI needs its configuration directory, its
 * proxy settings and the system variables Windows requires.
 */
const SECRET_NAME = /token|secret|passw(?:or)?d|credential|api_?key|private_?key|access_?key|(?:^|_)pat(?:_|$)/i

export function ghEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(env)) if (!SECRET_NAME.test(name)) clean[name] = value
  return clean
}

/** Pins the host as well as the account, so a token for an enterprise server of the same name is never returned. */
export function ghArguments(account: string): string[] {
  return ['auth', 'token', '--hostname', 'github.com', '--user', account]
}

function runGh(account: string, env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    // Windows looks for the program in the current directory before PATH, so the child starts in the home directory.
    // A gh.exe left in a cloned repository then cannot be picked up in place of the real one.
    execFile('gh', ghArguments(account), { env, cwd: homedir(), timeout: 15_000, maxBuffer: 64 * 1024, windowsHide: true, encoding: 'utf8' }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
  })
}

export interface CredentialDeps {
  env?: NodeJS.ProcessEnv
  /** Replaces the GitHub CLI, for tests. */
  runGh?: (account: string, env: NodeJS.ProcessEnv) => Promise<string>
}

/** Reads the token from the source the person named. Nothing from the failing tool is repeated, because it could include the token. */
export async function readCredential(source: CredentialSource, deps: CredentialDeps = {}): Promise<GitHubCredential> {
  const env = deps.env ?? process.env
  if (source.kind === 'environment') {
    const value = env[CREDENTIAL_VARIABLE]
    if (!value?.trim()) throw new DetailedApiError('AGENT_HOST_CREDENTIAL_UNAVAILABLE', `${CREDENTIAL_VARIABLE} is not set.`)
    return new GitHubCredential(value, source)
  }
  let output: string
  try {
    output = await (deps.runGh ?? runGh)(source.account, ghEnvironment(env))
  } catch {
    throw new DetailedApiError('AGENT_HOST_CREDENTIAL_UNAVAILABLE', `The GitHub CLI could not provide a token for ${source.account}. Check that it is installed and signed in to that account.`)
  }
  return new GitHubCredential(output, source)
}
