import { createHash, createPublicKey, verify as cryptoVerify, type JsonWebKey, type KeyObject } from 'node:crypto'
import { z } from 'zod'
import { principalSchema, type Principal } from '../src/domain/governance.js'

const ALLOWED_ALGS = new Set(['RS256', 'ES256'] as const)
type AllowedAlg = 'RS256' | 'ES256'

const MAX_JWT_BYTES = 16_384
const MAX_CLOCK_SKEW_SECONDS = 60

export interface OidcJwk extends JsonWebKey {
  readonly kid: string
  readonly kty: string
  readonly use?: string
  readonly alg?: string
}

export interface OidcAuthConfig {
  readonly issuer: string
  readonly audience: string
  readonly tenantId?: string
  readonly jwks: readonly OidcJwk[]
  /** Server-side map from OIDC subject (`sub`) to authorized governance grants. Subjects absent here are denied. */
  readonly grantsBySubject: Readonly<Record<string, Principal['grants']>>
  readonly clockSkewSeconds?: number
}

const jwkSchema = z.object({
  kid: z.string().min(1).max(128).refine(value => value.trim().length > 0, 'kid must not be blank.'),
  kty: z.enum(['RSA', 'EC']),
  use: z.string().optional(),
  alg: z.string().optional(),
}).passthrough()

const issuerUrlSchema = z.string().url().max(300).refine(raw => {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === 'https:') return true
    return parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
  } catch {
    return false
  }
}, 'OIDC issuer must be an https:// URL (or http://127.0.0.1 / http://localhost for local testing).')

const oidcConfigSchema = z.strictObject({
  issuer: issuerUrlSchema,
  audience: z.string().trim().min(1).max(300),
  tenantId: z.string().trim().min(1).max(160).optional(),
  jwks: z.array(jwkSchema).min(1).max(32),
  grantsBySubject: z.record(
    z.string().min(1).max(255).refine(value => value.trim().length > 0, 'OIDC subject must not be blank.'),
    principalSchema.shape.grants,
  ),
  clockSkewSeconds: z.number().int().min(0).max(MAX_CLOCK_SKEW_SECONDS).optional(),
})

function decodeBase64Url(segment: string): Buffer | undefined {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return undefined
  const pad = (4 - (segment.length % 4)) % 4
  try {
    return Buffer.from(`${segment}${'='.repeat(pad)}`.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  } catch {
    return undefined
  }
}

function parseJsonObject(bytes: Buffer | undefined): Record<string, unknown> | undefined {
  if (!bytes || bytes.length === 0) return undefined
  try {
    const parsed: unknown = JSON.parse(bytes.toString('utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

function toPrincipalId(sub: string): string {
  if (/^[A-Za-z0-9._:-]+$/.test(sub) && sub.length <= 123) {
    return `oidc:${sub}`
  }
  const digest = createHash('sha256').update(sub, 'utf8').digest('hex').slice(0, 32)
  return `oidc:sha256:${digest}`
}

/**
 * Cryptographic OpenID Connect Bearer JWT authenticator (AD-0016, #28).
 * Verifies RS256/ES256 signatures against configured JWKS keys using Node.js native `node:crypto`
 * (zero external packages), checks iss/aud/tid/exp/nbf/iat, and resolves server-side governance grants.
 */
export class OidcAuthenticator {
  private readonly issuer: string
  private readonly audience: string
  private readonly tenantId?: string
  private readonly clockSkewSeconds: number
  private readonly keysByKid = new Map<string, { key: KeyObject; kty: 'RSA' | 'EC'; alg?: string }>()
  private readonly principalsBySub = new Map<string, Principal>()
  private readonly principalsById = new Map<string, Principal>()

  constructor(rawConfig: OidcAuthConfig) {
    const config = oidcConfigSchema.parse(rawConfig)
    this.issuer = config.issuer
    this.audience = config.audience
    this.tenantId = config.tenantId
    this.clockSkewSeconds = config.clockSkewSeconds ?? 30

    for (const jwk of config.jwks) {
      if (jwk.use && jwk.use !== 'sig') continue
      if (this.keysByKid.has(jwk.kid)) {
        throw new Error(`OIDC JWKS contains duplicate key id: ${jwk.kid}`)
      }
      if ('d' in jwk && jwk.d !== undefined) {
        throw new Error(`OIDC JWKS must contain public keys only (kid: ${jwk.kid}).`)
      }
      const key = createPublicKey({ key: jwk as JsonWebKey, format: 'jwk' })
      if (key.type !== 'public') {
        throw new Error(`OIDC JWKS key must be a public key (kid: ${jwk.kid}).`)
      }
      if (jwk.kty === 'EC' && key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
        throw new Error(`OIDC ES256 JWKS EC keys must use the P-256 curve (kid: ${jwk.kid}).`)
      }
      this.keysByKid.set(jwk.kid, { key, kty: jwk.kty, alg: jwk.alg })
    }
    if (this.keysByKid.size === 0) {
      throw new Error('OIDC JWKS configuration must include at least one signing key.')
    }

    for (const [sub, grants] of Object.entries(config.grantsBySubject)) {
      const principalId = toPrincipalId(sub)
      if (this.principalsById.has(principalId)) {
        throw new Error(`OIDC grants contain colliding principal identifier: ${principalId}`)
      }
      const principal = principalSchema.parse({
        id: principalId,
        kind: 'human',
        authentication: 'organization',
        grants,
      })
      this.principalsBySub.set(sub, principal)
      this.principalsById.set(principal.id, principal)
    }
  }

  /** Looks up a configured organizational principal by its verified `oidc:` principal ID. */
  lookupPrincipal(id: string): Principal | undefined {
    const found = this.principalsById.get(id)
    return found ? structuredClone(found) : undefined
  }

  /**
   * Verifies an HTTP `Authorization: Bearer <jwt>` header and returns the mapped `Principal`,
   * or `undefined` if missing, malformed, cryptographically invalid, expired, or ungranted.
   */
  authenticateAuthorizationHeader(header: string | undefined, nowMs: number = Date.now()): Principal | undefined {
    if (typeof header !== 'string') return undefined
    const match = header.match(/^Bearer\s+([^\s]+)$/i)
    if (!match?.[1]) return undefined
    return this.verifyBearerToken(match[1], nowMs)
  }

  verifyBearerToken(token: string, nowMs: number = Date.now()): Principal | undefined {
    if (typeof token !== 'string' || token.length === 0 || Buffer.byteLength(token, 'utf8') > MAX_JWT_BYTES) {
      return undefined
    }
    const parts = token.split('.')
    if (parts.length !== 3) return undefined
    const [headerSeg, payloadSeg, sigSeg] = parts as [string, string, string]

    const header = parseJsonObject(decodeBase64Url(headerSeg))
    const payload = parseJsonObject(decodeBase64Url(payloadSeg))
    const signature = decodeBase64Url(sigSeg)
    if (!header || !payload || !signature || signature.length === 0) return undefined

    // Reject unsupported critical extensions per RFC 7515 §4.1.11.
    if (header.crit !== undefined) return undefined

    // Enforce strict asymmetric algorithm allowlist (rejects `none`, `HS256`, etc.).
    const alg = typeof header.alg === 'string' && ALLOWED_ALGS.has(header.alg as AllowedAlg)
      ? (header.alg as AllowedAlg)
      : undefined
    const kid = typeof header.kid === 'string' ? header.kid : ''
    if (!alg || !kid) return undefined

    const entry = this.keysByKid.get(kid)
    if (!entry) return undefined
    if (entry.alg && entry.alg !== alg) return undefined
    if ((alg === 'RS256' && entry.kty !== 'RSA') || (alg === 'ES256' && entry.kty !== 'EC')) return undefined

    const signingInput = Buffer.from(`${headerSeg}.${payloadSeg}`, 'ascii')
    let signatureValid = false
    try {
      signatureValid = alg === 'ES256'
        ? cryptoVerify('sha256', signingInput, { key: entry.key, dsaEncoding: 'ieee-p1363' }, signature)
        : cryptoVerify('sha256', signingInput, entry.key, signature)
    } catch {
      return undefined
    }
    if (!signatureValid) return undefined

    // Validate standard OIDC claims (iss, aud, optional tid, exp, nbf, iat, sub).
    if (payload.iss !== this.issuer) return undefined
    const aud = payload.aud
    const audMatch = aud === this.audience
      || (Array.isArray(aud) && aud.length > 0 && aud.every(entry => typeof entry === 'string') && aud.includes(this.audience))
    if (!audMatch) return undefined
    if (this.tenantId !== undefined && payload.tid !== this.tenantId) return undefined

    const nowSec = Math.floor(nowMs / 1000)
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec - this.clockSkewSeconds) {
      return undefined
    }
    if (payload.nbf !== undefined && (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || payload.nbf > nowSec + this.clockSkewSeconds)) {
      return undefined
    }
    if (payload.iat !== undefined && (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat > nowSec + this.clockSkewSeconds)) {
      return undefined
    }

    const sub = typeof payload.sub === 'string' ? payload.sub : ''
    if (!sub) return undefined
    const principal = this.principalsBySub.get(sub)
    return principal ? structuredClone(principal) : undefined
  }
}

/**
 * Loads OIDC organizational authentication from environment variables when `PBC_OIDC_ISSUER` is set.
 * Returns `undefined` when unconfigured (preserving default local single-user loopback mode).
 */
export function loadOidcAuthenticatorFromEnv(env: NodeJS.ProcessEnv = process.env): OidcAuthenticator | undefined {
  const issuer = env.PBC_OIDC_ISSUER?.trim()
  if (!issuer) return undefined
  const audience = env.PBC_OIDC_AUDIENCE?.trim()
  const jwksRaw = env.PBC_OIDC_JWKS_JSON?.trim()
  const grantsRaw = env.PBC_OIDC_GRANTS_JSON?.trim()
  if (!audience || !jwksRaw || !grantsRaw) {
    throw new Error('OIDC configuration requires PBC_OIDC_ISSUER, PBC_OIDC_AUDIENCE, PBC_OIDC_JWKS_JSON, and PBC_OIDC_GRANTS_JSON.')
  }
  const jwksParsed = JSON.parse(jwksRaw) as unknown
  const jwks = Array.isArray(jwksParsed)
    ? jwksParsed
    : jwksParsed && typeof jwksParsed === 'object' && Array.isArray((jwksParsed as { keys?: unknown }).keys)
      ? (jwksParsed as { keys: unknown[] }).keys
      : undefined
  if (!jwks) throw new Error('PBC_OIDC_JWKS_JSON must be a JWK array or { "keys": [...] } object.')
  const grantsBySubject = JSON.parse(grantsRaw) as Record<string, Principal['grants']>
  return new OidcAuthenticator({
    issuer,
    audience,
    tenantId: env.PBC_OIDC_TENANT_ID?.trim() || undefined,
    jwks: jwks as OidcJwk[],
    grantsBySubject,
  })
}
