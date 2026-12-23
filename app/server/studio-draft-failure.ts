import type { Blueprint } from '../src/domain/contracts.js'
import { reviewAgentGuidance } from '../src/domain/review-agents.js'
import { ApiError } from './errors.js'

/** What a draft plan that could not be built answers. The number of agent steps has an answer of its own, because it is what a person can fix in the blueprint. */
export function draftPlanFailure(blueprint: Blueprint): ApiError {
  return new ApiError(reviewAgentGuidance(blueprint).usable ? 'INVALID_STUDIO_DRAFT' : 'STUDIO_DRAFT_AGENT_STEPS')
}
