import { prepareStory } from './story.mjs'
import summit from './summit.story.json'
import west from './west.story.json'

export function storyPlayer(el, current, focusObject, stopCase, counts) {
  let generation = 0,
    story,
    index = 0,
    remaining = 0,
    grace = 0,
    started,
    duration,
    timer
  let audio,
    url,
    utterance,
    rate = 1,
    playing = false,
    done = false
  const panel = el('stories'),
    run = el('narrate'),
    note = el('audioNote')
  const speech = window.speechSynthesis
  function clearMedia() {
    if (audio) {
      audio.onerror = null
      audio.pause()
      URL.revokeObjectURL(url)
      audio = null
    }
    if (utterance) {
      utterance.onend = utterance.onerror = null
      utterance = null
      speech.cancel()
    }
  }
  function pause() {
    if (!playing) return
    playing = false
    clearTimeout(timer)
    remaining = Math.max(0, remaining - (performance.now() - started) * rate)
    audio?.pause()
    if (utterance) speech.pause()
    run.textContent = 'Resume story'
  }
  function clear() {
    generation++
    pause()
    clearMedia()
    story = null
    el('returnStop').hidden = true
    el('reviewStop').hidden = true
    el('reader').hidden = true
    el('storyStatus').textContent = ''
    el('storyFiles').value = ''
  }
  function show(n) {
    pause()
    clearMedia()
    done = false
    grace = 0
    index = n
    el('returnStop').hidden = true
    el('reviewStop').hidden = el('package').hidden
    const stop = story.stops[n]
    duration = remaining = stop.seconds * 1000
    el('stopNumber').textContent =
      'Stop ' + (n + 1) + ' of ' + story.stops.length + ' · ' + stop.seconds + ' s'
    el('stopText').textContent = stop.text
    el('caption').textContent = stop.caption
    el('caption').lang = el('stopText').lang = story.doc.language
    el('priorStop').disabled = n === 0
    el('nextStop').disabled = n === story.stops.length - 1
    run.textContent = 'Play story'
    note.textContent = story.audio.has(stop) ? 'Local recording available.' : 'Captions available.'
    const credit = (x) => x.author + ' · ' + x.license
    el('storyCredit').textContent =
      credit(story.doc) + (stop.audio ? ' · Recording by ' + credit(stop.audio) : '')
  }
  function advance() {
    pause()
    if (index + 1 === story.stops.length) {
      clearMedia()
      done = true
      run.textContent = 'Replay story'
    } else {
      show(index + 1)
      play()
    }
  }
  function sound() {
    const stop = story.stops[index]
    if (el('silent').checked) {
      clearMedia()
      note.textContent = 'Muted · captions on'
      return
    }
    if (story.audio.has(stop)) {
      if (!audio) {
        url = URL.createObjectURL(story.audio.get(stop))
        audio = new Audio(url)
        audio.onerror = () => {
          counts.failure()
          note.textContent = 'Recording unavailable. Read the caption.'
        }
      }
      const player = audio
      audio.playbackRate = rate
      audio.currentTime = (duration - remaining) / 1000
      note.textContent = 'Local recording'
      audio.play().catch(() => {
        if (player === audio && playing) counts.failure()
        if (player === audio && playing) note.textContent = 'Recording unavailable. Read the caption.'
      })
      return
    }
    if (utterance) {
      speech.resume()
      return
    }
    const voice = speech
      ?.getVoices()
      .find((v) => v.localService && v.lang.toLowerCase() === story.doc.language.toLowerCase())
    if (!voice || stop.audio) {
      note.textContent = 'No matching audio. Read the caption.'
      return
    }
    utterance = new SpeechSynthesisUtterance(stop.caption)
    utterance.lang = story.doc.language
    utterance.voice = voice
    utterance.rate = rate
    utterance.onend = () => {
      utterance = null
    }
    utterance.onerror = () => {
      counts.failure()
      utterance = null
      note.textContent = 'Local voice unavailable. Read the caption.'
    }
    note.textContent = 'Device voice · ' + voice.name
    speech.resume()
    speech.speak(utterance)
  }
  function finishStop() {
    if (!playing) return
    // Allow slower device voices to finish. A stalled audio driver cannot trap the tour.
    if ((utterance || (audio && !audio.paused && !audio.ended)) && grace < 120) {
      grace++
      timer = setTimeout(finishStop, 250)
      return
    }
    advance()
  }
  function play() {
    stopCase()
    if (done) show(0)
    focusObject(story.stops[index])
    started = performance.now()
    playing = true
    run.textContent = 'Pause story'
    counts.story(el('silent').checked)
    timer = setTimeout(finishStop, remaining / rate)
    try {
      sound()
    } catch {
      counts.failure()
      clearMedia()
      note.textContent = 'Audio unavailable. Read the caption.'
    }
  }
  async function open(files) {
    stopCase()
    clear()
    const token = generation
    const model = current()
    try {
      const docs = files?.filter((f) => f.name.endsWith('.json'))
      if (
        files &&
        (docs.length !== 1 ||
          docs[0].size > 65536 ||
          files.length > 33 ||
          files.some((f) => !f.name.endsWith('.json') && !f.name.endsWith('.wav')))
      )
        throw Error('Select one small JSON story and its WAV recordings.')
      const text = files
        ? await docs[0].text()
        : JSON.stringify([summit, west].find((s) => s.source === model.source))
      const result = await prepareStory(
        text,
        model,
        files?.filter((f) => f.name.endsWith('.wav')),
      )
      if (token !== generation || model !== current()) return
      if (result.skipped.length) counts.failure()
      story = result
      el('storyStatus').textContent = result.skipped.join(' ')
      el('storyTitle').textContent = result.doc.title
      el('reader').hidden = false
      show(0)
      run.focus()
    } catch (e) {
      if (token === generation) counts.failure()
      if (token === generation)
        el('storyStatus').textContent = e.name === 'Error' ? e.message : 'Story unavailable.'
    }
  }
  panel.ontoggle = () => {
    if (!panel.open) pause()
  }
  el('exampleStory').onclick = () => open()
  el('storyFiles').onchange = (e) => open([...e.target.files])
  el('storyRate').onchange = (e) => {
    const resume = playing
    pause()
    if (utterance) clearMedia()
    rate = Number(e.target.value)
    if (resume) play()
  }
  el('silent').onchange = () => {
    if (playing) {
      pause()
      play()
    } else clearMedia()
  }
  run.onclick = () => (playing ? pause() : play())
  function seek(delta) {
    stopCase()
    show(index + delta)
    focusObject(story.stops[index])
    run.focus()
  }
  el('reviewStop').onclick = () => {
    stopCase()
    focusObject(story.stops[index])
    el('returnStop').textContent = 'Return to stop ' + (index + 1)
    el('returnStop').hidden = false
    el('review').open = true
    el('scope').focus()
  }
  el('returnStop').onclick = () => {
    stopCase()
    el('review').open = false
    el('returnStop').hidden = true
    panel.open = true
    focusObject(story.stops[index])
    run.focus()
  }
  el('priorStop').onclick = () => seek(-1)
  el('nextStop').onclick = () => seek(1)
  el('endStory').onclick = () => {
    clear()
    panel.open = false
    panel.querySelector('summary').focus()
  }
  el('storyExport').onclick = () => {
    pause()
    const a = document.createElement('a')
    a.download = 'company.story.json'
    a.href = URL.createObjectURL(new Blob([JSON.stringify(story.doc)], { type: 'application/json' }))
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
  return {
    pause,
    reset(model, enabled) {
      clear()
      panel.open = false
      panel.hidden = !enabled
      el('exampleStory').hidden = ![summit, west].some((s) => s.source === model.source)
    },
  }
}
