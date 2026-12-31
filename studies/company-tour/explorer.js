import { participation } from './participation.js'
import { storyPlayer } from './story-player.js'
import { invoiceGuide } from './invoice-guide.js'
import { assemble, supportsReview } from './assembly.mjs'
import { createScene } from './explorer-scene.js'

const models = EXAMPLES
const review = REVIEW
const el = (id) => document.getElementById(id)
const company = el('company'),
  find = el('find'),
  tree = el('tree'),
  plan = el('drawing'),
  scene = el('scene'),
  time = el('time')
let loading = false
let handledHash = location.hash
let display,
  stages,
  layer = -1,
  restoreId,
  chosenId,
  returnLayer,
  returnObject,
  restoreQuery
let model,
  frames,
  rows,
  active,
  index,
  timer,
  renderer,
  spatial = false
const counts = participation(el)
const player = storyPlayer(
  el,
  () => model,
  (stop) => {
    if (stop.moment !== undefined && stop.moment !== index + 1) tick(stop.moment - 1, false)
    if (stop.camera === 'plan') view(false, false)
    select(stop.object, false)
    if (spatial && stop.camera === 'fit') renderer.fit()
  },
  pause,
  counts,
)
const guide = invoiceGuide({
  el,
  counts,
  inspect: () => ({ id: active.id, index, spatial }),
  snapshot: () => ({
    params: new URLSearchParams(location.hash.slice(1)),
    query: find.value,
    demand: el('demand').value,
    outage: el('outage').checked,
    open: ['period', 'compare', 'review', 'snapshots'].filter((id) => el(id).open),
  }),
  restore: (state) => {
    spatial = false
    load(model, state.params)
    find.value = state.query
    filter()
    el('demand').value = state.demand
    el('outage').checked = state.outage
    compare()
    for (const id of state.open) el(id).open = true
  },
  locate: ({ moment, object }) => {
    pause()
    if (moment !== undefined) tick(moment, false)
    if (object) select(object, false)
  },
  begin: () => {
    find.value = ''
    filter()
    for (const key of ['snapshots', 'period', 'review', 'compare']) el(key).open = false
    return model.rows.find((row) => row.kind === 'company').id
  },
})
function add(parent, tag, text) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  parent.append(node)
  return node
}
function button(parent, item, label) {
  const b = add(parent, 'button')
  b.dataset.object = item.id
  if (label) add(b, 'small', label)
  b.append([item.name, item.code].filter(Boolean).join(' · '))
  b.onclick = () => select(item.id, true)
  return b
}
function original() {
  return model.frames === frames && supportsReview(model, review)
}
function pause() {
  player.pause()
  el('center').removeAttribute('data-playing')
  clearInterval(timer)
  el('runBuild').textContent = stages && layer === stages.length - 1 ? 'Replay build' : 'Play build'
  timer = undefined
  el('play').textContent = index === frames.length - 1 ? 'Replay case' : 'Play case'
}
function tick(n, manual, event) {
  index = n
  time.value = String(index)
  if (original()) {
    el('earlier').replaceChildren()
    el('first').hidden = n > 0
    el('pair').hidden = n === 0
    review.comparisons[n].forEach(({ before }, i) => {
      add(el('earlier'), 'option', i + 1 + ' · ' + before.label).value = String(i)
    })
    if (n > 0) showComparison(n - 1)
  }
  const frame = frames[index]
  el('work').hidden = !frame.actor
  if (frame.actor) {
    el('actor').textContent = rows.get(frame.actor).name
    el('workStep').textContent = rows.get(frame.step).name
    el('proof').textContent = frame.kind + ' · +' + frame.at + ' min · ' + frame.evidence.join(' / ')
  } else {
    for (const id of ['actor', 'workStep', 'proof']) el(id).textContent = ''
  }
  el('clock').textContent = 'Simulated · ' + (n + 1) + ' / ' + frames.length
  time.setAttribute(
    'aria-valuetext',
    'Moment ' +
      (n + 1) +
      ' of ' +
      frames.length +
      ' · ' +
      rows.get(frame.id).name +
      ' · ' +
      frame.metric +
      '. ' +
      frame.text,
  )
  // Keep the keyboard on the timeline when its focused arrow becomes disabled.
  const focusTime =
    (n === 0 && document.activeElement === el('previous')) ||
    (n === frames.length - 1 && document.activeElement === el('next'))
  el('previous').disabled = n === 0
  el('next').disabled = n === frames.length - 1
  el('metric').textContent = frame.metric
  el('story').textContent = frame.text
  el('propose').hidden = !original() || n !== review.decision
  select(frame.id, manual, event)
  if (focusTime) time.focus()
  if (n === frames.length - 1) pause()
}
function filter() {
  const query = find.value.trim().toLowerCase()
  for (const b of tree.querySelectorAll('button')) b.hidden = !b.textContent.toLowerCase().includes(query)
  el('empty').hidden = !!tree.querySelector('button:not([hidden])')
}
function select(id, manual, event) {
  if (manual) {
    pause()
    if (layer >= 0) chosenId = id
    else if (!guide.active()) counts.explore()
  }
  const previous = document.activeElement
  const move =
    el('links').contains(previous) || el('evidence').contains(previous) || el('pins').contains(previous)
  active = rows.get(id)
  const related = display.links.filter((edge) => edge.from === id || edge.to === id)
  const joined = new Set(related.flatMap((l) => [l.from, l.to]))
  const work = layer < 0 && frames[index].actor ? frames[index] : null
  for (const b of document.querySelectorAll('#drawing [data-object],#tree [data-object]')) {
    const key = b.dataset.object
    const pressed = String(key === id)
    if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed)
    if (work && [work.actor, work.step].includes(key)) b.dataset.work = key === work.actor ? 'actor' : 'step'
    else delete b.dataset.work
    const linked = String(joined.has(key))
    const current = String(active.path.includes(key))
    if (b.dataset.linked !== linked) b.dataset.linked = linked
    if (b.dataset.current !== current) b.dataset.current = current
  }
  el('kind').textContent =
    (active.kind === 'businessSkill' ? 'Business skill' : active.kind) +
    (active.code ? ' · ' + active.code : '')
  el('name').textContent = active.name
  el('details').textContent = 'Inspect ' + active.name + ' ↓'
  el('path').textContent =
    active.path
      .slice(0, -1)
      .map((k) => rows.get(k).name)
      .join(' › ') || model.company
  el('scope').textContent = [model.company, 'revision ' + model.revision, active.name, active.code]
    .filter(Boolean)
    .join(' · ')
  el('save').textContent = active.kind === 'company' ? 'Download original' : 'Download with selection'
  el('links').replaceChildren()
  for (const edge of related) {
    const forward = edge.from === id
    const key = forward ? edge.to : edge.from
    const labels = {
      uses: ['Uses', 'Used by'],
      requires: ['Requires', 'Required by'],
      approves: ['Decides', 'Decision by'],
      next: ['Next', 'Previous'],
      optional: ['Optional', 'Optional for'],
      measures: ['Measures', 'Measured by'],
      guards: ['Controls', 'Controlled by'],
      includes: ['Includes', 'Part of'],
    }
    const label =
      labels[edge.type][forward ? 0 : 1] + (edge.label ? ' · ' + edge.label : '') + (edge.cross ? ' ↗' : '')
    button(el('links'), rows.get(key), label)
  }
  if (!related.length) {
    for (const child of display.rows.filter((row) => row.parent === id))
      button(el('links'), child, 'Includes')
  }
  if (layer >= 0) {
    for (const edge of model.links) {
      if (edge.from !== id && edge.to !== id) continue
      if (related.includes(edge)) continue
      const other = rows.get(edge.from === id ? edge.to : edge.from)
      const note = add(el('links'), 'p')
      add(note, 'small', 'Later in the build')
      note.append(other.name)
    }
  }
  if (!el('links').children.length) el('links').textContent = 'No links supplied for this object.'
  const evidence = el('evidence')
  evidence.replaceChildren()
  if (layer < 0)
    frames.forEach((frame, i) => {
      if (frame.id !== id) return
      const b = add(evidence, 'button', 'Moment ' + (i + 1) + ' · ' + frame.metric)
      b.onclick = () => tick(i, true, 'evidence')
    })
  if (!evidence.children.length)
    evidence.textContent =
      layer >= 0
        ? 'Finish the build to explore case evidence.'
        : 'Design only. No case evidence for this object.'
  if (spatial) renderer.draw(display, id, work)
  else locate()
  if (move) {
    el('name').tabIndex = -1
    el('name').focus({ preventScroll: true })
  }
  el('go').hidden = frames[index].id === active.id
  syncHash()
  guide.update(manual, event)
}
function syncHash() {
  const hash = new URLSearchParams({
    source: model.source,
    revision: model.revision,
    process: model.process,
    object: active.code || active.id,
    moment: index + 1,
    view: spatial ? '3d' : '2d',
  })
  if (frames !== model.frames) hash.set('case', el('caseChoice').value)
  if (original() && index > 0 && el('snapshots').open) hash.set('from', Number(el('earlier').value) + 1)
  if (returnLayer !== undefined) {
    hash.set('returnLayer', returnLayer + 1)
    hash.set('returnObject', returnObject)
  }
  if (model.digest) hash.set('digest', model.digest)
  // A queued details toggle from the previous company can fire before hashchange.
  // Never replace an incoming link until its revision and selection have been checked.
  if (layer < 0 && !loading && el('missing').hidden && location.hash === handledHash) {
    history.replaceState(null, '', '#' + hash)
    handledHash = location.hash
  }
}
function locate() {
  const selected = plan.querySelector('[aria-pressed=true]')
  if (active.kind === 'company') plan.scrollTop = 0
  if (!selected) return
  const a = selected.getBoundingClientRect(),
    b = plan.getBoundingClientRect()
  if (a.top < b.top || a.bottom > b.bottom) plan.scrollTop += a.top - b.top - 24
}
function view(want3d, focus = true) {
  if (focus) pause()
  spatial = want3d && !el('space').disabled
  if (spatial && !renderer) {
    try {
      renderer = createScene(scene.querySelector('canvas'), el('pins'), (id) => select(id, true))
    } catch {
      unavailable()
      return
    }
  }
  scene.hidden = !spatial
  plan.hidden = spatial
  el('plan').setAttribute('aria-pressed', String(!spatial))
  el('space').setAttribute('aria-pressed', String(spatial))
  el('fit').hidden = !spatial
  el('notice').textContent = spatial
    ? 'Drag to orbit · Scroll to zoom · Select a marker to trace connections.'
    : 'Gold shows selection and connections. ↗ crosses business areas.'
  select(active.id, false)
  if (focus) el(spatial ? 'space' : 'plan').focus()
}
function unavailable() {
  counts.failure()
  el('space').disabled = true
  view(false)
  el('notice').textContent = '3D unavailable. Continue with the same selection in the 2D plan.'
}
scene.querySelector('canvas').addEventListener('webglcontextlost', unavailable)
function load(next, params = new URLSearchParams()) {
  counts.exit(false, false)
  loading = true
  model = next
  const choice = params.get('case')
  frames = choice ? model.alternatives[choice] : model.frames
  el('caseChoice').hidden = !model.alternatives
  el('caseChoice').value = choice || 'original'
  el('snapshots').hidden = !original()
  stages = assemble(model)
  returnLayer = params.has('returnLayer') ? Number(params.get('returnLayer')) - 1 : undefined
  returnObject = params.get('returnObject')
  setLayer(-1)
  const period = models.indexOf(model)
  company.value = period >= 2 ? models[0].source : model.source
  el('period').hidden = period === 1
  el('period').open = period >= 2
  el('when').value = String(period === 1 ? 0 : period)
  el('trace').hidden = period < 2
  el('change').textContent = [
    'Compare two earlier designs. The library example and its simulation stay separate.',
    '',
    'January · The AP specialist writes the explanation. The AP owner decides.',
    'June · The specialist now checks the agent’s draft. The owner still decides. Missing review times prevent a savings estimate.',
  ][period]
  for (const key of ['earlier', 'impact', 'counts', 'before', 'after', 'projection', 'terms'])
    el(key).replaceChildren()
  el('snapshots').open = el('review').open = el('compare').open = false
  el('demand').value = '100'
  el('outage').checked = false
  if (supportsReview(model, review)) {
    compare()
    el('terms').textContent =
      model.credit +
      ' · Credit the author and indicate changes. File format ' +
      review.format +
      ' (.blueprint.json).'
  }
  rows = new Map(model.rows.map((o) => [o.id, o]))
  index = 0
  pause()
  drawModel()
  restoreCase(params)
  counts.enter()
}
function drawModel() {
  tree.replaceChildren()
  plan.replaceChildren()
  find.value = ''
  const drawBranch = (item) => {
    const b = button(tree, item)
    b.style.setProperty('--depth', item.path.length - 1)
    b.dataset.head = String(['area', 'company', 'room'].includes(item.kind))
    for (const child of display.rows.filter((o) => o.parent === item.id)) drawBranch(child)
  }
  drawBranch(model.rows.find((o) => o.kind === 'company'))
  filter()
  if (!display.floors.length) {
    const outline = add(plan, 'article')
    button(
      outline,
      display.rows.find((o) => o.kind === 'company'),
    )
    add(outline, 'p', 'Company footprint · ' + model.floors.length + ' planned levels')
  }
  for (const planned of model.floors) {
    const floor = display.floors.find((f) => f.id === planned.id)
    const level = add(plan, 'article')
    if (!floor) {
      add(level, 'small', 'Planned · ' + planned.name)
      continue
    }
    const title = add(level, 'h3')
    if (rows.get(floor.id).kind === 'company') title.textContent = floor.name
    else button(title, rows.get(floor.id))
    for (const space of floor.spaces) {
      const host = add(level, 'section')
      const steps = []
      for (const key of space.items) {
        const item = rows.get(key)
        if (item.kind === 'step') steps.push(item)
        else button(host, item)
      }
      if (steps.length) {
        const flow = add(level, 'section')
        flow.dataset.steps = 'true'
        for (const item of steps) {
          const next = display.links.filter((e) => e.type === 'next' && e.from === item.id)
          const b = button(flow, item)
          const number = (key) =>
            String(
              model.rows
                .filter(
                  (o) => o.kind === 'step' || model.links.some((e) => e.type === 'next' && e.from === o.id),
                )
                .findIndex((o) => o.id === key) + 1,
            ).padStart(2, '0')
          b.dataset.index =
            number(item.id) + (next.length ? ' → ' + next.map((e) => number(e.to)).join(' / ') : '  •  End')
        }
      }
    }
    if (!floor.spaces.length) add(level, 'p', 'No detail supplied.')
  }
}
function restoreCase(params) {
  time.max = String(frames.length - 1)
  el('process').textContent = rows.get(model.process).name
  el('stamp').textContent = model.company + ' · revision ' + model.revision
  el('credit').textContent = [model.credit, model.asOf, 'Illustrative only. No live activity.', model.digest]
    .filter(Boolean)
    .join(' · ')
  const requested = params.get('object')
  const row = model.rows.find((o) => o.id === requested || o.code === requested)
  const moment = Number(params.get('moment') || 1) - 1
  tick(moment, false)
  const earlier = Number(params.get('from')) - 1
  if (original() && Number.isInteger(earlier) && earlier >= 0 && earlier < moment) {
    el('snapshots').open = true
    showComparison(earlier)
  }
  if (row) select(row.id, false)
  else select(model.rows.find((item) => item.kind === 'company').id, false)
  loading = false
  view(params.get('view') === '3d' || spatial, false)
}
function setLayer(n) {
  layer = n
  display = layer < 0 ? model : stages[layer].display
  el('build').textContent =
    layer >= 0 ? 'Exit build' : returnLayer === undefined ? 'Build the model' : 'Return to build'
  player.reset(model, layer < 0 && frames === model.frames)
  guide.reset(layer < 0 && original())
  el('timeline').hidden = layer >= 0
  el('assembly').hidden = layer < 0
  el('period').hidden = layer >= 0 || model === models[1]
  el('package').hidden = layer >= 0 || !supportsReview(model, review)
}
function buildLayer(n, manual = true) {
  if (n === 0 && (layer < 0 || layer === stages.length - 1)) counts.begin(stages.length)
  else if (n === layer + 1) counts.complete(layer)
  setLayer(n)
  const stage = stages[layer]
  const end = n === stages.length - 1
  if (end || manual) pause()
  el('progress').textContent = n + 1 + ' / ' + stages.length + ' · ' + stage.title
  el('explain').textContent = rows.get(stage.selected).name + ' · ' + stage.caption
  if (n === 0 && document.activeElement === el('prevBuild')) el('runBuild').focus()
  el('prevBuild').disabled = n === 0
  el('nextBuild').textContent = end ? 'Explore case' : 'Next layer'
  el('skipBuild').hidden = end
  drawModel()
  select(stage.selected, false)
}
function finishBuild(startCase) {
  pause()
  const end = startCase && layer === stages.length - 1
  if (end) counts.complete(layer)
  counts.exit(end, startCase && !end)
  if (startCase) counts.enter()
  if (startCase) {
    returnLayer = layer
    returnObject = chosenId
  }
  setLayer(-1)
  drawModel()
  find.value = restoreQuery
  filter()
  // Layer highlights are explanatory. Only explicit picks replace the original selection.
  select(startCase ? chosenId : restoreId, false)
  el(startCase ? 'play' : 'build').focus()
}
el('build').onclick = () => {
  if (layer >= 0) return finishBuild(false)
  restoreId = active.id
  restoreQuery = find.value
  chosenId = returnObject ?? restoreId
  buildLayer(returnLayer ?? 0)
  if (returnLayer !== undefined && display.rows.some((row) => row.id === chosenId)) select(chosenId, false)
  el('runBuild').focus()
}
el('prevBuild').onclick = () => buildLayer(layer - 1)
el('nextBuild').onclick = () => (layer === stages.length - 1 ? finishBuild(true) : buildLayer(layer + 1))
el('skipBuild').onclick = () => finishBuild(true)
el('runBuild').onclick = () => {
  if (timer) return pause()
  if (layer === stages.length - 1) buildLayer(0)
  el('runBuild').textContent = 'Pause build'
  timer = setInterval(() => buildLayer(layer + 1, false), 6500)
}
function showComparison(from) {
  if (!original()) return
  const diff = review.comparisons[index][from]
  el('earlier').value = String(from)
  el('impact').textContent = diff.impact + ' · Payment on hold'
  el('counts').textContent =
    model.asOf + ' · Simulated · ' + diff.before.received + ' → ' + diff.after.received + ' pumps recorded'
  el('before').textContent = diff.before.label + ' · ' + diff.before.explanation
  el('after').textContent = diff.after.label + ' · ' + diff.reason
}
el('snapshots').ontoggle = () => {
  if (el('snapshots').open) pause()
  // A deferred toggle must not redraw 3D markers and discard keyboard focus.
  syncHash()
}
el('earlier').onchange = () => {
  showComparison(Number(el('earlier').value))
  select(active.id, true)
}
el('inspect').onclick = () => select(frames[Number(el('earlier').value)].id, true)
function compare() {
  if (!supportsReview(model, review)) return
  const s = review.scenarios.find(
    (row) => row.demand === Number(el('demand').value) && row.outage === el('outage').checked,
  )
  const output = el('projection')
  output.replaceChildren()
  add(output, 'span', 'Monthly capacity · ' + s.limit + ' cases')
  const result = (label, scenario) => {
    add(output, 'small', label)
    add(output, 'strong', scenario.queued + ' of ' + scenario.cases + ' waiting')
  }
  result('Current process', s.current)
  result('Earlier receipt check', s.earlier)
}
el('demand').onchange = el('outage').onchange = compare
el('propose').onclick = () => {
  if (!supportsReview(model, review) || layer >= 0 || index !== review.decision) return
  pause()
  el('compare').open = true
  el('proposal').focus()
  el('proposal').scrollIntoView({ block: 'center' })
}
el('toCase').onclick = () => {
  el('compare').open = false
  el(el('propose').hidden ? 'time' : 'propose').focus()
}
for (const key of ['review', 'compare'])
  el(key).ontoggle = () => {
    if (el(key).open) pause()
  }
el('save').onclick = () => {
  pause()
  if (!supportsReview(model, review)) return
  const record = review.digests.find((item) => item.id === active.id)
  if (!record) return
  const source = JSON.parse(review.raw)
  const text =
    record.id === source.payload.selected
      ? review.raw
      : JSON.stringify({
          digest: record.digest,
          format: review.format,
          payload: { ...source.payload, selected: record.id },
        }) + '\n'
  const file = new Blob([text], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = 'summit-pumps-r' + model.revision + '.blueprint.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
el('trace').onclick = () => tick(0, true)
el('when').onchange = () => {
  const next = models[Number(el('when').value)]
  const same = next.rows.some((row) => row.id === active.id)
  const key = same ? active.id : next.process
  const frame = next.frames.findIndex((f) => f.id === key)
  load(
    next,
    new URLSearchParams({
      source: next.source,
      revision: String(next.revision),
      process: next.process,
      object: key,
      moment: String(Math.max(0, frame) + 1),
    }),
  )
  el('period').open = true
  el('when').focus()
  if (!same) el('change').textContent += ' Selection unavailable here. Showing the process.'
}
for (const entry of models.slice(0, 2)) add(company, 'option', entry.company).value = entry.source
company.onchange = () => load(models.find((m) => m.source === company.value))
find.oninput = () => {
  pause()
  filter()
}
find.onkeydown = (e) => {
  if (e.key === 'Enter') {
    // Enter must not activate the guide action that receives focus mid-keystroke.
    e.preventDefault()
    const hit = tree.querySelector('button:not([hidden])')
    hit?.click()
    if (document.activeElement === find) hit?.focus()
  }
}
el('details').onclick = () => {
  pause()
  el('name').focus()
  el('back').scrollIntoView({ block: 'start' })
}
el('back').onclick = () => {
  el('details').focus()
  scene.hidden ? plan.scrollIntoView({ block: 'center' }) : scene.scrollIntoView({ block: 'center' })
}
el('plan').onclick = () => view(false)
el('space').onclick = () => view(true)
el('fit').onclick = () => renderer?.fit()
el('previous').onclick = () => tick(index - 1, true)
el('next').onclick = () => tick(index + 1, true)
el('go').onclick = () => {
  tick(index, true)
  time.focus()
}
time.oninput = () => tick(time.valueAsNumber, true)
el('actor').onclick = () => select(frames[index].actor, true)
el('workStep').onclick = () => select(frames[index].step, true)
el('caseChoice').onchange = () => {
  const choice = el('caseChoice').value
  load(model, new URLSearchParams(choice === 'original' ? {} : { case: choice }))
  el('caseChoice').focus()
}
el('play').onclick = () => {
  if (timer) {
    pause()
    return
  }
  if (index === frames.length - 1) tick(0, false)
  player.pause()
  el('center').dataset.playing = 'true'
  el('play').textContent = 'Pause case'
  timer = setInterval(() => tick(index + 1, false), 5200)
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && model) pause()
})
// Only the first public sample has legacy links from before digest pinning.
const legacySummit = 'sha256:f78bf1bc9c17787d215162d881a134c7e85e7eda0ee98c89d5598dd0023fd7a9'
function resolve(params) {
  if (!params.size) return models[0]
  if (new Set(params.keys()).size !== params.size) return
  const matches = models.filter(
    (m) =>
      m.source === params.get('source') &&
      String(m.revision) === params.get('revision') &&
      m.process === params.get('process'),
  )
  if (matches.length !== 1) return
  const entry = matches[0]
  if (params.has('digest')) {
    if (params.get('digest') !== entry.digest) return
  } else if (entry.digest && entry.digest !== legacySummit) return
  if (params.has('returnLayer') || params.has('returnObject')) {
    const n = params.get('returnLayer')
    if (
      !/^[1-9][0-9]*$/.test(n) ||
      Number(n) > assemble(entry).length ||
      !entry.rows.some((row) => row.id === params.get('returnObject'))
    )
      return
  }
  const key = params.get('object')
  if (params.has('object') && (!key || entry.rows.filter((o) => o.id === key || o.code === key).length !== 1))
    return
  if (params.has('view') && !['2d', '3d'].includes(params.get('view'))) return
  const choice = params.get('case')
  if (
    params.has('case') &&
    (!choice || !entry.alternatives || !Object.hasOwn(entry.alternatives, choice) || params.has('from'))
  )
    return
  const count = choice ? entry.alternatives[choice].length : entry.frames.length
  const moment = Number(params.get('moment') ?? 1)
  if (
    params.has('from') &&
    (!supportsReview(entry, review) ||
      !/^\d+$/.test(params.get('from')) ||
      Number(params.get('from')) < 1 ||
      Number(params.get('from')) >= moment)
  )
    return
  if (Number.isInteger(moment) && moment >= 1 && moment <= count) return entry
}
function openLink(params) {
  handledHash = location.hash
  if (model) pause()
  const next = resolve(params)
  document.querySelector('header').hidden = document.querySelector('main').hidden = !next
  el('missing').hidden = !!next
  if (!next) {
    counts.clear()
    guide.reset(false)
    el('reason').focus()
    return
  }
  spatial = false
  load(next, params)
  guide.reset(original(), !params.size)
}
el('restart').onclick = () => {
  openLink(new URLSearchParams())
  el('name').focus()
}
function followLink() {
  openLink(new URLSearchParams(location.hash.slice(1)))
}
window.addEventListener('hashchange', followLink)
followLink()
