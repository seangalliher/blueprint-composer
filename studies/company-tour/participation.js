// One opt-in page session. The rendered report is the entire event payload.
// Do not add persistence, identifiers or a transport.
export function participation(el) {
  const start = el('countStart'),
    stop = el('countStop'),
    report = el('countReport'),
    test = el('countTest')
  let session
  function render() {
    const { events, testing } = session
    const count = (key) => Number(events.has(key))
    const row = (name, key, base = 'open') => name + ' · ' + count(key) + ' / ' + count(base)
    const stages = (prefix, n) =>
      Array.from({ length: n }, (_, i) =>
        prefix === 'build' && !events.has('eligible' + (i + 1)) ? '—' : count(prefix + (i + 1)),
      ).join(' · ') +
      ' / ' +
      count(prefix)
    report.textContent = [
      testing ? 'Test sessions 1 · Participant sessions 0' : 'Participant sessions 1 · Test sessions 0',
      'Sessions reaching each milestone / eligible sessions',
      row('Explorer open at consent', 'open'),
      row('Build started', 'build'),
      'Layers completed in order (1–8) · ' + stages('build', 8),
      row('Full build', 'built', 'build'),
      row('Build skipped', 'skip', 'build'),
      row('Build retried', 'retry', 'build'),
      row('Entered twin', 'entered'),
      row('Explored independently', 'explored', 'entered'),
      row('Invoice guide started', 'guide'),
      'Guide steps (1–7) · ' + stages('guide', 7),
      row('Guide completed', 'guided', 'guide'),
      row('Guide left early', 'left', 'guide'),
      row('Guide retried', 'again', 'guide'),
      row('Story played', 'story'),
      row('Muted playback', 'muted', 'story'),
      row('Technical fallback', 'failure'),
    ].join('\n')
  }
  function record(...keys) {
    if (!session) return
    for (const key of keys) session.events.add(key)
    render()
  }
  function clear() {
    session = undefined
    report.textContent = ''
    report.hidden = stop.hidden = true
    start.hidden = test.disabled = false
    test.checked = false
  }
  clear()
  start.onclick = () => {
    if (session) return
    session = { events: new Set(), testing: test.checked }
    start.hidden = test.disabled = true
    report.hidden = stop.hidden = false
    record('open')
    stop.focus()
  }
  stop.onclick = () => {
    clear()
    start.focus()
  }
  window.addEventListener('pagehide', clear)
  return {
    clear,
    begin(total) {
      if (!session) return
      if (session.events.has('build')) record('retry')
      session.total = total
      for (let n = 1; n <= total; n++) session.events.add('eligible' + n)
      session.layer = 0
      record('build')
    },
    complete(n) {
      if (!session || n !== session.layer || n >= session.total) return
      record('build' + ++session.layer)
    },
    exit(end, skip) {
      if (!session || session.layer === undefined) return
      if (skip) record('skip')
      if (end && session.layer === session.total) record('built')
      session.layer = undefined
    },
    enter() {
      record('entered')
    },
    explore() {
      record('entered', 'explored')
    },
    guideStart() {
      if (!session) return
      if (session.events.has('guide')) record('again')
      session.step = 0
      record('guide')
    },
    guideStep(n) {
      if (!session || n !== session.step + 1 || n > 7) return
      session.step = n
      record('guide' + n)
      if (n === 7) record('guided')
    },
    guideExit() {
      if (!session || session.step === undefined) return
      if (session.step < 7) record('left')
      session.step = undefined
    },
    story(muted) {
      if (muted) record('story', 'muted')
      else record('story')
    },
    failure() {
      record('failure')
    },
  }
}
