import { describe, expect, it } from 'vitest'
import { PROVISIONING_DEADLINES_MS } from '../provisioning/budgets.js'
import { PAC_WAIT_MS } from '../provisioning/pac-provisioner.js'
import {
  BRIDGE_WAIT_MS, CONNECTION_CHANGE_DEADLINES_MS, DEADLINE_MARGIN_MS, DISCONNECT_WORK_MS, LIST_HOLD_MS, LOCK_WAIT_MAX_MS, SELECT_WORK_MS, SESSION_OPEN_TIMEOUT_MS, STARTUP_MS,
} from './budgets.js'

// The deadlines that the routes ask the server for are worked out from the waits that they make, and these tests write the sums out, so
// that a wait that is changed shows up here and the deadline that it feeds is changed with it. Every wait of the bridge is bounded, a wait
// for the connection is bounded by LOCK_WAIT_MAX_MS, and a look for the new environment is made once for the requests that ask for it.
describe('the waits of the connection to Copilot Studio and the deadlines that are worked out from them (#109)', () => {
  it('counts the start of a bridge that is not running, which is its connection and the first read of its tools', () => {
    expect(SESSION_OPEN_TIMEOUT_MS).toBe(30_000)
    expect(STARTUP_MS).toBe(BRIDGE_WAIT_MS.connect + BRIDGE_WAIT_MS.catalog)
    expect(STARTUP_MS).toBe(90_000)
  })

  it('holds the connection for a read of the environments for the start of the bridge, a read of who is signed in, the list, and a read again', () => {
    expect(LIST_HOLD_MS).toBe(STARTUP_MS + 15_000 + 60_000 + 15_000)
    expect(LIST_HOLD_MS).toBe(180_000)
  })

  it('takes a selection and a sign-out, once they have their turn, the start of the bridge and their own waits, with the refresh of the tool list', () => {
    expect(SELECT_WORK_MS).toBe(STARTUP_MS + 15_000 + 60_000 + 90_000 + 60_000 + 15_000)
    expect(SELECT_WORK_MS).toBe(330_000)
    expect(DISCONNECT_WORK_MS).toBe(STARTUP_MS + 30_000 + 60_000)
    expect(DISCONNECT_WORK_MS).toBe(180_000)
  })

  it('gives the routes that change the connection the longest wait for their turn, their work, what they read before they answer, and a margin', () => {
    expect(LOCK_WAIT_MAX_MS).toBe(60_000)
    expect(DEADLINE_MARGIN_MS).toBe(30_000)
    // A selection is followed by a read of who is signed in and by a refresh of the tool list, which tells whether the contract still holds.
    expect(CONNECTION_CHANGE_DEADLINES_MS.environment).toBe(LOCK_WAIT_MAX_MS + SELECT_WORK_MS + 15_000 + 60_000 + DEADLINE_MARGIN_MS)
    expect(CONNECTION_CHANGE_DEADLINES_MS.environment).toBe(495_000)
    expect(CONNECTION_CHANGE_DEADLINES_MS.disconnect).toBe(LOCK_WAIT_MAX_MS + DISCONNECT_WORK_MS + 15_000 + DEADLINE_MARGIN_MS)
    expect(CONNECTION_CHANGE_DEADLINES_MS.disconnect).toBe(285_000)
  })

  it('gives each route of the provisioning what it waits for: the connection, the read of the list with the start of the bridge, and the runs of the tool', () => {
    expect(PAC_WAIT_MS).toEqual({ read: 15_000, create: 180_000 })
    // The tool is read beside the read of who is signed in, which can start the bridge.
    expect(PROVISIONING_DEADLINES_MS.overview).toBe(STARTUP_MS + 15_000 + DEADLINE_MARGIN_MS)
    expect(PROVISIONING_DEADLINES_MS.overview).toBe(135_000)
    expect(PROVISIONING_DEADLINES_MS.plan).toBe(LOCK_WAIT_MAX_MS + LIST_HOLD_MS + DEADLINE_MARGIN_MS)
    expect(PROVISIONING_DEADLINES_MS.plan).toBe(270_000)
    // The list, the read of the tool, the tool's own read before the request, the request, and its read after it.
    expect(PROVISIONING_DEADLINES_MS.create).toBe(LOCK_WAIT_MAX_MS + LIST_HOLD_MS + 15_000 + 15_000 + 180_000 + 15_000 + DEADLINE_MARGIN_MS)
    expect(PROVISIONING_DEADLINES_MS.create).toBe(495_000)
    expect(PROVISIONING_DEADLINES_MS.operation).toBe(270_000)
  })

  it('gives every route that waits for the connection more than the wait for the connection and the work behind it', () => {
    for (const [route, deadline] of Object.entries({ ...PROVISIONING_DEADLINES_MS, ...CONNECTION_CHANGE_DEADLINES_MS })) {
      expect(deadline, route).toBeGreaterThan(15_000)
    }
    for (const route of ['plan', 'create', 'operation'] as const) expect(PROVISIONING_DEADLINES_MS[route], route).toBeGreaterThanOrEqual(LOCK_WAIT_MAX_MS + LIST_HOLD_MS)
    expect(CONNECTION_CHANGE_DEADLINES_MS.environment).toBeGreaterThanOrEqual(LOCK_WAIT_MAX_MS + SELECT_WORK_MS)
    expect(CONNECTION_CHANGE_DEADLINES_MS.disconnect).toBeGreaterThanOrEqual(LOCK_WAIT_MAX_MS + DISCONNECT_WORK_MS)
  })
})
