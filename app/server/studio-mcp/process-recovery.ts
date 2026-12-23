import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { BlueprintStore } from '../store.js'
import { ApiError } from '../errors.js'
import { isDeepStrictEqual } from 'node:util'
import { previewGrouping, reviewGrouping } from './process-preview.js'

function digest(...parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}
function identity(input: unknown) {
  const { scope, draft } = previewGrouping(input)
  return {
    slot: digest('process', scope.environment.toLowerCase(), scope.processId),
    fingerprint: digest('plan', scope),
    draft,
  }
}

// The adapter must call this synchronously at the dispatch boundary. No Studio grant is issued here.
export function reviewForCreation(store: BlueprintStore, input: unknown, signInKey: string) {
  const review = reviewGrouping(input, signInKey)
  const { slot, fingerprint } = identity(input)
  return {
    id: review.id,
    preview: review.preview,
    reserve(answer: unknown, account: string, fresh: unknown) {
      const draft = review.confirm(answer, account, fresh)
      store.reserveGrouping(slot, digest('review', review.id), fingerprint)
      return draft
    },
  }
}

type Readback = { agentId: string; revision: unknown; definition: unknown; displayName: unknown }
export function recoverGrouping(
  store: BlueprintStore,
  input: unknown,
  account: string,
  readback?: Readback,
  confirm?: string,
) {
  const { slot, fingerprint, draft } = identity(input)
  const intent = store.groupingIntent(slot)
  const conflict = (): never => {
    throw new ApiError('VERSION_CONFLICT')
  }
  if (!intent) return confirm ? conflict() : undefined
  const sameScope = intent.scope === fingerprint
  const receipt =
    sameScope &&
    readback &&
    readback.displayName === draft.displayName &&
    typeof readback.revision === 'string' &&
    readback.revision.trim() &&
    readback.revision.length <= 500 &&
    isDeepStrictEqual(readback.definition, draft.definition)
      ? digest(
          'match',
          intent.operation,
          fingerprint,
          z.guid().parse(readback.agentId).toLowerCase(),
          readback.revision,
        )
      : undefined
  const challenge = receipt && !intent.receipt ? digest('confirm', receipt, account) : undefined
  if (confirm !== undefined) {
    if (!receipt || !challenge || confirm !== challenge) return conflict()
    store.resolveGrouping(slot, intent.operation, fingerprint, receipt)
    return { state: 'verified', sameScope: true, currentMatch: true }
  }
  if (intent.receipt) return { state: 'verified', sameScope, currentMatch: intent.receipt === receipt }
  return { state: 'pending', sameScope, ...(challenge ? { challenge } : {}) }
}
