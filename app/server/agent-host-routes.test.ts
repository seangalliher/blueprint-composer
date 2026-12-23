import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blueprintJsonSchema, validateBlueprint } from '../src/domain/blueprint.js'
import { seedScenario } from '../src/domain/recovery.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { AgentHostConnection, explicitTarget } from './agent-host/connection.js'
import { FakeAgentHost } from './agent-host/fake-host.js'
import { createApp, type AppRuntime } from './app.js'

const domain = { blueprintJsonSchema, getSeedBlueprints, seedScenario, validateBlueprint }
const target = explicitTarget({ type: 'tcp', host: '127.0.0.1', port: 43224 })
const DOCUMENT = '1. The AP clerk opens the invoice exception in Dynamics 365 Finance and records the reason code.\n2. The controller approves any write-off above 2,500 USD before the clerk posts it.'

interface Reply { hostKind?: string | string[]; status: number; text: string; data: Record<string, any> }

describe('the route that generates a blueprint with the Copilot host (#112)', () => {
  let directory: string
  const runtimes: AppRuntime[] = []
  const servers: Server[] = []
  const hosts: FakeAgentHost[] = []

  beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'pbc-agent-host-routes-')) })
  afterEach(async () => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections()
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
    }
    for (const runtime of runtimes.splice(0)) await runtime.close()
    for (const host of hosts.splice(0)) await host.stop()
    rmSync(directory, { recursive: true, force: true })
  })

  async function start(answer: (prompt: string) => string, failure?: { errorType: string; message: string }) {
    const host = new FakeAgentHost({
      sessions: {
        onDispatchAction: (_channel, action, emit) => {
          if (action.type !== 'chat/turnStarted') return
          const turnId = String(action.turnId)
          const prompt = String((action.message as { text?: string } | undefined)?.text ?? '')
          if (failure) {
            emit({ type: 'chat/error', turnId, duration: 12, part: { kind: 'error', error: failure } })
            return
          }
          emit({ type: 'chat/responsePart', turnId, part: { kind: 'markdown', id: 'p1', content: answer(prompt) } })
          emit({ type: 'chat/turnComplete', turnId, duration: 12 })
        },
      },
    })
    hosts.push(host)
    const lines: string[] = []
    const runtime = createApp(domain, {
      dataDirectory: directory,
      env: {},
      TEST_ONLY: { openAgentHostConnection: () => AgentHostConnection.open(target, { connectTransport: async () => host.client }), agentHostLog: line => lines.push(line) },
    })
    runtimes.push(runtime)
    const server = createServer(runtime.app)
    servers.push(server)
    await new Promise<void>(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
    const port = (server.address() as AddressInfo).port
    const send = (path: string, method = 'GET', body?: unknown, evaluation = false): Promise<Reply> => new Promise((resolveReply, rejectReply) => {
      const payload = body === undefined ? undefined : JSON.stringify(body)
      const clientRequest = httpRequest({
        hostname: '127.0.0.1', port, path, method,
        headers: { ...(evaluation ? { 'X-Composer-Evaluation': '1' } : {}), Host: `127.0.0.1:${runtime.configuration.port}`, Connection: 'close', ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) },
      }, response => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          resolveReply({ hostKind: response.headers['x-composer-host-kind'], status: response.statusCode!, text, data: text ? JSON.parse(text) as Record<string, any> : {} })
        })
      })
      clientRequest.setTimeout(15_000, () => clientRequest.destroy(new Error('Test HTTP deadline exceeded.')))
      clientRequest.on('error', rejectReply)
      clientRequest.end(payload)
    })
    const generate = (evaluation = false) => send('/api/agent-host/generate', 'POST', { name: 'Invoice exceptions', domain: 'Finance', documents: [{ id: 'doc-1', title: 'Invoice exception SOP', kind: 'requirement', provenance: 'user', text: DOCUMENT }] }, evaluation)
    const agree = () => send('/api/agent-host/consent', 'POST', { accepted: true, acknowledgedDisclosure: true, disclosureVersion:2 })
    return { send, generate, agree, lines }
  }

  it('writes one line for the server that says which check failed, and gives the page only a fixed answer that names no check', async () => {
    // The model's answer is cut short: it starts like a blueprint with the id that it was given and then stops in the middle of a sentence of the document.
    const { generate, agree, lines } = await start(prompt => `{"id":"${/"(fresh-[^"]+)"/.exec(prompt)?.[1]}","name":"Invoice exceptions","nodes":[{"id":"step-1","label":"The AP clerk opens the invoice exception in Dynamics 365 Fin`)
    await agree()
    const reply = await generate()
    expect(reply.status).toBe(502)
    expect(reply.data.code).toBe('AGENT_HOST_OUTPUT_REJECTED')
    // The page is told that the blueprint was rejected, that nothing was saved and that trying again sends the documents again, and not why.
    expect(reply.data.error).toMatch(/^The Copilot host answered, but its blueprint was rejected and nothing was saved\..*Trying again sends your documents to GitHub Copilot again\./)
    expect(reply.text).not.toMatch(/output-truncated|characters of output|ends before its JSON|turn completed/i)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('Copilot host generation failed')
    expect(lines[0]).toContain('AGENT_HOST_OUTPUT_REJECTED, check output-truncated')
    expect(lines[0]).toContain('turn completed')
    expect(lines[0]).toContain('1 document(s)')
    expect(lines[0]).not.toContain('\n')
    // None of the document, and none of the model's answer, is in it.
    for (const passage of ['AP clerk', 'invoice exception', 'write-off', 'Dynamics 365']) expect(lines[0]).not.toContain(passage)
  })

  it('tells the page that the host stopped with an error, when it did, and writes only the kind of the error and the length of its message', async () => {
    const { generate, agree, lines } = await start(() => '{}', { errorType: 'rate_limit', message: 'Too many requests for the invoice exception SOP. Try again in a minute.' })
    await agree()
    const reply = await generate()
    expect(reply.status).toBe(502)
    expect(reply.data.code).toBe('AGENT_HOST_TURN_FAILED')
    expect(reply.hostKind).toBeUndefined()
    expect(reply.data.error).toMatch(/^The Copilot host stopped with an error before it finished the blueprint, and nothing was saved\./)
    expect(reply.text).not.toMatch(/rate|Too many|invoice/i)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('AGENT_HOST_TURN_FAILED, check turn-failed. The host ended the turn with outcome error, error kind rate-limit, and a message of 71 character(s) that is not kept.')
    expect(lines[0]).not.toMatch(/Too many|invoice/i)
  })

  it('returns only the bounded host category for an evaluation request', async () => {
    const { agree, generate } = await start(() => '{}', { errorType: 'rate_limit_sensitive', message: 'private data' })
    await agree()
    const reply = await generate(true)
    expect(reply.hostKind).toBe('rate-limit')
    expect(reply.text).not.toMatch(/private|sensitive|rate-limit/)
  })

  it('refuses legacy consent and requires the new disclosure before host access',async()=>{
    const {send,generate}=await start(()=>{throw Error('No host call expected')})
    const legacy=await send('/api/agent-host/consent','POST',{accepted:true,acknowledgedDisclosure:true})
    expect(legacy.status).toBe(400)
    expect((await generate()).status).toBe(409)
  })

  it('writes nothing when consent is declined, because nothing was sent', async () => {
    const { generate, lines } = await start(() => '{}')
    const reply = await generate()
    expect(reply).toMatchObject({ status: 409, data: { code: 'AGENT_HOST_CONSENT_REQUIRED' } })
    expect(lines).toEqual([])
  })
})
