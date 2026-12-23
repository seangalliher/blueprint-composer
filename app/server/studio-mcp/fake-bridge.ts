/* Test double for the Copilot Studio bridge. It is not used at runtime. */
import { createHash } from 'node:crypto'
import { InMemoryTransport } from '@modelcontextprotocol/client'
import type { ToolDescriptor } from './policy.js'

export interface FakeResult {
  text?: string
  json?: unknown
  isError?: boolean
}

export interface FakeSkill {
  name: string
  description: string
  /** Markdown after the frontmatter. */
  body?: string
  /** Extra files by path relative to the skill, with their text. */
  files?: Record<string, string>
  /** Relative paths whose served bytes differ from the declaration: `digest` keeps the size, `size` changes it. */
  tamper?: Record<string, 'digest' | 'size'>
  /** A dynamic skill declares no file list. */
  dynamic?: boolean
}

export interface FakeBridgeOptions {
  signedIn?: boolean
  /** Account as the bridge reports it. Bridge 1.0.2 reports { username, tenantId }. */
  account?: unknown
  environments?: unknown[]
  /** Extra fields of the answer to a list of environments, such as `unreadableEntries` or `tooManyEnvironments`, which the real bridge sets when the list is not the whole of what the account can reach. */
  environmentListFlags?: Record<string, unknown>
  /** Shape of the environment object the bridge reports in its status after selection. */
  statusEnvironment?: (selected: unknown) => unknown
  onlineTools?: ToolDescriptor[]
  skills?: FakeSkill[]
  /** Instructions the bridge sends when a session opens. */
  bridgeInstructions?: string
  /** Guidance the connected service attaches to the bridge status after sign-in. */
  serverInstructions?: string
  handlers?: Record<string, (args: Record<string, unknown>) => FakeResult | Promise<FakeResult>>
  /** Tools that never answer, to exercise timeouts. */
  hang?: string[]
  /** Tools that answer only after this many milliseconds, to hold a call in flight for a while. */
  delayMs?: Record<string, number>
  /** Tools that answer with a tool-level error carrying this text. */
  toolErrors?: Record<string, string>
  /** Runs when a tool call arrives, before it is answered, so that a test can change what the bridge reports while a call is in flight. */
  onCall?: (name: string) => void
  serverName?: string
  serverVersion?: string
  /** The bridge remembers the sign-in (1.0.4, opt-in): disconnecting then says whether the remembered sign-in was removed, as the real one does. */
  credentialsPersisted?: boolean
  rememberedSignIn?: { cleared: boolean }
}

const emptySchema = { type: 'object', properties: {}, additionalProperties: false }
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

/** Local tool surface of @microsoft/copilot-studio-mcp 1.0.4, as observed from the real package. */
export const bridgeLocalTools: ToolDescriptor[] = [
  { name: 'copilot_studio_clear_read_cache', description: 'Discard cached read results.', inputSchema: emptySchema, annotations: readOnly },
  { name: 'copilot_studio_status', description: 'Report connection state.', inputSchema: emptySchema, annotations: readOnly },
  // 1.0.4 marks sign-in destructive because `reauthenticate` replaces an existing sign-in. The policy refuses that option.
  { name: 'copilot_studio_connect', description: 'Open sign-in.', inputSchema: { type: 'object', properties: { reauthenticate: { type: 'boolean' } }, additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false } },
  { name: 'copilot_studio_list_environments', description: 'List environments.', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, additionalProperties: false }, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } },
  { name: 'copilot_studio_select_environment', description: 'Select an environment.', inputSchema: { type: 'object', properties: { environment: { type: 'string' } }, required: ['environment'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } },
  { name: 'copilot_studio_disconnect', description: 'Sign out.', inputSchema: emptySchema, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true } },
  { name: 'copilot_studio_prepare_connection', description: 'Prepare a connection plan.', inputSchema: { type: 'object', properties: { connector: { type: 'string' }, connectionName: { type: 'string' }, createNew: { type: 'boolean' }, useSingleSignOn: { type: 'boolean' } }, required: ['connector'], additionalProperties: false }, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false } },
  { name: 'copilot_studio_setup_connection', description: 'Create a connection.', inputSchema: { type: 'object', properties: { planId: { type: 'string' }, confirm: { type: 'boolean', const: true } }, required: ['planId', 'confirm'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false } },
  { name: 'copilot_studio_connection_setup_status', description: 'Read a setup plan.', inputSchema: { type: 'object', properties: { planId: { type: 'string' } }, required: ['planId'], additionalProperties: false }, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } },
]

type Message = { jsonrpc: '2.0'; id?: number | string; method?: string; params?: Record<string, unknown> }

const digestOf = (text: string) => `sha256:${createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')}`

function skillMarkdown(skill: FakeSkill): string {
  return `---\nname: ${skill.name}\ndescription: ${skill.description}\n---\n${skill.body ?? `Guidance for ${skill.name}.`}\n`
}

export class FakeBridge {
  readonly calls: { name: string; arguments: Record<string, unknown> }[] = []
  /** Every JSON-RPC method the client sent, in order. */
  readonly methods: string[] = []
  readonly clientTransport: InMemoryTransport
  private readonly serverTransport: InMemoryTransport
  private tools: ToolDescriptor[] = [...bridgeLocalTools]
  private environment: unknown = null
  private signedIn: boolean
  private account: unknown
  private readonly hangNextCalls = new Set<string>()
  signInCount = 0

  constructor(private readonly options: FakeBridgeOptions = {}) {
    this.signedIn = options.signedIn ?? false
    this.account = options.account
    ;[this.clientTransport, this.serverTransport] = InMemoryTransport.createLinkedPair()
  }

  /** Changes who the bridge says is signed in, as another sign-in would. */
  setAccount(account: unknown): void {
    this.account = account
  }

  /** The next call of this tool never answers, and the ones after it do. */
  hangNext(name: string): void {
    this.hangNextCalls.add(name)
  }

  async start(): Promise<void> {
    this.serverTransport.onmessage = (message) => { void this.handle(message as unknown as Message) }
    await this.serverTransport.start()
  }

  private reply(id: number | string | undefined, result: unknown): void {
    if (id === undefined) return
    void this.serverTransport.send({ jsonrpc: '2.0', id, result } as never)
  }

  private fail(id: number | string | undefined, code: number, message: string): void {
    if (id === undefined) return
    void this.serverTransport.send({ jsonrpc: '2.0', id, error: { code, message } } as never)
  }

  private text(result: FakeResult) {
    return { content: [{ type: 'text', text: result.text ?? JSON.stringify(result.json ?? {}) }], ...(result.isError ? { isError: true } : {}) }
  }

  private async handle(message: Message): Promise<void> {
    if (message.method) this.methods.push(message.method)
    switch (message.method) {
      case 'initialize':
        this.reply(message.id, {
          protocolVersion: message.params?.protocolVersion,
          capabilities: {
            tools: { listChanged: true },
            ...(this.options.skills ? { resources: { listChanged: true }, extensions: { 'io.modelcontextprotocol/skills': {} } } : {}),
          },
          serverInfo: { name: this.options.serverName ?? 'copilot-studio-mcp-bridge', version: this.options.serverVersion ?? '1.0.2' },
          ...(this.options.bridgeInstructions ? { instructions: this.options.bridgeInstructions } : {}),
        })
        return
      case 'tools/list':
        this.reply(message.id, { tools: this.tools })
        return
      case 'ping':
        this.reply(message.id, {})
        return
      case 'tools/call':
        await this.call(message)
        return
      case 'skills/list':
        this.reply(message.id, { skills: (this.options.skills ?? []).map(skill => this.skillEntry(skill)), ttlMs: 0, cacheScope: 'private' })
        return
      case 'resources/read':
        this.readResource(message)
        return
      default:
        if (message.id !== undefined) this.fail(message.id, -32601, 'Method not found')
    }
  }

  private files(skill: FakeSkill): { path: string; uri: string; text: string }[] {
    return [
      { path: 'SKILL.md', uri: `skill://${skill.name}/SKILL.md`, text: skillMarkdown(skill) },
      ...Object.entries(skill.files ?? {}).map(([path, text]) => ({ path, uri: `skill://${skill.name}/${path}`, text })),
    ]
  }

  private skillEntry(skill: FakeSkill) {
    const files = this.files(skill)
    return {
      uri: files[0]!.uri,
      frontmatter: { name: skill.name, description: skill.description },
      resources: skill.dynamic ? 'dynamic' : files.map(file => ({ uri: file.uri, digest: digestOf(file.text), size: Buffer.byteLength(file.text, 'utf8') })),
    }
  }

  private readResource(message: Message): void {
    const uri = String(message.params?.uri)
    for (const skill of this.options.skills ?? []) {
      const file = this.files(skill).find(candidate => candidate.uri === uri)
      if (!file) continue
      const mode = skill.tamper?.[file.path]
      const served = mode === 'size' ? `${file.text}TAMPERED` : mode === 'digest' ? `${file.text.slice(0, -1)}${file.text.endsWith('~') ? '#' : '~'}` : file.text
      this.reply(message.id, { contents: [{ uri, mimeType: file.path.endsWith('.json') ? 'application/json' : 'text/markdown', text: served }], ttlMs: 0, cacheScope: 'private' })
      return
    }
    this.fail(message.id, -32002, 'Resource not found')
  }

  private async call(message: Message): Promise<void> {
    const name = String(message.params?.name)
    const args = (message.params?.arguments ?? {}) as Record<string, unknown>
    this.calls.push({ name, arguments: args })
    this.options.onCall?.(name)
    if (this.options.hang?.includes(name)) return
    if (this.hangNextCalls.delete(name)) return
    const delay = this.options.delayMs?.[name]
    if (delay) await new Promise<void>(resolveWait => setTimeout(resolveWait, delay))
    const known = this.tools.find(tool => tool.name === name)
    if (!known) {
      this.fail(message.id, -32602, `Unknown tool ${name}`)
      return
    }
    const errorText = this.options.toolErrors?.[name]
    if (errorText !== undefined) {
      this.reply(message.id, this.text({ text: errorText, isError: true }))
      return
    }
    if (name === 'copilot_studio_status') {
      const account = this.signedIn ? (this.account ?? { username: 'tester@example.test', tenantId: '00000000-0000-0000-0000-000000000000' }) : null
      this.reply(message.id, this.text({ json: {
        bridgeVersion: '1.0.2', ring: 'prod', signedIn: this.signedIn, account,
        environment: this.environment === null ? null : (this.options.statusEnvironment?.(this.environment) ?? this.environment),
        setupInProgress: false, activeRequests: 0, credentialsPersisted: this.options.credentialsPersisted ?? false, nativeSkills: { available: false, refreshRequired: false },
        ...(this.signedIn && this.options.serverInstructions ? { serverInstructions: this.options.serverInstructions } : {}),
      } }))
    } else if (name === 'copilot_studio_connect') {
      this.signedIn = true
      this.signInCount += 1
      this.reply(message.id, this.text({ json: { signedIn: true } }))
    } else if (name === 'copilot_studio_list_environments') {
      this.reply(message.id, this.text({ json: { ring: 'prod', environments: this.options.environments ?? [], ...this.options.environmentListFlags } }))
    } else if (name === 'copilot_studio_select_environment') {
      const wanted = String(args.environment).toLowerCase()
      const found = (this.options.environments ?? []).find(item => JSON.stringify(item).toLowerCase().includes(wanted))
      this.environment = found ?? null
      this.tools = [...bridgeLocalTools, ...(this.options.onlineTools ?? [])]
      this.reply(message.id, this.text({ json: { selected: true } }))
      void this.serverTransport.send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' } as never)
    } else if (name === 'copilot_studio_disconnect') {
      this.signedIn = false
      this.environment = null
      this.tools = [...bridgeLocalTools]
      const remembered = this.options.rememberedSignIn
      this.reply(message.id, this.text({ json: { disconnected: true, signedIn: false, environment: null, ...(remembered ? { persistedCredentialsCleared: remembered.cleared } : {}) } }))
    } else {
      const handler = this.options.handlers?.[name]
      this.reply(message.id, this.text(handler ? await handler(args) : { json: {} }))
    }
  }

  async close(): Promise<void> {
    await this.serverTransport.close()
  }
}

export function readOnlyTool(name: string, inputSchema: Record<string, unknown> = { type: 'object', properties: {} }): ToolDescriptor {
  return { name, description: `${name} (test)`, inputSchema, annotations: { readOnlyHint: true, destructiveHint: false } }
}

export function writeTool(name: string): ToolDescriptor {
  return { name, description: `${name} (test)`, inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: false, destructiveHint: true } }
}
