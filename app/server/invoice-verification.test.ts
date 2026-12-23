import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { createServer, request } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as domain from '../src/domain/index.js'
import { createApp } from './app.js'
import { BlueprintStore } from './store.js'
import * as policy from './reviewer-key.js'
import { checkInvoiceOutcomes, inspectionRequest } from './invoice-verification.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { initialProcessCatalog } from '../src/domain/process-catalog.js'
import { traceExample } from '../src/domain/invoice-trace.js'
import { exampleRates } from '../src/domain/invoice-cost.js'
import { measure, type Journal } from '../src/domain/improvements.js'

function fixture() {
  const b = getSeedBlueprints().find((b) => b.id === 'invoice-exception-triage')!
  const company = randomUUID()
  const url = 'https://copilotstudio.microsoft.com/environments/' + randomUUID() + '/flows/' + randomUUID()
  const p = {
    ...initialProcessCatalog([b])[0],
    workflows: [
      {
        name: 'Invoice',
        url,
        blueprintVersion: b.version,
        linkedAt: '2025-12-01T00:00:00Z',
        lifecycle: 'published' as const,
        verification: 'service-verified' as const,
        serviceRevision: 'rev1',
      },
    ],
  }
  const trace = traceExample(company, p, b)
  trace.source = 'observed'
  trace.deployment = url
  trace.revision = 'rev1'
  trace.records[2].correct = null
  const rates = exampleRates()
  const baseline = measure(trace, company, p, b, rates)
  const id = randomUUID()
  const journal: Journal = {
    history: [
      {
        id,
        company,
        process: p.id,
        revision: p.version,
        blueprint: b.id,
        before: b.version,
        after: b.version + 1,
        owner: 'Finance',
        recorded: baseline.recorded,
        action: { kind: 'Optimize', share: false, consent: true, trace, rates },
        baseline,
      },
    ],
    patterns: [],
  }
  const select = { reference: id, cohort: 'baseline' as const }
  return { journal, select, trace }
}
async function signedFixture() {
  const { journal, select, trace } = fixture()
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const read = async (id: string) =>
    id === trace.company ? publicKey.export({ type: 'spki', format: 'der' }).toString('base64') : undefined
  const scope = (await checkInvoiceOutcomes(journal, select))!.scope!
  const report = {
    purpose: 'composer.invoice-quality.v1',
    issuedAt: '2026-01-31T00:00:00Z',
    scope,
    verdicts: trace.records.map((r, i) => ({ case: r.case, correct: i === 3 ? null : i !== 4 })),
  }
  const signed = () => {
    const message = JSON.stringify(report)
    return inspectionRequest.parse({
      ...select,
      receipt: { message, signature: sign(null, Buffer.from(message), privateKey).toString('base64') },
    })
  }
  return { journal, select, trace, read, scope, report, signed }
}
it('reads only a single machine policy value with the expected format', async () => {
  const { read, trace } = await signedFixture()
  const publicKey = await read(trace.company)
  const value = '    Ed25519SPKI    REG_SZ    ' + publicKey + '\r\n'
  expect(
    policy.parseReviewPolicy('HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\BlueprintComposer\r\n' + value),
  ).toBe(publicKey)
  expect(policy.parseReviewPolicy(value + value)).toBeUndefined()
  expect(policy.parseReviewPolicy(value.replace('REG_SZ', 'REG_EXPAND_SZ'))).toBeUndefined()
  expect(await policy.installedReviewerKey('shared')).toBeUndefined()
})
it('checks the local API against a retained cohort and re-reads policy after key removal', async () => {
  const { journal, select, trace, read, signed, scope } = await signedFixture()
  const directory = mkdtempSync(join(tmpdir(), 'composer-verification-'))
  const runtime = createApp(domain, { dataDirectory: directory })
  const server = createServer(runtime.app)
  const journalRead = vi.spyOn(BlueprintStore.prototype, 'invoiceJournal').mockImplementation((id) => {
    if (id !== trace.process) throw Error('Wrong process')
    return journal
  })
  const keyRead = vi.spyOn(policy, 'installedReviewerKey').mockImplementation(read)
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('No test server')
    const post = (value: unknown) =>
      new Promise<{ status: number | undefined; body: unknown }>((resolve, reject) => {
        const req = request(
          {
            host: '127.0.0.1',
            port: address.port,
            method: 'POST',
            path: '/api/invoice-journal/' + trace.process + '/check',
            headers: {
              Host: '127.0.0.1:' + runtime.configuration.port,
              'Content-Type': 'application/json',
              Connection: 'close',
            },
          },
          (res) => {
            let raw = ''
            res.on('data', (chunk) => (raw += chunk))
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(raw) }))
          },
        )
        req.on('error', reject)
        req.end(JSON.stringify(value))
      })
    expect(await post(select)).toEqual({ status: 200, body: { scope } })
    expect(keyRead).not.toHaveBeenCalled()
    const input = signed()
    expect(await post(input)).toMatchObject({
      status: 200,
      body: { results: expect.arrayContaining([expect.objectContaining({ status: 'disputed' })]) },
    })
    expect(await post({ ...input, cohort: 'later' })).toMatchObject({ status: 400 })
    keyRead.mockResolvedValue(undefined)
    expect(await post(input)).toEqual({ status: 200, body: { unconfigured: true } })
    expect(keyRead).toHaveBeenCalledTimes(2)
  } finally {
    journalRead.mockRestore()
    keyRead.mockRestore()
    await new Promise<void>((done) => server.close(() => done()))
    await runtime.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
it('compares independent case decisions with the exact observed cohort without changing stored results', async () => {
  const { journal, scope, read, signed } = await signedFixture()
  const original = structuredClone(journal)
  expect(JSON.stringify(scope)).not.toMatch(/correct|credits|minutes|owner/)
  const response = await checkInvoiceOutcomes(journal, signed(), read)
  expect(response?.results?.map((r) => r.status)).toEqual([
    'matched',
    'disputed',
    'unreported',
    'missing',
    'disputed',
    'matched',
  ])
  expect(response?.results?.[4].verdict).toBe(false)
  expect(journal).toEqual(original)
})
it('requires an external trust anchor for every check and never accepts a client key or altered message', async () => {
  const { journal, signed, read } = await signedFixture()
  const input = signed()
  expect(inspectionRequest.safeParse({ ...input, publicKey: 'from client' }).success).toBe(false)
  expect(await checkInvoiceOutcomes(journal, input, async () => undefined)).toEqual({ unconfigured: true })
  const other = generateKeyPairSync('ed25519')
    .publicKey.export({ type: 'spki', format: 'der' })
    .toString('base64')
  expect(await checkInvoiceOutcomes(journal, input, async () => other)).toBeUndefined()
  input.receipt!.message = input.receipt!.message.replace('true', 'false')
  expect(await checkInvoiceOutcomes(journal, input, read)).toBeUndefined()
})
it('refuses mismatched signed scopes, timelines, duplicate and incomplete case sets and synthetic cohorts', async () => {
  const { journal, scope, read, report, signed, trace } = await signedFixture()
  const attempt = () => checkInvoiceOutcomes(journal, signed(), read)
  for (const key of ['company', 'process', 'blueprint', 'revision', 'deployment'] as const) {
    const was = scope[key]
    scope[key] += 'x'
    expect(await attempt()).toBeUndefined()
    scope[key] = was
  }
  for (const key of ['processVersion', 'version', 'population'] as const) {
    scope[key]++
    expect(await attempt()).toBeUndefined()
    scope[key]--
  }
  const events = scope.records[0].events
  events.reverse()
  expect(await attempt()).toBeUndefined()
  events.reverse()
  const last = report.verdicts.pop()!
  expect(await attempt()).toBeUndefined()
  report.verdicts.push(report.verdicts[0])
  expect(await attempt()).toBeUndefined()
  report.verdicts[report.verdicts.length - 1] = last
  for (const invalid of ['2025-01-01T00:00:00Z', '2099-01-01T00:00:00Z']) {
    report.issuedAt = invalid
    expect(await attempt()).toBeUndefined()
  }
  report.issuedAt = '2026-01-31T00:00:00Z'
  expect(await attempt()).toBeDefined()
  trace.source = 'synthetic'
  expect(await attempt()).toBeUndefined()
})
