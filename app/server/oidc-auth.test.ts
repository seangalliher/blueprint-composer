import { generateKeyPairSync, sign as cryptoSign, type KeyObject } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { blueprintJsonSchema, validateBlueprint } from '../src/domain/blueprint.js'
import { initialProcessCatalog } from '../src/domain/process-catalog.js'
import { seedScenario } from '../src/domain/recovery.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { createApp } from './app.js'
import { loadOidcAuthenticatorFromEnv, OidcAuthenticator, type OidcJwk } from './oidc-auth.js'
import { LOCAL_WORKSPACE_ID } from './workspace-routes.js'

const domain = { getSeedBlueprints, seedScenario, blueprintJsonSchema, validateBlueprint }

function toBase64Url(input: Buffer | string): string {
  const bytes = typeof input === 'string' ? Buffer.from(input, 'utf8') : input
  return bytes.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function createSignedJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: KeyObject,
  alg: 'RS256' | 'ES256',
): string {
  const encodedHeader = toBase64Url(JSON.stringify(header))
  const encodedPayload = toBase64Url(JSON.stringify(payload))
  const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`, 'ascii')
  const signature = alg === 'ES256'
    ? cryptoSign('sha256', signingInput, { key: privateKey, dsaEncoding: 'ieee-p1363' })
    : cryptoSign('sha256', signingInput, privateKey)
  return `${encodedHeader}.${encodedPayload}.${toBase64Url(signature)}`
}

const rsaKeys = generateKeyPairSync('rsa', { modulusLength: 2048 })
const ecKeys = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const otherRsaKeys = generateKeyPairSync('rsa', { modulusLength: 2048 })

const rsaJwk: OidcJwk = { ...(rsaKeys.publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'rsa-key-1', kty: 'RSA', use: 'sig', alg: 'RS256' }
const ecJwk: OidcJwk = { ...(ecKeys.publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'ec-key-1', kty: 'EC', use: 'sig', alg: 'ES256' }

const ISSUER = 'https://login.microsoftonline.com/tenant-test/v2.0'
const AUDIENCE = 'api://process-blueprint-composer'
const TENANT_ID = 'tenant-test-guid'

const seedBlueprint = getSeedBlueprints()[0]!
const seedProcess = initialProcessCatalog([seedBlueprint])[0]!
const seedSourceIds = seedBlueprint.sources.map(source => source.id)

const aliceGrants = [{
  workspaceId: LOCAL_WORKSPACE_ID,
  processIds: [seedProcess.id],
  roles: ['reader' as const, 'steward' as const, 'process-reviewer' as const],
  sourceIds: seedSourceIds,
}]

const bobGrants = [{
  workspaceId: LOCAL_WORKSPACE_ID,
  processIds: [seedProcess.id],
  roles: ['reader' as const, 'process-reviewer' as const],
  sourceIds: seedSourceIds,
}]

const tempDirs: string[] = []
const closeables: Array<() => Promise<void>> = []

afterEach(async () => {
  while (closeables.length > 0) await closeables.pop()!()
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('OidcAuthenticator (AD-0016, #28)', () => {
  const authenticator = new OidcAuthenticator({
    issuer: ISSUER,
    audience: AUDIENCE,
    tenantId: TENANT_ID,
    jwks: [rsaJwk, ecJwk],
    grantsBySubject: {
      'alice-entra-01': aliceGrants,
      'bob@contoso.com': bobGrants,
    },
  })

  const nowMs = 1_800_000_000_000
  const nowSec = Math.floor(nowMs / 1000)

  it('verifies valid RS256 and ES256 Bearer tokens and maps verified organizational principals', () => {
    const rsaToken = createSignedJwt(
      { alg: 'RS256', typ: 'JWT', kid: 'rsa-key-1' },
      { iss: ISSUER, aud: AUDIENCE, tid: TENANT_ID, sub: 'alice-entra-01', iat: nowSec - 10, nbf: nowSec - 10, exp: nowSec + 600 },
      rsaKeys.privateKey,
      'RS256',
    )
    const alice = authenticator.authenticateAuthorizationHeader(`Bearer ${rsaToken}`, nowMs)
    expect(alice).toMatchObject({ id: 'oidc:alice-entra-01', kind: 'human', authentication: 'organization' })
    expect(authenticator.lookupPrincipal('oidc:alice-entra-01')).toEqual(alice)

    const ecToken = createSignedJwt(
      { alg: 'ES256', typ: 'JWT', kid: 'ec-key-1' },
      { iss: ISSUER, aud: ['other-aud', AUDIENCE], tid: TENANT_ID, sub: 'bob@contoso.com', iat: nowSec, exp: nowSec + 300 },
      ecKeys.privateKey,
      'ES256',
    )
    const bob = authenticator.authenticateAuthorizationHeader(`bearer ${ecToken}`, nowMs)
    expect(bob?.id).toMatch(/^oidc:sha256:[a-f0-9]{32}$/)
    expect(bob?.authentication).toBe('organization')
    expect(bob?.kind).toBe('human')
  })

  it('rejects alg=none, HS256, unknown kid, wrong key, tampered payload, wrong iss/aud/tid, expired/future tokens, and ungranted subjects', () => {
    const validClaims = { iss: ISSUER, aud: AUDIENCE, tid: TENANT_ID, sub: 'alice-entra-01', iat: nowSec - 5, exp: nowSec + 300 }

    // alg: none
    const noneToken = `${toBase64Url(JSON.stringify({ alg: 'none', kid: 'rsa-key-1' }))}.${toBase64Url(JSON.stringify(validClaims))}.`
    expect(authenticator.verifyBearerToken(noneToken, nowMs)).toBeUndefined()

    // alg: HS256
    const hsToken = `${toBase64Url(JSON.stringify({ alg: 'HS256', kid: 'rsa-key-1' }))}.${toBase64Url(JSON.stringify(validClaims))}.${toBase64Url('fakesig')}`
    expect(authenticator.verifyBearerToken(hsToken, nowMs)).toBeUndefined()

    // Unknown kid
    const unknownKid = createSignedJwt({ alg: 'RS256', kid: 'unknown-kid' }, validClaims, rsaKeys.privateKey, 'RS256')
    expect(authenticator.verifyBearerToken(unknownKid, nowMs)).toBeUndefined()

    // Signed with wrong private key
    const wrongKey = createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, validClaims, otherRsaKeys.privateKey, 'RS256')
    expect(authenticator.verifyBearerToken(wrongKey, nowMs)).toBeUndefined()

    // Tampered payload
    const legit = createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, validClaims, rsaKeys.privateKey, 'RS256')
    const [h, , s] = legit.split('.')
    const tampered = `${h}.${toBase64Url(JSON.stringify({ ...validClaims, sub: 'bob@contoso.com' }))}.${s}`
    expect(authenticator.verifyBearerToken(tampered, nowMs)).toBeUndefined()

    // Wrong issuer / audience / tenant
    expect(authenticator.verifyBearerToken(createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, { ...validClaims, iss: 'https://evil.example' }, rsaKeys.privateKey, 'RS256'), nowMs)).toBeUndefined()
    expect(authenticator.verifyBearerToken(createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, { ...validClaims, aud: 'wrong-aud' }, rsaKeys.privateKey, 'RS256'), nowMs)).toBeUndefined()
    expect(authenticator.verifyBearerToken(createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, { ...validClaims, tid: 'wrong-tenant' }, rsaKeys.privateKey, 'RS256'), nowMs)).toBeUndefined()

    // Expired / future nbf / future iat
    expect(authenticator.verifyBearerToken(createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, { ...validClaims, exp: nowSec - 120 }, rsaKeys.privateKey, 'RS256'), nowMs)).toBeUndefined()
    expect(authenticator.verifyBearerToken(createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, { ...validClaims, nbf: nowSec + 120 }, rsaKeys.privateKey, 'RS256'), nowMs)).toBeUndefined()
    expect(authenticator.verifyBearerToken(createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, { ...validClaims, iat: nowSec + 120 }, rsaKeys.privateKey, 'RS256'), nowMs)).toBeUndefined()

    // Valid signature & claims, but subject has no server-side governance grant (including whitespace-distinct subjects!)
    expect(authenticator.verifyBearerToken(createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, { ...validClaims, sub: 'ungranted-user' }, rsaKeys.privateKey, 'RS256'), nowMs)).toBeUndefined()
    expect(authenticator.verifyBearerToken(createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, { ...validClaims, sub: ' alice-entra-01' }, rsaKeys.privateKey, 'RS256'), nowMs)).toBeUndefined()
    expect(authenticator.verifyBearerToken(createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1' }, { ...validClaims, sub: 'alice-entra-01 ' }, rsaKeys.privateKey, 'RS256'), nowMs)).toBeUndefined()
    expect(authenticator.verifyBearerToken(createSignedJwt({ alg: 'RS256', kid: ' rsa-key-1 ' }, validClaims, rsaKeys.privateKey, 'RS256'), nowMs)).toBeUndefined()

    // Non-Bearer header
    expect(authenticator.authenticateAuthorizationHeader(`Basic ${legit}`, nowMs)).toBeUndefined()
    expect(authenticator.authenticateAuthorizationHeader(undefined, nowMs)).toBeUndefined()

    // Unsupported `crit` header (RFC 7515 §4.1.11)
    const withCrit = createSignedJwt({ alg: 'RS256', kid: 'rsa-key-1', crit: ['exp'] }, validClaims, rsaKeys.privateKey, 'RS256')
    expect(authenticator.verifyBearerToken(withCrit, nowMs)).toBeUndefined()
  })

  it('rejects insecure non-HTTPS issuers, private JWKs, duplicate kids, non-P-256 EC keys, and partial env configurations', () => {
    expect(() => new OidcAuthenticator({
      issuer: 'http://insecure.example.com',
      audience: AUDIENCE,
      jwks: [rsaJwk],
      grantsBySubject: { 'alice-entra-01': aliceGrants },
    })).toThrow()

    expect(() => new OidcAuthenticator({
      issuer: ISSUER,
      audience: AUDIENCE,
      jwks: [rsaJwk, rsaJwk],
      grantsBySubject: { 'alice-entra-01': aliceGrants },
    })).toThrow(/duplicate key id/)

    const privateEcJwk = { ...(ecKeys.privateKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'priv-ec', kty: 'EC' } as OidcJwk
    expect(() => new OidcAuthenticator({
      issuer: ISSUER,
      audience: AUDIENCE,
      jwks: [privateEcJwk],
      grantsBySubject: { 'alice-entra-01': aliceGrants },
    })).toThrow(/public keys only/)

    const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' })
    const p384Jwk = { ...(p384.publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'ec-384', kty: 'EC' } as OidcJwk
    expect(() => new OidcAuthenticator({
      issuer: ISSUER,
      audience: AUDIENCE,
      jwks: [p384Jwk],
      grantsBySubject: { 'alice-entra-01': aliceGrants },
    })).toThrow(/P-256/)

    expect(loadOidcAuthenticatorFromEnv({})).toBeUndefined()
    expect(() => loadOidcAuthenticatorFromEnv({ PBC_OIDC_ISSUER: ISSUER })).toThrow(/PBC_OIDC_AUDIENCE/)
  })
})

describe('Governed API routes with real OIDC authentication (no TEST_ONLY)', () => {
  async function startServer(env: NodeJS.ProcessEnv) {
    const dir = mkdtempSync(join(tmpdir(), 'pbc-oidc-'))
    tempDirs.push(dir)
    const runtime = createApp(domain, { dataDirectory: dir, env })
    const server: Server = await new Promise(resolve => {
      const listening = runtime.app.listen(0, '127.0.0.1', () => resolve(listening))
    })
    closeables.push(async () => {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await runtime.close()
    })
    const { port } = server.address() as AddressInfo
    const send = (path: string, options: { body?: unknown; token?: string } = {}) =>
      new Promise<{ status: number; data: Record<string, unknown> }>((resolve, reject) => {
        const payload = options.body === undefined ? undefined : JSON.stringify(options.body)
        const headers: Record<string, string> = {
          Host: `127.0.0.1:${runtime.configuration.port}`,
          Connection: 'close',
        }
        if (payload !== undefined) headers['content-type'] = 'application/json'
        if (options.token) headers.authorization = `Bearer ${options.token}`
        const req = httpRequest({
          hostname: '127.0.0.1',
          port,
          path,
          method: payload === undefined ? 'GET' : 'POST',
          headers,
        }, res => {
          const chunks: Buffer[] = []
          res.on('data', (chunk: Buffer) => chunks.push(chunk))
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8')
            resolve({ status: res.statusCode ?? 0, data: (text ? JSON.parse(text) : {}) as Record<string, unknown> })
          })
        })
        req.on('error', reject)
        if (payload !== undefined) req.write(payload)
        req.end()
      })
    return { send }
  }

  it('authenticates real OIDC humans on governed review & approval routes and enforces separation of duties without TEST_ONLY', async () => {
    const { send } = await startServer({
      PBC_OIDC_ISSUER: ISSUER,
      PBC_OIDC_AUDIENCE: AUDIENCE,
      PBC_OIDC_TENANT_ID: TENANT_ID,
      PBC_OIDC_JWKS_JSON: JSON.stringify({ keys: [rsaJwk, ecJwk] }),
      PBC_OIDC_GRANTS_JSON: JSON.stringify({
        'alice-entra-01': aliceGrants,
        'bob-entra-02': bobGrants,
      }),
    })

    const nowSec = Math.floor(Date.now() / 1000)
    const aliceToken = createSignedJwt(
      { alg: 'RS256', typ: 'JWT', kid: 'rsa-key-1' },
      { iss: ISSUER, aud: AUDIENCE, tid: TENANT_ID, sub: 'alice-entra-01', iat: nowSec - 5, exp: nowSec + 600 },
      rsaKeys.privateKey,
      'RS256',
    )
    const bobToken = createSignedJwt(
      { alg: 'ES256', typ: 'JWT', kid: 'ec-key-1' },
      { iss: ISSUER, aud: AUDIENCE, tid: TENANT_ID, sub: 'bob-entra-02', iat: nowSec - 5, exp: nowSec + 600 },
      ecKeys.privateKey,
      'ES256',
    )

    // Unauthenticated governance is denied by default
    const anonStatus = await send('/api/governance/status')
    expect(anonStatus.status).toBe(200)
    expect(anonStatus.data).toMatchObject({
      mode: 'production',
      authenticated: false,
      organizationAuthentication: 'oidc',
      writes: 'denied-by-default',
      liveAdapters: false,
    })
    const anonInspect = await send(`/api/processes/${seedProcess.id}/governance`)
    expect(anonInspect.status).toBe(401)
    expect(anonInspect.data.code).toBe('AUTHENTICATION_REQUIRED')

    // Alice authenticates with her RS256 OIDC Bearer token
    const aliceStatus = await send('/api/governance/status', { token: aliceToken })
    expect(aliceStatus.status).toBe(200)
    expect(aliceStatus.data).toMatchObject({
      mode: 'production',
      status: 'available',
      authenticated: true,
      organizationAuthentication: 'oidc',
      principalId: 'oidc:alice-entra-01',
      writes: 'oidc-governed',
      liveAdapters: false,
    })

    const inspected = await send(`/api/processes/${seedProcess.id}/governance`, { token: aliceToken })
    expect(inspected.status).toBe(200)

    const expiresAt = new Date(Date.now() + 3_600_000).toISOString()
    const commandBase = {
      workspaceId: LOCAL_WORKSPACE_ID,
      processId: seedProcess.id,
      expectedRevision: inspected.data.revision,
      correlationId: 'oidc-correlation-1',
    }
    const reviewTask = await send('/api/governance/reviews', {
      token: aliceToken,
      body: {
        ...commandBase,
        idempotencyKey: 'oidc-review-req-1',
        scope: 'process-acceptance',
        reason: 'Requesting peer review of BPC blueprint',
        expiresAt,
      },
    })
    expect(reviewTask.status).toBe(200)
    expect(reviewTask.data).toMatchObject({
      status: 'pending',
      requestedBy: { id: 'oidc:alice-entra-01', kind: 'human', authentication: 'organization' },
    })

    // Alice cannot approve her own review (separation of duties on real OIDC identities)
    const selfDecision = await send('/api/governance/decisions', {
      token: aliceToken,
      body: {
        ...commandBase,
        idempotencyKey: 'oidc-self-decision',
        reviewId: reviewTask.data.id,
        subjectHash: reviewTask.data.subjectHash,
        scope: reviewTask.data.scope,
        outcome: 'approved',
        reason: 'Attempting self-approval',
        expiresAt,
      },
    })
    expect(selfDecision.status).toBe(403)
    expect(selfDecision.data.code).toBe('SELF_REVIEW')

    // Non-governance routes still reject Authorization headers
    const nonGovWithAuth = await send('/api/process-catalog', { token: aliceToken })
    expect(nonGovWithAuth.status).toBe(400)
    expect(nonGovWithAuth.data.code).toBe('AUTH_HEADER_REJECTED')

    // Bob authenticates with his ES256 OIDC Bearer token and approves Alice's review
    const peerDecision = await send('/api/governance/decisions', {
      token: bobToken,
      body: {
        ...commandBase,
        idempotencyKey: 'oidc-peer-decision',
        reviewId: reviewTask.data.id,
        subjectHash: reviewTask.data.subjectHash,
        scope: reviewTask.data.scope,
        outcome: 'approved',
        reason: 'Verified against Dynamics 365 SOP evidence',
        expiresAt,
      },
    })
    expect(peerDecision.status).toBe(200)
    expect(peerDecision.data).toMatchObject({
      outcome: 'approved',
      reviewer: { id: 'oidc:bob-entra-02', kind: 'human', authentication: 'organization' },
    })
  })

  it('preserves local single-user loopback authoring when OIDC is unconfigured while keeping governance denied by default', async () => {
    const { send } = await startServer({})

    const catalog = await send('/api/process-catalog')
    expect(catalog.status).toBe(200)

    const status = await send('/api/governance/status')
    expect(status.status).toBe(200)
    expect(status.data).toMatchObject({
      mode: 'isolated-local',
      authenticated: false,
      organizationAuthentication: 'unconfigured',
      writes: 'denied-by-default',
    })

    const governance = await send(`/api/processes/${seedProcess.id}/governance`)
    expect(governance.status).toBe(401)
    expect(governance.data.code).toBe('AUTHENTICATION_REQUIRED')
  })
})
