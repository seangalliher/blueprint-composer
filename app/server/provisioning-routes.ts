import type { Express } from 'express'
import { ApiError } from './errors.js'
import { PROVISIONING_DEADLINES_MS } from './provisioning/budgets.js'
import type { ProvisioningService } from './provisioning/service.js'
import { whileConnected } from './request-signal.js'

/**
 * The routes that review a plan to create an environment and confirm it. They read the sign-in of the tool that creates environments,
 * list environments and send one request to create, and nothing else. They are on the local API, so they share its Host, Origin and
 * content-type checks.
 */
export function registerProvisioningRoutes(app: Express, service: ProvisioningService): void {
  // The server ends a request after 15 seconds unless a route says how long it needs. Each of these reads from the tool and from Copilot
  // Studio, and the time that each is given is worked out from those waits (provisioning/budgets.ts).
  app.get('/api/studio/provisioning', async (request, response) => {
    request.socket.setTimeout(PROVISIONING_DEADLINES_MS.overview)
    response.json(await whileConnected(request, response, signal => service.overview(signal)))
  })

  app.post('/api/studio/provisioning/plan', async (request, response) => {
    request.socket.setTimeout(PROVISIONING_DEADLINES_MS.plan)
    response.json(await whileConnected(request, response, signal => service.plan(request.body, signal)))
  })

  app.post('/api/studio/provisioning/create', async (request, response) => {
    request.socket.setTimeout(PROVISIONING_DEADLINES_MS.create)
    // A page that has gone before the confirmation is spent ends the request and nothing is sent. Once it is spent the answer is not
    // abandoned, because the request is sent and what became of it is kept.
    response.status(202).json(await whileConnected(request, response, signal => service.create(request.body, signal)))
  })

  app.get('/api/studio/provisioning/operations/:id', async (request, response) => {
    request.socket.setTimeout(PROVISIONING_DEADLINES_MS.operation)
    response.json(await whileConnected(request, response, signal => service.operation(String(request.params.id), signal)))
  })

  // It reads nothing from the tool or from Copilot Studio, so it keeps the server's default.
  app.post('/api/studio/provisioning/operations/:id/stop', (request, response) => {
    const body: unknown = request.body
    if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).length > 0) throw new ApiError('INVALID_PROVISIONING_REQUEST')
    response.json(service.stopWaiting(String(request.params.id)))
  })
}
