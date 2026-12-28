import type { Blueprint } from './contracts'
import { replayRoles } from './invoice-redesign'
import { replay } from './invoice-replay'

type Delivery = { id: string; line: string; units: number; status: 'confirmed' | 'slip' | 'reversed' }

const monday: Delivery = { id: 'M', line: 'A', units: 8, status: 'confirmed' }
const tuesday: Delivery = { id: 'T', line: 'A', units: 2, status: 'confirmed' }

// One fictional purchase line. Never derive these examples from a customer's journal.
export function receiptRehearsal(base: Blueprint) {
  const roles = replayRoles(base)
  if (!roles) throw Error('Expected public invoice design')
  const { approval, stop, draft } = roles
  const ordered = 10
  function compare(name: string, second: Delivery, reject = false) {
    const rows = [monday, second]
    const valid = rows.every(row => row.status === 'confirmed' && row.line === 'A') &&
      new Set(rows.map(row => row.id)).size === rows.length
    const total = valid ? rows.reduce((sum, row) => sum + row.units, 0) : null
    const scenario = total === null ? 'Missing evidence' : total !== ordered ? 'Short receipt'
      : reject ? 'Rejected' : 'Matched'
    const frames = replay(base, 'Prevention', scenario, undefined, undefined, { ordered, received: total ?? 0 })
    const reviewed = frames.some(f => f.id === approval.id)
    const last = frames.at(-1)?.id
    const complete = total === ordered
    if (reviewed !== complete || last !== (complete && !reject ? draft.id : stop.id) ||
        frames.some(f => f.id === draft.id) !== (complete && !reject))
      throw Error('Unexpected receipt review route')
    const route = !reviewed ? 'Receiving holds the case. No draft.'
      : reject ? 'Accounts payable rejects. No draft.' : 'Accounts payable approves a draft only.'
    const finding = total === null ? 'Verify the receipt records manually.'
      : total === ordered ? total + ' confirmed. No shortage.' : total + ' confirmed. Short by ' + (ordered - total) + '.'
    return { name, finding, route, total, reviewed }
  }
  return {
    first: 'Monday alone shows ' + monday.units + ' of ' + ordered + ' units, a shortage of ' + (ordered - monday.units) + '.',
    trials: [
      compare('Tuesday confirms 2 more units', tuesday),
      compare('Tuesday confirms 2, reviewer rejects', tuesday, true),
      compare('Tuesday confirms only 1', { ...tuesday, units: 1 }),
      compare('Tuesday has a delivery slip only', { ...tuesday, status: 'slip' }),
      compare('Tuesday repeats Monday’s receipt ID', { ...tuesday, id: monday.id }),
      compare('Tuesday’s receipt was reversed', { ...tuesday, status: 'reversed' }),
      compare('Tuesday’s 2 units belong to another line', { ...tuesday, line: 'B' }),
    ],
  }
}
