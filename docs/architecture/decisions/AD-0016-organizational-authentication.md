---
title: AD-0016 Organizational Authentication for Governed APIs
description: OpenID Connect Bearer JWT verification against organizational JWKS while preserving local single-user loopback mode.
status: Accepted
ms.date: 2026-12-14
---

# AD-0016: Organizational Authentication for Governed APIs

- Status: Accepted
- Priority: P1
- Human decision owner: Sean Galliher (@seangalliher)
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob a262ec57db8f620ae89875507d756ac64ca9c264
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: External actions are disabled under organizational sign-in. This limit covers the first slice, not the direction in AD-0124.
- Delivery status: In progress (first OIDC/JWKS governance slice implemented)
- Dependencies: AD-0003 human authority and review; AD-0015 service-first hosting

## Context

Process Blueprint Composer runs on a loopback address (`127.0.0.1`) for a single
person without sign-in. Local blueprint authoring, catalog browsing, and
Copilot Studio MCP connection work well in single-user mode, but governed
lifecycle operations (review tasks, human approvals, delegations, and protected
evidence ingestion) require attributable human identities so separation of
duties and audit receipts cannot be forged. Previously, governance routes only
accepted `TEST_ONLY` `isolated-local` identities under `NODE_ENV=test` and
denied every production request.

## Decision

1. **Authenticate organizational users with OpenID Connect (OIDC) Bearer JWTs
   verified against organizational JWKS (`app/server/oidc-auth.ts`).**
   - Supported asymmetric signature algorithms: **`RS256` and `ES256` (P-256)
     only** (implemented with Node.js built-in `node:crypto`, adding zero
     external dependencies). Symmetric algorithms (`HS256`), `alg: "none"`,
     unsupported `crit` headers, private JWKs, and duplicate `kid` entries are
     unconditionally refused.
   - Every token must carry a matching `kid` in the configured JWKS keyset, a
     valid cryptographic signature, exact `iss` (`PBC_OIDC_ISSUER`), exact
     `aud` (`PBC_OIDC_AUDIENCE`), optional exact `tid` (`PBC_OIDC_TENANT_ID`),
     non-expired `exp`, and valid `nbf`/`iat` within bounded clock skew (at
     most 60 seconds).
   - Verified subjects map to server-configured workspace/process/source role
     grants (`PBC_OIDC_GRANTS_JSON`) producing a `Principal` with
     `authentication: 'organization'`, `kind: 'human'`, and immutable ID
     `oidc:<sub-or-sha256-digest>`. Self-asserted token claims without a
     matching server-side grant are denied by default.
2. **Preserve local single-user loopback mode unchanged.**
   - When `PBC_OIDC_ISSUER` is not configured, local loopback authoring routes
     (`/api/process-catalog`, `/api/blueprints`, `/api/studio/*`, `/api/mcp`)
     continue working for one person on `127.0.0.1` without sign-in.
   - Governed routes remain **denied by default (`401 AUTHENTICATION_REQUIRED`)**
     whenever OIDC is unconfigured or when a request lacks a valid Bearer JWT.
3. **Never substitute `TEST_ONLY` or loopback defaults in production.**
   - `GovernanceService` in `mode: 'production'` accepts strictly
     `authentication === 'organization'` principals and keeps live external
     action execution disabled (`ADAPTER_UNAVAILABLE`). Every human review
     decision and approval receipt is attributed to the verified `oidc:` actor.

## First Implementation Slice

- `app/server/oidc-auth.ts`: zero-dependency `RS256`/`ES256` OIDC JWT & JWKS
  verifier, environment configuration loader (`PBC_OIDC_*`), and server-side
  principal-grant resolver.
- `app/server/governance.ts`, `app/server/workspace-routes.ts`, and
  `app/server/app.ts`: `production` governance mode accepting verified
  `'organization'` Bearer tokens on governance routes without `TEST_ONLY`,
  while still rejecting `Authorization` headers on non-governance routes and
  when OIDC is unconfigured.

## Validation

- `app/server/oidc-auth.test.ts`: verifies real ephemeral `RS256` and `ES256`
  (P-256) JWT signatures, rejects `alg: none`, `HS256`, `crit` headers,
  private/mismatched JWKs, duplicate `kid`, wrong `iss`/`aud`/`tid`, expired
  and future tokens, and ungranted subjects; exercises end-to-end HTTP
  governed review request, self-review denial (`403 SELF_REVIEW`), and peer
  approval attributed to distinct `oidc:` human principals without `TEST_ONLY`.
- `app/server/delivery.test.ts`, `app/server/workspace-routes.test.ts`, and
  `app/server/governance.test.ts`: confirm ADR register compliance and zero
  regression to single-user loopback mode and isolated governance fixtures.

## Follow-on Work

- Live remote JWKS HTTPS refresh with key-rotation caching and interactive
  browser OIDC authorization-code + PKCE sign-in flow for multi-user hosted
  deployments.
