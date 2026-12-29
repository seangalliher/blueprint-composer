export const sequences = ['A', 'B', 'C', 'D']
export const tasks = ['North', 'East']
export const views = ['2D', '3D']
export const paths = ['Pointer', 'Keyboard', 'Screen reader', 'Other']
export const topics = ['Shortage', 'Authority', 'Objective', 'Measurement']
export const exits = ['None', 'Preferred 2D', 'Graphics unavailable', 'Reduced motion', 'Small screen']
export const comfort = ['Comfortable', 'Neutral', 'Uncomfortable', 'Skip']
export const again = ['Yes', 'No', 'Unsure', 'Skip']
export const schema = 'composer.tour.trial.v1'
export function assignment(sequence, i) {
  const n = sequences.indexOf(sequence)
  if (n < 0 || ![0, 1].includes(i)) throw Error('Unknown assignment')
  return { view: views[(n + i) % 2], task: tasks[((n >> 1) + i) % 2] }
}
const flag = (v) => typeof v === 'boolean'
const seconds = (v) => Number.isInteger(v) && v >= 0 && v <= 86400
function keys(o, list) {
  const fields = list.split(' ')
  return o && Object.keys(o).length === fields.length && fields.every((key) => Object.hasOwn(o, key))
}
export function decode(o) {
  if (
    !keys(o, 'schema sequence path rounds') ||
    o.schema !== schema ||
    !sequences.includes(o.sequence) ||
    !paths.includes(o.path) ||
    !Array.isArray(o.rounds) ||
    o.rounds.length !== 2
  )
    throw Error('Choose unedited two-round tour exports.')
  o.rounds.forEach((r, i) => {
    const { task, view } = assignment(o.sequence, i)
    if (
      !keys(r, 'task view fallback seconds handoff scores hint interrupted stopped comfort again') ||
      r.task !== task ||
      r.view !== view ||
      !exits.includes(r.fallback) ||
      (view === '2D' && r.fallback !== 'None') ||
      !seconds(r.seconds) ||
      !(r.handoff === null || (seconds(r.handoff) && r.handoff <= r.seconds)) ||
      !flag(r.stopped) ||
      !flag(r.interrupted) ||
      !flag(r.hint) ||
      !Array.isArray(r.scores) ||
      r.scores.length !== 4 ||
      !r.scores.every(flag) ||
      (r.stopped && r.scores.some(Boolean)) ||
      !comfort.includes(r.comfort) ||
      !again.includes(r.again)
    )
      throw Error('Invalid timing, view assignment or score.')
  })
  return o
}
function median(numbers) {
  if (!numbers.length) return null
  const n = numbers.sort((a, b) => a - b)
  return (n[Math.floor((n.length - 1) / 2)] + n[Math.floor(n.length / 2)]) / 2
}
function tally(rows) {
  const right = rows.filter((r) => !r.stopped && r.scores.every(Boolean))
  return {
    rounds: rows.length,
    correct: right.length,
    stopped: rows.filter((r) => r.stopped).length,
    misses: topics.map((_, i) => rows.filter((r) => !r.stopped && !r.scores[i]).length),
    seconds: median(right.map((r) => r.seconds)),
    handoff: median(right.flatMap((r) => (r.handoff === null ? [] : [r.handoff]))),
    hints: rows.filter((r) => r.hint).length,
    interruptions: rows.filter((r) => r.interrupted).length,
    fallbacks: rows.filter((r) => r.fallback !== 'None').length,
    comfort: comfort.map((c) => rows.filter((r) => r.comfort === c).length),
    again: again.map((c) => rows.filter((r) => r.again === c).length),
  }
}
export function report(files) {
  if (!files.length) throw Error('Select one or more two-round exports.')
  const pairs = files.map(decode)
  const signature = (p) => JSON.stringify(p, Object.keys({ ...p, ...p.rounds[0] }).sort())
  if (new Set(pairs.map(signature)).size !== pairs.length)
    throw Error('Identical sessions found. Review the originals.')
  const unaided = (r) => !r.hint && !r.interrupted && r.fallback === 'None'
  const usable = pairs.filter((p) => p.rounds.every(unaided))
  const sequenceCounts = (rows) => sequences.map((s) => rows.filter((p) => p.sequence === s).length)
  const balanced = (values) => values[0] > 0 && new Set(values).size === 1
  const counts = sequenceCounts(usable)
  const group = (ps) => views.map((view) => tally(ps.flatMap((p) => p.rounds.filter((r) => r.view === view))))
  const paired = usable.map((p) => views.map((view) => p.rounds.find((r) => r.view === view)))
  // Keep first exposure independent of help or fallback in the second round.
  const first = pairs.filter((p) => unaided(p.rounds[0]))
  const correct = usable.filter((p) => p.rounds.every((r) => !r.stopped && r.scores.every(Boolean)))
  const difference = ({rounds:[a,b]}) => a.view === '2D' ? b.seconds - a.seconds : a.seconds - b.seconds
  const timed = sequenceCounts(correct)
  const byFirst = views.map(view => median(correct.filter(p => p.rounds[0].view === view).map(difference)))
  const clean = usable.flatMap((p) => p.rounds)
  return {
    bothCorrect: correct.length,
    pairedDelta: median(correct.map(difference)),
    first: views.map(view => tally(first.map(p => p.rounds[0]).filter(r => r.view === view))),
    firstCounts: sequenceCounts(first),
    timing: {
      counts: timed, balanced: balanced(timed), byFirst,
      reversal: byFirst.every(v => v !== null) && byFirst[0] * byFirst[1] < 0,
    },
    newAuthorityErrors: paired.filter(
      ([flat, spatial]) => flat.scores[1] && !spatial.stopped && !spatial.scores[1],
    ).length,
    total: pairs.length,
    usable: usable.length,
    counts,
    balanced: balanced(counts),
    assigned: group(pairs),
    comparison: group(usable),
    tasks: tasks.map((task) =>
      views.map((view) => tally(clean.filter((r) => r.task === task && r.view === view))),
    ),
    access: paths.map((path) => group(pairs.filter((p) => p.path === path))),
    fallbackReasons: exits
      .slice(1)
      .map((f) => pairs.filter((p) => p.rounds.some((r) => r.fallback === f)).length),
  }
}
