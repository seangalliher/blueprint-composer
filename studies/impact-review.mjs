// Local facilitator tool for #25. Only consume the app's own two-round format.
import { open } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const headings =
  'Sequence,Round,Task,Assigned,Finished,Fallback,Seconds,Companies,Goal,Control,Monthly increase'
const sequences = 'ABCD'
const tasks = ['Agent', 'App']
const views = ['Flat', 'Layered']
function decode(text) {
  const [header, ...rows] = text.replace(/\r?\n$/, '').split(/\r?\n/)
  if (header !== headings || rows.length !== 2) throw Error('Expected one original two-round export.')
  const sequence = rows[0].split(',')[0]
  const order = sequences.indexOf(sequence)
  if (sequence.length !== 1 || order < 0) throw Error('Unknown sequence.')
  return rows.map((line, i) => {
    const [letter, round, task, assigned, finished, fallback, seconds, ...flags] = line.split(',')
    const switchable = assigned === 'Layered' && fallback === 'true'
    if (
      letter !== sequence ||
      round !== String(i + 1) ||
      task !== tasks[((order >> 1) + i) % 2] ||
      assigned !== views[(order + i) % 2] ||
      (!switchable && fallback !== 'false') ||
      finished !== (switchable ? 'Flat' : assigned) ||
      !/^(0|[1-9]\d{0,8})(\.\d)?$/.test(seconds) ||
      flags.length !== 4 ||
      flags.some((f) => !['0', '1'].includes(f))
    )
      throw Error('Invalid assignment, time or score.')
    return {
      sequence,
      task,
      assigned,
      switched: switchable,
      seconds: Number(seconds),
      scores: flags.map(Number),
    }
  })
}

function median(values) {
  if (!values.length) return null
  values.sort((a, b) => a - b)
  const center = Math.floor(values.length / 2)
  return values.length % 2 ? values[center] : Math.round((values[center - 1] + values[center]) * 50) / 100
}

function summarize(rows) {
  const correct = rows.filter((row) => row.scores.every(Boolean))
  return {
    rounds: rows.length,
    allCorrect: correct.length,
    missed: Object.fromEntries(
      ['companies', 'goal', 'control', 'cost'].map((field, i) => [
        field,
        rows.filter((row) => !row.scores[i]).length,
      ]),
    ),
    medianCorrectSeconds: median(correct.map((row) => row.seconds)),
  }
}

export function compare(exports) {
  if (!exports.length) throw Error('No rounds supplied.')
  const pairs = exports.map(decode)
  if (new Set(pairs.map((pair) => JSON.stringify(pair))).size !== pairs.length)
    throw Error('Identical records detected. Review originals before comparing.')
  const complete = pairs.filter((pair) => !pair.some((row) => row.switched))
  const counts = Object.fromEntries(
    [...sequences].map((letter) => [letter, complete.filter(([row]) => row.sequence === letter).length]),
  )
  const balanced = counts.A > 0 && new Set(Object.values(counts)).size === 1
  const byTask = (rows) =>
    tasks.flatMap((task) =>
      views.map((assigned) => ({
        task,
        assigned,
        ...summarize(rows.filter((row) => row.task === task && row.assigned === assigned)),
      })),
    )
  const switched = pairs.flat().filter((row) => row.switched)
  return {
    submittedPairs: pairs.length,
    completedPairs: complete.length,
    counts,
    balanced,
    completedByTask: byTask(complete.flat()),
    allByAssignment: byTask(pairs.flat()),
    switchedToFlat: tasks.map((task) => ({
      task,
      ...summarize(switched.filter((row) => row.task === task)),
    })),
  }
}

async function read(file) {
  const handle = await open(file, 'r')
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > 1024) throw Error()
    const buffer = Buffer.alloc(stat.size + 1)
    const { bytesRead } = await handle.read(buffer)
    if (bytesRead !== stat.size) throw Error()
    return buffer.toString('utf8', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const records = []
  for (const path of process.argv.slice(2)) {
    try {
      const text = await read(path)
      decode(text)
      records.push(text)
    } catch {
      console.error('Check export number ' + (records.length + 1) + '. Use an unchanged study CSV.')
      process.exitCode = 1
      break
    }
  }
  if (!process.exitCode) {
    try {
      console.log(JSON.stringify(compare(records), null, 2))
    } catch (error) {
      console.error(error.message)
      process.exitCode = 1
    }
  }
}
