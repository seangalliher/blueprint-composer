// Public sample stories only. No HTML, paths, URLs, evidence or executable actions.
const id = /^[a-zA-Z0-9_-]{1,100}$/
const digest = /^sha256:[a-f0-9]{64}$/
const license = ['CC0-1.0', 'CC-BY-4.0']
function check(ok, message = 'Invalid story field') {
  if (!ok) throw Error(message)
}
function shape(value, keys) {
  check(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).every((k) => keys.includes(k)),
    'Unexpected story content',
  )
}
function prose(s) {
  check(
    typeof s === 'string' &&
      s.length <= 500 &&
      s.trim() &&
      !/[<>@\\\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|:\/\/|www\.|data:|javascript:/i.test(s),
    'Use plain public text only',
  )
}
function credits(item) {
  prose(item.author)
  check(license.includes(item.license), 'Include a supported content license')
}
export function readStory(raw, model) {
  check(typeof raw === 'string' && raw.length <= 65536, 'Story exceeds 64 KiB')
  let doc
  try {
    doc = JSON.parse(raw)
  } catch {
    throw Error('Unreadable story JSON')
  }
  shape(doc, [
    'format',
    'source',
    'revision',
    'process',
    'digest',
    'title',
    'language',
    'author',
    'license',
    'stops',
  ])
  check(doc.format === 'composer.story/v1', 'Unknown story version')
  check(
    doc.source === model.source &&
      doc.revision === model.revision &&
      doc.process === model.process &&
      doc.digest === model.digest,
    'Choose the matching company and revision',
  )
  credits(doc)
  prose(doc.title)
  check(typeof doc.language === 'string' && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(doc.language))
  check(Array.isArray(doc.stops) && doc.stops.length && doc.stops.length <= 32)
  const skipped = [],
    stops = []
  doc.stops.forEach((stop, i) => {
    shape(stop, ['object', 'text', 'caption', 'seconds', 'camera', 'audio', 'moment'])
    check(typeof stop.object === 'string' && id.test(stop.object))
    prose(stop.text)
    prose(stop.caption)
    check(Number.isInteger(stop.seconds) && stop.seconds >= 3 && stop.seconds <= 90)
    check(stop.camera === undefined || ['fit', 'plan'].includes(stop.camera))
    if (stop.moment !== undefined)
      check(
        Number.isInteger(stop.moment) && stop.moment >= 1 && stop.moment <= model.frames.length,
        'Choose an existing case moment',
      )
    if (stop.audio !== undefined) {
      shape(stop.audio, ['file', 'digest', 'author', 'license'])
      credits(stop.audio)
      check(
        typeof stop.audio.file === 'string' &&
          /^[a-zA-Z0-9_-]{1,70}\.wav$/.test(stop.audio.file) &&
          typeof stop.audio.digest === 'string' &&
          digest.test(stop.audio.digest),
        'Invalid local audio reference',
      )
    }
    if (!model.rows.some((row) => row.id === stop.object))
      skipped.push('Skipped stop ' + (i + 1) + ' · unknown object ' + stop.object)
    else stops.push(stop)
  })
  check(stops.length, 'All stops skipped. No matching objects.')
  return { doc, stops, skipped }
}

// One canonical mono PCM container. No metadata, extension chunks or trailing data.
export async function checkAudio(file, stop) {
  check(
    file.name === stop.audio.file && file.size > 44 && file.size <= 44 + stop.seconds * 96000,
    'Invalid recording length',
  )
  const bytes = await file.arrayBuffer()
  const view = new DataView(bytes)
  const word = (i) => view.getUint16(i, true)
  const size = (i) => view.getUint32(i, true)
  const tag = (i, n) => String.fromCharCode(...new Uint8Array(bytes, i, n))
  const rate = size(24)
  check(
    bytes.byteLength === file.size &&
      tag(0, 4) === 'RIFF' &&
      size(4) === file.size - 8 &&
      tag(8, 8) === 'WAVEfmt ' &&
      size(16) === 16 &&
      word(20) === 1 &&
      word(22) === 1 &&
      rate >= 8000 &&
      rate <= 48000 &&
      size(28) === rate * 2 &&
      word(32) === 2 &&
      word(34) === 16 &&
      tag(36, 4) === 'data' &&
      size(40) === file.size - 44 &&
      size(40) % 2 === 0 &&
      size(40) <= stop.seconds * rate * 2,
    'Unsupported or overlong recording',
  )
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  check(
    'sha256:' + Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('') ===
      stop.audio.digest,
    'Recording checksum mismatch',
  )
  return new Blob([bytes], { type: 'audio/wav' })
}
export async function prepareStory(raw, model, files = []) {
  const result = readStory(raw, model)
  const audio = new Map()
  check(
    files.length <= 32 && files.reduce((n, f) => n + f.size, 0) <= 32 * 1024 * 1024,
    'Select at most 32 MiB of recordings',
  )
  for (const stop of result.stops) {
    if (!stop.audio) continue
    const candidates = files.filter((f) => f.name === stop.audio.file)
    try {
      check(candidates.length === 1, 'Missing or duplicate recording')
      audio.set(stop, await checkAudio(candidates[0], stop))
    } catch (error) {
      result.skipped.push(
        'Stop ' +
          (result.doc.stops.indexOf(stop) + 1) +
          ' · ' +
          (error.name === 'Error' ? error.message : 'Recording unavailable') +
          '. Using text.',
      )
    }
  }
  return { ...result, audio }
}
