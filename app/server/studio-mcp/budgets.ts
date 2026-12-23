/**
 * How long each wait on the bridge is given at most, and what the deadlines of the routes that wait on them are worked out from. The
 * numbers are named in one place and the call sites use them, so a route cannot end a request before the waits that it makes can, and a
 * wait that is changed changes the deadlines that depend on it.
 */
export const BRIDGE_WAIT_MS = {
  /** The bridge process answers its first request. It is the session's `openTimeoutMs`. */
  connect: 30_000,
  /** The first read of the bridge's tools, which is made with the client library's own limit. */
  catalog: 60_000,
  status: 15_000,
  list: 60_000,
  select: 90_000,
  disconnect: 30_000,
  /** A later read of the bridge's tools, with the client library's own limit. */
  refreshTools: 60_000,
} as const

export const SESSION_OPEN_TIMEOUT_MS = BRIDGE_WAIT_MS.connect

/** A bridge that is not running is started by the first call that needs it. */
export const STARTUP_MS = BRIDGE_WAIT_MS.connect + BRIDGE_WAIT_MS.catalog

/** How long a request that needs the connection waits for its turn before it is refused as busy, so that nothing waits for an unbounded queue. */
export const LOCK_WAIT_MAX_MS = 60_000

/** The longest that a read of the environments holds the connection, counting a start of the bridge: a read of who is signed in, the list, and a read of who is signed in again. */
export const LIST_HOLD_MS = STARTUP_MS + BRIDGE_WAIT_MS.status + BRIDGE_WAIT_MS.list + BRIDGE_WAIT_MS.status

/** The longest that selecting an environment takes once it has its turn: a start of the bridge, a read of who is signed in, a list of its own, the selection, a refresh of the tool list and a read of who is signed in. */
export const SELECT_WORK_MS = STARTUP_MS + BRIDGE_WAIT_MS.status + BRIDGE_WAIT_MS.list + BRIDGE_WAIT_MS.select + BRIDGE_WAIT_MS.refreshTools + BRIDGE_WAIT_MS.status

/** The longest that signing out takes once it has its turn: a start of the bridge, the sign-out and a refresh of the tool list. */
export const DISCONNECT_WORK_MS = STARTUP_MS + BRIDGE_WAIT_MS.disconnect + BRIDGE_WAIT_MS.refreshTools

/** What a route adds for the pauses between waits, for writing its answer and for whatever this arithmetic does not name. */
export const DEADLINE_MARGIN_MS = 30_000

/**
 * The deadlines that the routes that change the connection ask the server for. Each is the longest wait for its turn, the work of the
 * route, and what the route reads before it answers (a read of who is signed in, and for a selection a refresh of the tool list that
 * tells whether the contract still holds), and a margin.
 */
export const CONNECTION_CHANGE_DEADLINES_MS = {
  environment: LOCK_WAIT_MAX_MS + SELECT_WORK_MS + BRIDGE_WAIT_MS.status + BRIDGE_WAIT_MS.refreshTools + DEADLINE_MARGIN_MS,
  disconnect: LOCK_WAIT_MAX_MS + DISCONNECT_WORK_MS + BRIDGE_WAIT_MS.status + DEADLINE_MARGIN_MS,
} as const
