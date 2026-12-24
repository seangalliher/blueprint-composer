import type { Blueprint } from '../src/domain/contracts.js'
import { reviewAgentGuidance } from '../src/domain/review-agents.js'
import { invoicePolicy } from '../src/domain/invoice-price.js'
import { ApiError, DetailedApiError } from './errors.js'

/** What a draft plan that could not be built answers. The number of agent steps has an answer of its own, because it is what a person can fix in the blueprint. */
export function draftPlanFailure(blueprint: Blueprint, sourceId?: string): ApiError {
  if (sourceId && invoicePolicy(sourceId) !== undefined)
    return new DetailedApiError('INVALID_STUDIO_DRAFT',
      'Use Studio MCP with the adopted invoice process name and original steps. Check the source revision and restore the reviewed design before retrying.')
  return new ApiError(reviewAgentGuidance(blueprint).usable ? 'INVALID_STUDIO_DRAFT' : 'STUDIO_DRAFT_AGENT_STEPS')
}
