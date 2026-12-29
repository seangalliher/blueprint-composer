import {
  assignment,
  sequences,
  paths,
  comfort,
  again,
  schema,
  report,
  views,
  tasks,
  topics,
  exits,
} from './trial-data.mjs'

export function trial({ model, load, flat, pause }) {
  const $ = (id) => document.getElementById(id)
  const dlg = $('trial')
  const make = (tag, text) => {
    const e = document.createElement(tag)
    e.textContent = text
    return e
  }
  function choices(el, list) {
    el.required = true
    el.replaceChildren(new Option('Choose…', ''), ...list.map((v) => new Option(v, v)))
  }
  choices($('sequence'), sequences)
  choices($('access'), paths)
  choices($('comfort'), comfort)
  choices($('again'), again)
  function show(panel, title) {
    $('trialTitle').textContent = title
    for (const id of ['prepare', 'transition', 'answers', 'feedback', 'complete']) $(id).hidden = id !== panel
    if (!dlg.open) dlg.showModal()
    dlg.scrollTop = 0
    $('trialTitle').tabIndex = -1
    $('trialTitle').focus()
  }
  const original = structuredClone(model.route)
  const bar = make('div', '')
  bar.id = 'trialBar'
  const status = make('span', '')
  status.setAttribute('role', 'status')
  const action = (id, label, run) => {
    const b = make('button', label)
    b.id = id
    b.onclick = run
    bar.append(b)
    return b
  }
  bar.append(status)
  document.body.classList.add('comparison')
  $('change').before(bar)
  let result,
    round,
    started,
    active = false,
    answerKey = []
  const elapsed = () => Math.min(86400, Math.round((performance.now() - started) / 1000))
  const mark = action('handoff', 'I understand the handoff', () => {
    round.handoff = elapsed()
    mark.disabled = true
    mark.textContent = 'Handoff marked'
    $('answerNow').focus()
  })
  action('answerNow', 'Answer questions', () => {
    pause()
    const questions = [
      ['Missing quantity', ['1 unit', '2 units', '4 units', 'No shortage'], round.task === 'North' ? 1 : 2],
      [
        'Who decides whether to escalate?',
        ['AP owner', 'Advisory agent', 'Matching rule', 'Warehouse team'],
        0,
      ],
      [
        'What should improve?',
        ['Payment volume', 'Review time with human control', 'Invoice size', 'Warehouse staffing'],
        1,
      ],
      [
        'What evidence shows an improvement?',
        ['Agent advice', 'Draft created', 'No measured outcome', 'Approved payment'],
        2,
      ],
    ]
    $('questions').replaceChildren()
    answerKey = questions.map(([name, options, key], i) => {
      const label = make('label', name)
      const select = document.createElement('select')
      select.id = 'answer' + i
      const shift = (i + result.rounds.length) % options.length
      choices(select, [...options.slice(shift), ...options.slice(0, shift), 'Unsure'])
      label.append(select)
      $('questions').append(label)
      return options[key]
    })
    show('answers', 'Answer from memory')
  })
  function end(stopped, scores) {
    active = false
    round.seconds = elapsed()
    round.stopped = stopped
    round.scores = scores
    $('questions').replaceChildren()
    answerKey = []
    pause()
    $('feedback').reset()
    show('feedback', 'How was this round?')
  }
  action('stopRound', 'Stop round', () =>
    end(
      true,
      topics.map(() => false),
    ),
  )
  $('answers').onsubmit = (e) => {
    e.preventDefault()
    end(
      false,
      answerKey.map((answer, i) => $('answer' + i).value === answer),
    )
  }
  const stop = make('button', 'Stop round')
  stop.onclick = () =>
    end(
      true,
      topics.map(() => false),
    )
  stop.type = 'button'
  $('answers').append(stop)
  function refresh() {
    if (!active) return
    const isFlat = flat()
    if (isFlat && round.view === '3D' && round.fallback === 'None') round.fallback = 'Graphics unavailable'
    $('change').hidden = isFlat
    status.textContent =
      'Round ' +
      (result.rounds.length + 1) +
      ' · ' +
      round.task +
      ' invoice · ' +
      (isFlat ? '2D' : '3D') +
      (round.fallback === 'None' ? '' : ' · ' + round.fallback)
  }
  $('change').addEventListener('click', () => {
    if (active) {
      round.fallback = 'Preferred 2D'
      refresh()
    }
  })
  document.querySelector('canvas').addEventListener('webglcontextlost', refresh)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && active) round.interrupted = true
  })
  function begin() {
    const assignmentRow = assignment(result.sequence, result.rounds.length)
    const fallback =
      assignmentRow.view === '2D'
        ? 'None'
        : matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'Reduced motion'
          : innerWidth < 680
            ? 'Small screen'
            : 'None'
    round = { ...assignmentRow, fallback, handoff: null, interrupted: false }
    model.route = structuredClone(original)
    if (round.task === 'East') {
      model.route[0].detail = 'The supplier billed 12 units against an order for 12.'
      model.route[1].title = '12 billed · 8 received'
      model.route[1].detail = 'The difference is 4 units. Check for another receipt.'
    }
    mark.disabled = false
    mark.textContent = 'I understand the handoff'
    dlg.close()
    started = performance.now()
    load(round.view === '2D' || fallback !== 'None')
    active = true
    refresh()
    window.scrollTo(0, 0)
    status.tabIndex = -1
    status.focus()
  }
  $('assign').onsubmit = (e) => {
    e.preventDefault()
    batch++
    $('files').value = ''
    $('report').replaceChildren()
    result = { schema, sequence: $('sequence').value, path: $('access').value, rounds: [] }
    begin()
  }
  $('second').onclick = begin
  $('feedback').onsubmit = (e) => {
    e.preventDefault()
    result.rounds.push({
      ...round,
      hint: $('hint').checked,
      comfort: $('comfort').value,
      again: $('again').value,
    })
    if (result.rounds.length === 1) return show('transition', 'Round 1 complete')
    $('score').textContent = result.rounds
      .map(
        (r, i) =>
          'Round ' +
          (i + 1) +
          ' · ' +
          (r.stopped ? 'Stopped' : r.scores.filter(Boolean).length + ' of 4 correct'),
      )
      .join(' / ')
    show('complete', 'Session complete')
  }
  $('save').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(result)], { type: 'application/json' }))
    const link = make('a', '')
    link.href = url
    link.download = 'tour-' + result.sequence + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  $('discard').onclick = () => location.reload()
  dlg.oncancel = (e) => e.preventDefault()
  let batch = 0
  $('files').onchange = async (e) => {
    const token = ++batch
    const output = $('report')
    output.replaceChildren()
    try {
      const files = [...e.target.files]
      if (files.length > 500 || files.some((f) => f.size > 4096))
        throw Error('Select up to 500 unedited sessions.')
      const records = await Promise.all(files.map(async (f) => JSON.parse(await f.text())))
      if (token !== batch) return
      const data = report(records)
      const line = (text) => output.append(make('p', text))
      line(
        data.total +
          ' sessions. ' +
          data.usable +
          ' uninterrupted, unaided pairs without a view switch. A/B/C/D counts ' +
          data.counts.join('/') +
          '. ' +
          (data.balanced ? 'Balanced order.' : 'Unbalanced or incomplete. Do not infer a preferred view.'),
      )
      line(
        '3D fallback counts · ' +
          exits
            .slice(1)
            .map((label, i) => label + ' ' + data.fallbackReasons[i])
            .join(' · '),
      )
      line(
        'Correct in both views · ' +
          data.bothCorrect +
          '. Median paired time difference (3D minus 2D) · ' +
          (data.pairedDelta === null ? 'unknown' : data.pairedDelta + ' seconds') +
          '. Correct authority in 2D but missed in 3D · ' +
          data.newAuthorityErrors +
          '.',
      )
      const { timing } = data
      line('Correct pairs used for timing · A/B/C/D ' + timing.counts.join('/') + '. ' +
        (timing.balanced ? 'Timing sample balanced by sequence.' :
          'Timing sample unbalanced or incomplete. Do not use speed alone to choose a view.'))
      line('Median seconds for 3D minus 2D by starting view · ' +
        views.map((view,i) => view + ' first ' + (timing.byFirst[i] ?? 'unknown')).join(' · ') +
        '. Negative values favor 3D. Positive values favor 2D.')
      if (timing.reversal) line('The faster view changes with presentation order. Check for a practice effect before drawing conclusions.')
      if (data.newAuthorityErrors) line('Review every new approval misunderstanding before considering 3D for release.')
      function group(label, rows) {
        output.append(make('h3', label))
        rows.forEach((r, i) => {
          if (!r.rounds) return line(views[i] + ' · no rounds')
          line(
            views[i] +
              ' · ' +
              r.correct +
              '/' +
              r.rounds +
              ' correct · ' +
              r.stopped +
              ' stopped · ' +
              r.hints +
              ' helped · ' +
              r.interruptions +
              ' interrupted · ' +
              r.fallbacks +
              ' fallbacks. Errors among submissions · ' +
              topics.map((t, j) => t + ' ' + r.misses[j]).join(', ') +
              '. Median seconds for correct answers · finish ' +
              (r.seconds ?? 'unknown') +
              ', handoff ' +
              (r.handoff ?? 'unknown') +
              '. Comfort (' +
              comfort.join('/') +
              ') ' +
              r.comfort.join('/') +
              '. Another tour (' +
              again.join('/') +
              ') ' +
              r.again.join('/') +
              '.',
          )
        })
      }
      group('All assigned rounds', data.assigned)
      group('First attempt only · unaided, uninterrupted, no switch', data.first)
      line('First attempts by sequence A/B/C/D · ' + data.firstCounts.join('/') +
        '. Later help or a view switch does not remove a valid first attempt. Check case balance before comparing.')
      group('Unaided pairs without interruptions or switches', data.comparison)
      tasks.forEach((task, i) => group(task + ' · unaided pairs', data.tasks[i]))
      paths.forEach((path, i) => {
        if (data.access[i][0].rounds) group(path + ' · all assigned rounds', data.access[i])
      })
      const copy = make('button', 'Download summary')
      copy.onclick = () => {
        const text = Array.from(output.querySelectorAll('h3,p'), (node) => node.textContent).join('\n\n')
        const url = URL.createObjectURL(
          new Blob(['Company tour · descriptive results only\n\n' + text], { type: 'text/plain' }),
        )
        const a = make('a', '')
        a.href = url
        a.download = 'tour-summary.txt'
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 2000)
      }
      output.append(copy)
    } catch (err) {
      output.textContent = err instanceof SyntaxError ? 'Invalid session file.' : err.message
    }
  }
  show('prepare', 'Trace an invoice')
}
