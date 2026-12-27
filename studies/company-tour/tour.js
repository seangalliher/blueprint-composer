import { mount } from './render.js'
const { companies, shared } = STUDY
const $ = (id) => document.getElementById(id)
const dialog = document.querySelector('dialog'),
  canvas = document.querySelector('canvas')
const make = (tag, text) => {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}
let model,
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
function choose(i, manual = true) {
  if (manual) pause()
  index = i
  const s = model.route[i]
  for (const id of ['stations', 'pins', 'route']) {
    Array.from($(id).children).forEach((button, k) =>
      button.setAttribute('aria-current', String(k === index)),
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
        s.name +
        ' / ' +
        s.role +
        (s.shared ? ' · ' + shared.name : ''),
    ),
    make('strong', s.title),
    make('p', s.detail),
  )
  $('prev').disabled = i === 0
  $('next').disabled = i === model.route.length - 1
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
  if (timer) return pause()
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
  if (document.hidden) pause()
})
$('prev').onclick = () => choose(index - 1)
$('next').onclick = () => choose(index + 1)
$('open').onclick = () => {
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
      renderer = mount(canvas, model === companies[1], choose)
    } catch {
      failed = true
    }
  }
  $('tools').hidden = $('pins').hidden = canvas.hidden = !renderer
  $('flat').hidden = Boolean(renderer)
  $('stations').hidden = !renderer
  $('change').disabled = failed
  $('change').textContent = renderer ? 'Show 2D' : failed ? '2D active' : 'Show 3D'
  $('notice').textContent = failed
    ? '3D unavailable. Your place in the tour is preserved.'
    : 'Same five stops as the 3D view. Use Next to follow the example.'
  choose(index)
}
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault()
  failed = true
  mode(true)
})
$('change').onclick = () => mode(Boolean(renderer))
$('reset').onclick = () => renderer?.reset()
$('rotate').onclick = () => renderer?.rotate()
function load(flat) {
  const next = companies[$('company').selectedIndex]
  pause()
  model = next
  index = 0
  started = false
  $('area').textContent = model.area
  $('process').textContent = model.name
  $('rev').textContent =
    'Blueprint v' + model.revision + ' · ' + (model === companies[0] ? 'Illustrative site' : 'Virtual team')
  for (const id of ['stations', 'pins', 'route']) {
    $(id).replaceChildren(
      ...model.route.map((s, i) => {
        const button = make('button', id === 'pins' ? s.name : i + 1 + '. ' + s.name)
        if (id === 'pins') button.tabIndex = -1
        if (id === 'route') button.append(make('span', s.role))
        button.onclick = () => choose(i)
        return button
      }),
    )
  }
  mode(flat)
}
companies.forEach((c) => $('company').add(new Option(c.company, c.scope[0])))
$('company').onchange = () => load(!renderer)
load(reduce.matches || innerWidth < 680)
