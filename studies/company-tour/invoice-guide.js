// Optional guidance for the pinned public invoice example only.
export function invoiceGuide({ el, counts, inspect, restore, locate, snapshot, begin }) {
  const panel = el('guide')
  const launch = el('guideLaunch')
  const action = el('guideAction')
  const exit = el('guideExit')
  const placeholder = el('find').placeholder
  const key = 'summit-pumps.invoice-guide.v1'
  let step = -1,
    saved,
    target,
    seen = false
  try {
    seen = localStorage.getItem(key) === 'seen'
  } catch {
    /* session only */
  }

  const steps = [
    [
      'finance',
      'The supplier billed ten pumps. Receipts show eight. Select Finance to find the team investigating the gap.',
      'Find Finance',
    ],
    [
      'resolve',
      'Accounts payable is in Finance. Search for “invoice exceptions” in Company model and open Resolve invoice exceptions.',
      'Go to search',
    ],
    ['review', 'This process requires a workflow. Select Invoice review in Connections.', 'Find workflow'],
    [
      'discrepancy-analyst',
      'The workflow uses a review screen and an agent. Open Discrepancy analyst in Connections.',
      'Find analyst',
    ],
    [
      'discrepancy-analyst',
      'The analyst compares the order, invoice and receipts. Select Moment 4 under Evidence to read its recommendation.',
      'Find evidence',
    ],
    [
      'invoice-approval',
      'Receiving confirmed a second delivery of two pumps. The analyst recommends documenting the split. Use Next moment to see who decides.',
      'Find next moment',
    ],
    [
      'ap-owner',
      'The recommendation needs human review. Follow Decision by in Connections to the AP owner.',
      'Find reviewer',
    ],
  ]
  function clear() {
    el('find').placeholder = placeholder
    if (target) {
      target.removeAttribute('aria-describedby')
      target.removeAttribute('data-guided')
      target = undefined
    }
  }
  function mark() {
    clear()
    if (step < 0 || step >= steps.length) return
    const { id, index, spatial } = inspect()
    const wanted = steps[step][0]
    if (step === 0)
      target = spatial
        ? Array.from(el('pins').children).find((b) => b.textContent === 'Finance')
        : el('drawing').querySelector('[data-object="finance"]')
    else if (step === 1) {
      target = el('find')
      target.placeholder = 'Search for invoice exceptions'
    } else if (step === 4) target = id === wanted && el('evidence').querySelector('button')
    else if (step === 5) target = index === 3 && el('next')
    else target = el('links').querySelector('[data-object="' + wanted + '"]')
    if (target) {
      target.setAttribute('aria-describedby', 'guideText')
      target.dataset.guided = 'true'
    }
  }
  function render() {
    panel.hidden = false
    launch.hidden = true
    const done = step === steps.length
    el('guideCount').textContent = done
      ? 'Review traced'
      : 'Invoice guide · ' + (step + 1) + ' / ' + steps.length
    el('guideText').textContent = done
      ? 'The AP owner can keep the draft or investigate further. Payment stays on hold. This model gives nobody permission to release it.'
      : steps[step][1]
    action.textContent = done ? 'Keep exploring' : steps[step][2]
    exit.textContent = 'Return to my view'
    mark()
    action.focus()
    panel.scrollIntoView({ block: 'nearest' })
  }
  function hide() {
    counts.guideExit()
    clear()
    panel.hidden = true
    step = -1
    saved = undefined
    launch.hidden = false
    launch.textContent = seen ? 'Replay guide' : 'Invoice guide'
  }
  function remember() {
    seen = true
    try {
      localStorage.setItem(key, 'seen')
    } catch {
      /* storage is optional */
    }
  }
  function finish(back) {
    const previous = saved
    remember()
    hide()
    if (previous && back) restore(previous)
    launch.focus()
  }
  function start() {
    remember()
    counts.guideStart()
    saved = snapshot()
    step = 0
    locate({ moment: 0, object: begin() })
    render()
  }
  launch.onclick = start
  action.onclick = () => {
    if (step < 0) return start()
    if (step === steps.length) return finish(false)
    if (!target) {
      if (step === 5 || step === 6) locate({ moment: step - 2 })
      else if (step > 1) locate({ object: steps[step - 1][0] })
    }
    mark()
    target?.focus()
    target?.scrollIntoView({ block: 'center' })
  }
  exit.onclick = () => finish(true)
  document.addEventListener('keydown', (e) => {
    if (!panel.hidden && e.key === 'Escape' && !e.defaultPrevented && e.target !== el('find')) {
      e.preventDefault()
      finish(true)
    }
  })
  return {
    active: () => step >= 0 && step < steps.length,
    reset(enabled, offer = false) {
      hide()
      launch.hidden = !enabled
      if (!enabled || !offer || seen) return
      panel.hidden = false
      launch.hidden = true
      el('guideCount').textContent = 'Optional walkthrough'
      el('guideText').textContent =
        'Why is this invoice on hold? Follow the evidence from Finance to the AP owner.'
      action.textContent = 'Trace the invoice'
      exit.textContent = 'Dismiss'
    },
    update(manual, event) {
      if (step < 0 || step >= steps.length) return
      const { id, index } = inspect()
      const matched =
        id === steps[step][0] &&
        (step !== 1 || el('find').value.trim()) &&
        (step !== 4 || (event === 'evidence' && index === 3)) &&
        (step !== 5 || index === 4)
      if (manual && matched) {
        step++
        counts.guideStep(step)
        render()
      } else mark()
    },
  }
}
