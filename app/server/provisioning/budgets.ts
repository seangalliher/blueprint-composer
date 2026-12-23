import { BRIDGE_WAIT_MS, DEADLINE_MARGIN_MS, LIST_HOLD_MS, LOCK_WAIT_MAX_MS, STARTUP_MS } from '../studio-mcp/budgets.js'
import { PAC_WAIT_MS } from './pac-provisioner.js'

/**
 * The deadlines that the routes of the environment provisioning ask the server for, worked out from the waits that they make, so that a
 * route cannot end a request that the waits behind it can still answer. Each is the longest wait for the connection (the bridge is
 * started by the first call that needs it, which is part of the hold of a read), then the work of the route and a margin.
 */
export const PROVISIONING_DEADLINES_MS = {
  /** The tool is read beside a read of who is signed in, which can start the bridge. */
  overview: Math.max(PAC_WAIT_MS.read, STARTUP_MS + BRIDGE_WAIT_MS.status) + DEADLINE_MARGIN_MS,
  /** The tool is read beside the list. */
  plan: LOCK_WAIT_MAX_MS + Math.max(LIST_HOLD_MS, PAC_WAIT_MS.read) + DEADLINE_MARGIN_MS,
  /** The list, a read of the tool, and then the tool's own read before the request, the request and its read after it. */
  create: LOCK_WAIT_MAX_MS + LIST_HOLD_MS + PAC_WAIT_MS.read + PAC_WAIT_MS.read + PAC_WAIT_MS.create + PAC_WAIT_MS.read + DEADLINE_MARGIN_MS,
  /** A look is one list, and a second request for the same look waits for it and does not make another. */
  operation: LOCK_WAIT_MAX_MS + LIST_HOLD_MS + DEADLINE_MARGIN_MS,
} as const
