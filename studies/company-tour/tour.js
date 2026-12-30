import { addMoney, money, multiplyMoney, subtractMoney, MONEY_SCALE } from '../../app/src/domain/economics'
import { campus } from './enterprise.mjs'
import { drawCampus } from './campus.js'
import { trial } from './trial.js'
import { replay } from './replay.mjs'
import { operatingStop } from './operating.mjs'
import { timeline } from './history.mjs'
import { trace } from './layout.mjs'
import { mount } from './render.js'
const { companies, shared, snapshots } = STUDY
const revisions = timeline(snapshots.map((s) => s.model))
const $ = (id) => document.getElementById(id)
const dialog = document.querySelector('dialog'),
  canvas = document.querySelector('canvas')
const make = (tag, text) => {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}
let history = [],
  source,
  model,
  index = 0,
  renderer,
  timer,
  started = false,
  failed = false
const reduce = matchMedia('(prefers-reduced-motion: reduce)')
const members = companies.filter((c) => c.route.some((s) => s.shared === shared.id))
$('members').textContent = members.map((c) => c.company).join(' · ')
$('shared').textContent = shared.name
$('shared').onclick = () => choose(model.route.findIndex((s) => s.shared === shared.id))
function estimate() {
  const fields = Array.from($('rates').querySelectorAll('input'))
  if (fields.some((f) => !Number.isFinite(f.valueAsNumber) || !f.validity.valid)) {
    $('estimate').textContent = 'Estimate unavailable. Fill in all rates and use a positive review volume.'
    return
  }
  const [volume, hourly, before, after, software, usage] = fields.map((f) => f.valueAsNumber)
  const current = multiplyMoney(money(hourly), [before], [60])
  const proposed = addMoney(
    [
      multiplyMoney(money(hourly), [after], [60]),
      multiplyMoney(money(software), [1], [volume]),
      money(usage),
    ],
    'USD',
  )
  const difference = subtractMoney(proposed, current)
  const usd = (value) =>
    new Intl.NumberFormat('en-US', { currency: 'USD', style: 'currency' }).format(
      Math.abs(value.micros) / MONEY_SCALE,
    )
  const change =
    Math.abs(difference.micros) < 5000
      ? 'Within one cent'
      : usd(difference) + (difference.micros > 0 ? ' more' : ' less')
  $('estimate').textContent =
    'Model per review · Current ' + usd(current) + ' · Proposed ' + usd(proposed) + ' · ' + change
}
$('rates').oninput = estimate
$('lens').onchange = () => choose(index)
let decision = ''
function restartCase() {
  decision = ''
  started = false
  choose(0)
}
$('trycase').onclick = () => {
  $('scenario').hidden = false
  $('trycase').hidden = true
  restartCase()
  $('receipts').focus()
}
$('receipts').onchange = restartCase
$('approach').onchange = () => {
  decision = ''
  started = false
  choose(index)
}
$('original').onclick = () => {
  $('scenario').hidden = true
  $('trycase').hidden = false
  restartCase()
  $('trycase').focus()
}
for (const action of ['retain', 'reject'])
  $(action).onclick = () => {
    decision = action
    choose(4)
    $('story').focus()
  }
let speaking
function silence() {
  if (speaking) {
    speaking.onend = speaking.onerror = null
    window.speechSynthesis.cancel()
    speaking = undefined
  }
  $('listen').textContent = 'Narrate from here'
  $('voiceState').textContent = ''
}
$('listen').onclick = () => {
  if (speaking) return silence()
  pause()
  const voice = window.speechSynthesis?.getVoices().find((v) => v.localService && /^en[-_]/i.test(v.lang))
  if (!voice) {
    $('voiceState').textContent = 'No local English voice. Read the text below.'
    return
  }
  if (index === model.route.length - 1) choose(0)
  narrate(voice)
}
function narrate(voice) {
  if ($('operations').hidden || !$('asof').value || document.hidden) return
  const text = [
    $('story').querySelector('strong'),
    $('story').querySelector('p'),
    $('evidence').querySelector('strong'),
    $('evidence').querySelector('p'),
    $('evidence').querySelector('small'),
  ]
    .filter(Boolean)
    .map((el) => el.innerText)
    .join('. ')
  const utterance = new SpeechSynthesisUtterance((index === 0 ? 'Synthetic case. ' : '') + text)
  utterance.voice = voice
  utterance.lang = voice.lang
  utterance.onend = () => {
    if (utterance !== speaking) return
    speaking = undefined
    if (index + 1 < model.route.length) {
      choose(index + 1)
      narrate(voice)
    } else silence()
  }
  utterance.onerror = () => {
    speaking = undefined
    silence()
    $('voiceState').textContent = 'Speech unavailable. Read the text below.'
  }
  speaking = utterance
  $('listen').textContent = 'Stop reading'
  window.speechSynthesis.speak(utterance)
}
$('operate').onclick = () => {
  $('operations').hidden = !$('operations').hidden
  $('asof').selectedIndex = 0
  restartCase()
}
$('asof').onchange = () => choose(index)
function choose(i, manual = true) {
  silence()
  const operating = !$('operations').hidden
  const observation =
    operating &&
    operatingStop(
      model,
      STUDY.operation,
      { environment: 'Training sandbox', allowed: !!$('asof').value, at: $('asof').value },
      i,
    )
  $('operate').hidden = model !== companies[0] || !$('scenario').hidden
  $('operate').textContent = operating ? 'Exit replay' : 'Follow a case'
  $('trycase').hidden = operating || model !== companies[0] || !$('scenario').hidden
  $('listen').disabled = !observation
  $('evidence').hidden = !observation
  $('evidence').replaceChildren()
  if (observation) {
    const { asset, mark, observed, coverage, scope } = observation
    $('evidence').append(
      make('strong', asset.plan + ' · ' + asset.state),
      make('p', asset.note),
      make('small', observed + ' · ' + mark),
      make('small', coverage + ' · ' + scope),
    )
    const sequence = make('details', '')
    const list = make('ol', '')
    for (const event of observation.timeline) {
      const item = make('li', '')
      item.append(make(event.selected ? 'strong' : 'span', event.time + ' · ' + event.label))
      if (event.selected) item.prepend('This step · ')
      list.append(item)
    }
    sequence.append(
      make('summary', 'Inspect case history'),
      make('p', observation.result),
      make('small', 'Recorded order · UTC. Timestamps show sequence, not labor time.'),
      list,
    )
    $('evidence').append(sequence)
    if (!TRIAL && observation.canPropose) {
      const section = make('details', '')
      const download = make('button', 'Download proposed blueprint')
      download.onclick = () => {
        if (!download.isConnected || !$('asof').value || $('operations').hidden) return
        const url = URL.createObjectURL(new Blob([STUDY.proposal], { type: 'application/json' }))
        const link = make('a', '')
        link.href = url
        link.download = 'review-receipt-checks.blueprint.json'
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 30000)
      }
      section.append(
        make('summary', 'Try a design change'),
        make(
          'p',
          'Show the last lookup time and receipt references. Keep the fresh check and AP approval. Compare review time before adopting this idea.',
        ),
        download,
        make(
          'p',
          'In Composer, choose Blueprint library → Import JSON. Review this modified sample, add it as a new local copy, then choose Edit diagram and select the receipt step. The source stays unchanged.',
        ),
      )
      $('evidence').append(section)
    }
    if (i === 4) $('evidence').append(make('small', 'Business measure · ' + STUDY.operation.metric))
    if (i === 4) {
      const back = make('button', 'Trace to receipt checks')
      back.onclick = () => {
        choose(0)
        $('story').focus()
      }
      $('evidence').append(back)
    }
  }
  const sim = !$('scenario').hidden
  if (sim && !decision && i > 3) i = 3
  if (sim && i === 3 && !decision) manual = true
  index = i
  if (manual) pause()
  const step = model.route[i]
  const assisted = $('approach').value === 'assisted'
  const [role, title, detail] = sim ? replay(STUDY.short, $('receipts').value, assisted, decision)[i] : []
  const s = operating
    ? {
        ...step,
        title: observation ? observation.title : 'Evidence unavailable',
        detail: observation
          ? observation.detail
          : 'Check the sample date and access. No observation is shown.',
      }
    : sim
      ? { ...step, role, title, detail }
      : step
  const lens = $('lens').value
  const controls = [
    'Check for duplicate or reversed receipts.',
    'A matching quantity alone cannot authorize payment.',
    'A recommendation gives no authority to post.',
    'Keep the preparer separate from the reviewer.',
    'Check the recorded decision before counting an outcome.',
  ]
  $('comparison').hidden = !sim || !['cost', 'combined'].includes(lens)
  if (!$('comparison').hidden) estimate()
  if (sim && lens === 'risk') s.detail = controls[index]
  if (sim && ['people', 'both', 'combined'].includes(lens) && (i === 1 || i === 2)) {
    const other = replay(STUDY.short, $('receipts').value, !assisted, '')[i]
    s.detail +=
      '\n' +
      (assisted ? 'Current' : 'Proposed') +
      ' · ' +
      other[0] +
      ' · ' +
      (i === 1 ? other[2].split('.')[0] : other[1]) +
      '.'
  }
  if (sim && lens === 'both') s.detail += '\nControl · ' + controls[index]
  if (sim && lens === 'cost') s.detail = 'Illustrative USD costs for the entire review. No measured savings.'
  const waiting = sim && !decision && i === 3
  const announceDecision = waiting && $('review').hidden
  $('review').hidden = !waiting
  if (announceDecision) $('story').focus()
  $('open').hidden = sim
  $('dates').hidden = operating || sim || source !== companies[0]
  $('trace').hidden = operating || sim || !$('timeline').hidden || !source.route.length
  for (const id of ['stations', 'pins', 'route']) {
    if (model !== companies[0]) break
    const node = $(id).children[2]
    const label = sim && !assisted ? 'Analyst review' : 'Agent review'
    node.firstChild.textContent = (id === 'pins' ? '' : '3. ') + label
    if (id === 'route')
      $(id).children[1].querySelector('span').textContent =
        sim && !assisted ? 'AP analyst' : model.route[1].role
    if (id === 'route')
      node.querySelector('span').textContent = sim && !assisted ? 'AP analyst' : model.route[2].role
  }
  for (const id of ['stations', 'pins', 'route']) {
    Array.from($(id).children).forEach((button, k) =>
      button.setAttribute('aria-current', String(Number(button.dataset.index ?? k) === index)),
    )
  }
  $('story').replaceChildren(
    make(
      'small',
      i +
        1 +
        ' of ' +
        model.route.length +
        ' · ' +
        (sim && !assisted && index === 2 ? 'Analyst review' : s.name) +
        ' / ' +
        s.role +
        (s.shared ? ' · ' + shared.name : ''),
    ),
    make(
      'strong',
      (sim ? (assisted ? 'Proposed · ' : 'Current · ') : s.change ? s.change + ' · ' : '') + s.title,
    ),
    make('p', s.detail),
  )
  if (model.layout) {
    $('trace').textContent = source.route.some((t) => t.key === s.key)
      ? 'Guided overview'
      : 'Restart overview'
    const container = renderer ? $('stations') : $('flat')
    const active = container.querySelector('[aria-current=true]')
    if (active) {
      const box = container.getBoundingClientRect(),
        row = active.getBoundingClientRect()
      if (row.bottom > box.bottom || row.top < box.top)
        container.scrollTop += row.top - box.top - (box.height - row.height) / 2
    }
  }
  $('branches').replaceChildren()
  $('play').hidden = $('next').hidden = !!model.layout || waiting
  $('prev').disabled = model.layout ? !history.length : i === 0
  if (model.layout) {
    for (const [branch, link] of s.links.entries()) {
      const destination = model.route.findIndex((t) => t.id === link.to)
      const b = make('button', link.label + ' → ' + (destination + 1))
      b.title = model.route[destination].title
      b.dataset.branch = branch
      b.onclick = () => {
        history.push(index)
        choose(destination)
        $('story').focus()
      }
      $('branches').append(b)
    }
    if (!s.links.length) {
      const b = make('button', 'Start again')
      b.onclick = () => {
        history = []
        choose(0)
        $('story').focus()
      }
      $('branches').append(b)
    }
  }
  $('next').disabled = i === model.route.length - 1
  renderer?.scenario(sim && !assisted, sim && $('receipts').value === 'split')
  renderer?.select(index, Boolean(timer))
}
function pause() {
  clearInterval(timer)
  timer = undefined
  $('play').textContent =
    started && index < model.route.length - 1 ? 'Resume tour' : started ? 'Replay tour' : 'Play tour'
  renderer?.select(index, false)
}
$('play').onclick = () => {
  silence()
  if (timer) return pause()
  if (!$('scenario').hidden && (!started || index === model.route.length - 1)) decision = ''
  const from = started && index < model.route.length - 1 ? index : 0
  started = true
  timer = setInterval(() => {
    if (index + 1 === model.route.length) return pause()
    choose(index + 1, false)
  }, 6500)
  $('play').textContent = 'Pause tour'
  choose(from, false)
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    silence()
    pause()
  }
})
$('prev').onclick = () => choose(model.layout ? history.pop() : index - 1)
$('next').onclick = () => choose(index + 1)
$('open').onclick = () => {
  silence()
  pause()
  $('list').replaceChildren()
  $('title').textContent = model.name + ' · Blueprint v' + model.revision
  $('context').textContent = model.company + ' · ' + model.unmapped.length + ' steps outside tour'
  for (const n of model.nodes) {
    const row = make('li', n.label)
    const stop = model.route.find((s) => s.key === n.key)
    if (n.key === model.route[index].key) {
      row.className = 'active'
      row.setAttribute('aria-current', 'step')
      row.tabIndex = -1
    }
    row.append(make('small', n.kind + ' · ' + n.lane + ' · ' + (stop ? stop.name : 'Outside tour')))
    for (const e of model.edges.filter((e) => e.from === n.id))
      row.append(make('small', (e.label || 'Next') + ' → ' + model.nodes.find((n) => n.id === e.to).label))
    $('list').append(row)
  }
  dialog.showModal()
  $('list').querySelector('.active').focus()
}
$('close').onclick = () => dialog.close()
function mode(flat) {
  pause()
  renderer?.dispose()
  renderer = undefined
  if (!flat && !failed) {
    try {
      renderer = mount(canvas, source === companies[1], jump, model.layout ? model : null)
    } catch {
      failed = true
    }
  }
  $('visit').hidden = !renderer || source !== companies[0] || Boolean(model.layout)
  $('visit').setAttribute('aria-pressed', 'false')
  $('tools').hidden = $('pins').hidden = canvas.hidden = !renderer
  $('flat').hidden = Boolean(renderer)
  $('stations').hidden = !renderer
  $('change').disabled = failed
  $('change').textContent = renderer ? 'Show 2D' : failed ? '2D active' : 'Show 3D'
  $('notice').textContent = failed
    ? '3D unavailable. Your place in the tour is preserved.'
    : model.layout
      ? 'Choose a step to explore its paths.'
      : 'Same five stops as the 3D view. Use Next to follow the example.'
  choose(index)
}
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault()
  failed = true
  mode(true)
})
$('change').onclick = () => mode(Boolean(renderer))
$('visit').onclick = () => {
  const active = $('visit').getAttribute('aria-pressed') !== 'true'
  $('visit').setAttribute('aria-pressed', String(active))
  renderer?.visit(active)
}
$('reset').onclick = () => {
  $('visit').setAttribute('aria-pressed', 'false')
  renderer?.reset()
}
$('rotate').onclick = () => renderer?.rotate()
function jump(i) {
  if (model.layout && i !== index) history.push(index)
  choose(i)
}
$('trace').onclick = () => load(!renderer, !model.layout, model.route[index].key)
$('when').max = snapshots.length - 1
function summarize() {
  const position = $('when').valueAsNumber
  const current = snapshots[position],
    prior = snapshots[position - 1]
  const enterprise = $('scope').value === 'Enterprise'
  const title = current.date + ' · ' + model.company + ' · v' + model.revision
  $('when').setAttribute('aria-valuetext', title)
  const changes = model.route.filter((s) => s.change)
  const info = prior
    ? 'Compared with v' +
      prior.model.revision +
      ' · ' +
      changes.filter((s) => s.change === 'Added').length +
      ' added · ' +
      model.removed.length +
      ' removed · ' +
      changes.filter((s) => s.change === 'Links changed').length +
      ' steps with changed links'
    : 'Initial sample design'
  const text = enterprise
    ? current.members.length +
      ' companies · ' +
      current.members
        .map(
          (id) =>
            companies.find((c) => c.scope[0] === id).company +
            (prior && !prior.members.includes(id) ? ' (added)' : ''),
        )
        .join(', ')
    : [
        ...changes.filter((s) => s.change === 'Added').map((s) => 'Added ' + s.title),
        ...model.removed.map((label) => 'Removed ' + label),
      ].join(' · ')
  $('summary').replaceChildren(
    make('strong', title),
    make('small', info),
    make('small', text || 'Sample dates describe designs only. No deployment evidence.'),
  )
}
$('scope').onchange = summarize
$('dates').onclick = () => {
  const open = $('timeline').hidden
  $('scope').selectedIndex = 0
  $('when').value = '0'
  load(!renderer, open, model.route[index].id, open)
  if (open) $('when').focus()
}
$('when').oninput = () => load(!renderer, true, model.route[index].id, true)
function load(flat, all = false, selected, past = false) {
  const previousPose = past && !$('timeline').hidden ? renderer?.pose() : undefined
  const next = companies[$('company').selectedIndex]
  pause()
  // Detach before the new selection can index a different set of 3D stations.
  renderer?.dispose()
  renderer = undefined
  source = next
  decision = ''
  $('scenario').hidden = true
  $('operations').hidden = true
  $('asof').selectedIndex = 0
  $('trycase').hidden = source !== companies[0] || all
  history = []
  $('timeline').hidden = !past
  $('dates').textContent = past ? 'Return to baseline' : 'Design history'
  model = past ? revisions[$('when').valueAsNumber] : all || !next.route.length ? trace(next) : next
  if (past) summarize()
  index = Math.max(
    0,
    model.route.findIndex((s) => s.key === selected || s.id === selected),
  )
  $('trace').hidden = !source.route.length
  $('trace').textContent = model.layout ? 'Guided overview' : 'Trace all steps'
  $('team').hidden = !!model.layout
  started = false
  $('area').textContent = model.area
  $('process').textContent = model.name
  $('rev').textContent =
    'Blueprint v' +
    model.revision +
    ' · ' +
    (model.layout
      ? model.route.length + ' steps'
      : model === companies[0]
        ? 'Illustrative site'
        : 'Virtual team')
  for (const id of ['stations', 'pins', 'route']) {
    $(id).replaceChildren(
      ...model.route.map((s, i) => {
        const button = make(
          'button',
          model.layout
            ? i + 1 + '. ' + (id === 'pins' ? s.name : s.title)
            : id === 'pins'
              ? s.name
              : i + 1 + '. ' + s.name,
        )
        if (s.change) {
          button.dataset.change = s.change
          button.textContent =
            (id === 'pins' ? (s.change === 'Added' ? '+ ' : 'Δ ') : s.change + ' · ') + button.textContent
        }
        if (past && id === 'route') {
          button.dataset.slot = s.slot
          button.dataset.index = i
        }
        if (id === 'pins') button.tabIndex = -1
        if (id === 'route') button.append(make('span', s.role))
        button.onclick = () => jump(i)
        return button
      }),
    )
  }
  $('route').classList.toggle('fixed', past)
  if (past) {
    const slots = Array.from($('route').children).sort((a, b) => a.dataset.slot - b.dataset.slot)
    const cells = []
    for (const button of slots) {
      while (cells.length < Number(button.dataset.slot)) {
        const space = make('div', '')
        space.setAttribute('aria-hidden', 'true')
        space.dataset.index = -1
        cells.push(space)
      }
      cells.push(button)
    }
    $('route').replaceChildren(...cells)
  }
  mode(flat)
  renderer?.restore(previousPose)
}
companies.forEach((c) => $('company').add(new Option(c.company, c.scope[0])))
$('company').onchange = () => load(!renderer)
if (!TRIAL) {
  const group = $('campus')
  const rows = campus(companies, shared, STUDY.capabilities)
  const scene = $('group-scene')
  let dispose
  $('enterprise').hidden = false
  $('back-company').onclick = () => group.close()
  group.onclose = () => {
    dispose?.()
    dispose = undefined
    scene.replaceChildren()
    scene.hidden = true
  }
  $('enterprise').onclick = () => {
    silence()
    pause()
    $('group-description').textContent =
      'Baseline designs · ' +
      members.map((m) => m.company).join(' and ') +
      ' share a review team. Approval stays with each company.'
    $('group-list').replaceChildren(
      ...rows.map((r) => {
        const panel = make('div', '')
        if (source.scope[0] === r.id) panel.setAttribute('aria-current', 'true')
        panel.append(
          make('h3', r.company),
          make('small', r.area + ' · v' + r.revision),
          make('strong', r.capability),
          make('span', r.process),
          make(
            'small',
            r.total + ' steps · ' + (r.outside === r.total ? 'Self-guided' : r.outside + ' outside tour'),
          ),
        )
        const drill = (name, all, key, container = panel) => {
          const b = make('button', name)
          b.setAttribute('aria-label', name + ' · ' + r.company)
          b.onclick = () => {
            group.close()
            $('company').value = r.id
            load(!renderer, all, key)
            $('story').focus()
          }
          container.append(b)
        }
        if (r.extra.length) {
          const details = make('details', '')
          details.append(make('summary', r.outside === r.total ? 'Find a step' : 'Steps outside the tour'))
          for (const step of r.extra) drill(step.title, true, step.key, details)
          panel.append(details)
        }
        if (r.review) drill('Visit shared review', false, r.review)
        drill('Trace all steps', true)
        return panel
      }),
    )
    if (renderer && innerWidth > 740) {
      const image = document.createElement('canvas')
      image.setAttribute('aria-hidden', 'true')
      image.onwebglcontextlost = () => {
        scene.hidden = true
      }
      scene.replaceChildren(image)
      try {
        dispose = drawCampus(image, rows, source.scope[0])
        scene.hidden = false
      } catch {
        scene.hidden = true
      }
    }
    group.showModal()
  }
}
if (TRIAL) trial({ model: companies[0], load, flat: () => !renderer, pause })
else load(reduce.matches || innerWidth < 680)
