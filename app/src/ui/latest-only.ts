/**
 * Loads that can overlap, where only the answer to the last one asked for is delivered. An older answer that arrives
 * late, or one that arrives after `cancel`, is dropped instead of replacing a newer state.
 */
export function latestOnly<Value>(deliver: (value: Value) => void) {
  let latest = 0
  return {
    async load(fetchValue: () => Promise<Value>): Promise<void> {
      latest += 1
      const ticket = latest
      const value = await fetchValue()
      if (ticket === latest) deliver(value)
    },
    /** Drops whatever is still in flight, for example when the view that asked has gone. */
    cancel(): void {
      latest += 1
    },
  }
}
