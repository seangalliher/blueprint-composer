;(() => {
  const system = window.matchMedia('(prefers-color-scheme: dark)')
  const root = document.documentElement
  const param = new URLSearchParams(window.location.search).get('theme')
  const key = 'composer.appearance.v1'
  let mode = 'system'
  let palette = 'graphite'
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '{}')
      mode = ['light','dark'].includes(saved?.mode) ? saved.mode : 'system'
      palette = ['blueprint','forest'].includes(saved?.palette) ? saved.palette : 'graphite'
    } catch { /* A restricted browser can still preview choices. */ }
  }
  function apply() {
    root.dataset.mode = mode
    root.dataset.palette = palette
    root.dataset.theme = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode
  }
  load()
  if (param === 'light' || param === 'dark') mode = param
  apply()
  system.addEventListener('change', apply)
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) { load(); apply() }
  })
  window.addEventListener('composer-appearance', event => {
    const next = event.detail
    if (!['light','dark','system'].includes(next?.mode) || !['blueprint','graphite','forest'].includes(next?.palette)) return
    mode = next.mode
    palette = next.palette
    apply()
    try {
      localStorage.setItem(key, JSON.stringify({ mode, palette }))
      delete root.dataset.temporaryAppearance
    } catch { root.dataset.temporaryAppearance = 'true' }
  })
})()
