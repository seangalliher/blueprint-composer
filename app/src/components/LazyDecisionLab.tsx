import type { DecisionLabViewProps } from './DecisionLabView'
import { LazyBoundary } from './LazyBoundary'
import { retryableLazy } from '../ui/retryable-lazy'

const DecisionLabView = retryableLazy(() => import('./DecisionLabView').then(module => ({ default: module.DecisionLabView })))

export function LazyDecisionLab(props: DecisionLabViewProps) {
  return (
    <LazyBoundary label="Decision Lab">
      <DecisionLabView {...props} />
    </LazyBoundary>
  )
}
