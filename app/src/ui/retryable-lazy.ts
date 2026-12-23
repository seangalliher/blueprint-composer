import { createContext, createElement, lazy, useContext, type ComponentProps, type ComponentType, type LazyExoticComponent } from 'react'

/**
 * Carries the enclosing `LazyBoundary` instance + explicit retry attempt (`"${instanceId}:${attempt}"`).
 * Stays constant during React's automatic Suspense error-propagation re-render so a failed import
 * surfaces immediately to the ErrorBoundary instead of re-fetching in a loop; changes only on
 * explicit Retry or when a modal/boundary unmounts and remounts.
 */
export const LazyGenerationContext = createContext('default:0')

export function retryableLazy<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
): ComponentType<ComponentProps<T>> {
  let resolved = false
  let cached: { generation: string; target: LazyExoticComponent<T> } | undefined

  const getTarget = (generation: string): LazyExoticComponent<T> => {
    if (cached && (resolved || cached.generation === generation)) {
      return cached.target
    }
    const target = lazy(() => load().then(module => {
      resolved = true
      return module
    }))
    cached = { generation, target }
    return target
  }

  return function RetryableLazyComponent(props: ComponentProps<T>) {
    const generation = useContext(LazyGenerationContext)
    return createElement(getTarget(generation), props)
  }
}
