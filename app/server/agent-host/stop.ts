import { constants } from 'node:os'

/** The ways a person or the system asks a process to end. SIGBREAK is what Windows sends for Ctrl+Break. */
export const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const
export type StopSignal = (typeof STOP_SIGNALS)[number]

/** Where requests to stop arrive. The process is one, and a test supplies its own. */
export type SignalSource = Pick<NodeJS.EventEmitter, 'on' | 'off'>

const numbers = constants.signals as Record<string, number | undefined>

/** The signals this platform has. Registering a name it does not have would be a plain event, which is harmless but pointless. */
export function availableStopSignals(): StopSignal[] {
  return STOP_SIGNALS.filter(name => numbers[name] !== undefined)
}

/** The exit status a shell reports for a process that was ended by this signal. */
export function stopExitCode(signal: StopSignal): number {
  return 128 + (numbers[signal] ?? 0)
}

export interface StopWatch {
  /** Aborted by the first request to stop. Its reason says why: a failure of the probe itself carries an `UnexpectedFailure`. */
  readonly signal: AbortSignal
  /** The first request that arrived, if any. */
  readonly stoppedBy: StopSignal | undefined
  /** Ends the work as a request to stop would, for a reason that is not a signal. Safe to call twice, and the first reason stays. */
  stop(reason?: unknown): void
  /** Stops listening, so Node.js handles requests to stop as it did before. Safe to call twice. */
  release(): void
}

/** The reason a stop carries when nobody asked for it, and the probe itself failed. */
export class UnexpectedFailure extends Error {
  constructor() {
    super('The probe hit an unexpected failure.')
    this.name = 'UnexpectedFailure'
  }
}

export function isUnexpectedFailure(reason: unknown): boolean {
  return reason instanceof UnexpectedFailure
}

/**
 * Turns a request to stop into an abort instead of an abrupt end. Installing a handler for a signal removes Node.js's
 * default of ending the process, so this must be held only while the work it guards can finish quickly, and released
 * as soon as that work is over.
 */
export function watchStop(source: SignalSource, onStop?: (signal: StopSignal) => void, names: readonly StopSignal[] = availableStopSignals()): StopWatch {
  const controller = new AbortController()
  let stoppedBy: StopSignal | undefined
  const installed: [StopSignal, () => void][] = []
  for (const name of names) {
    const handler = () => {
      const first = stoppedBy === undefined
      stoppedBy ??= name
      controller.abort()
      if (!first) return
      try {
        onStop?.(name)
      } catch {
        // A notice that cannot be shown must not stop the work from winding down.
      }
    }
    source.on(name, handler)
    installed.push([name, handler])
  }
  return {
    signal: controller.signal,
    get stoppedBy() {
      return stoppedBy
    },
    stop(reason) {
      controller.abort(reason)
    },
    release() {
      for (const [name, handler] of installed.splice(0)) source.off(name, handler)
    },
  }
}

/** What Node.js reports when code throws or rejects with nothing to catch it. Left alone, either ends the process on the spot. */
export const FATAL_EVENTS = ['uncaughtException', 'unhandledRejection'] as const
export type FatalEvent = (typeof FATAL_EVENTS)[number]

/**
 * Runs `onFatal` when code fails with nothing to catch it, in place of the process ending on the spot. It exists so that
 * work that must be undone, such as a credential lent to another program, still gets undone. It is not a way to carry on:
 * whoever installs it must wind down and end the process, and must release it as soon as nothing needs undoing.
 */
export function watchFatal(source: SignalSource, onFatal: (event: FatalEvent, error: unknown) => void): () => void {
  const installed: [FatalEvent, (error: unknown) => void][] = []
  for (const name of FATAL_EVENTS) {
    const handler = (error: unknown) => {
      try {
        onFatal(name, error)
      } catch {
        // Whatever went wrong while reporting must not add to what already went wrong.
      }
    }
    source.on(name, handler)
    installed.push([name, handler])
  }
  return () => {
    for (const [name, handler] of installed.splice(0)) source.off(name, handler)
  }
}
