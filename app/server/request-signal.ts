import type { Request, Response } from 'express'

/**
 * Runs a read or a request with a signal that ends when the page that asked has gone, so that a request nobody waits for does not hold the
 * connection, and one that is still waiting for its turn is not run later for a page that has given up. The signal ends a wait, and what has
 * started is not stopped by it.
 */
export async function whileConnected<Result>(request: Request, response: Response, run: (signal: AbortSignal) => Promise<Result>): Promise<Result> {
  const controller = new AbortController()
  const abort = () => { if (!response.writableEnded) controller.abort() }
  request.on('aborted', abort)
  response.on('close', abort)
  try {
    return await run(controller.signal)
  } finally {
    request.off('aborted', abort)
    response.off('close', abort)
  }
}
