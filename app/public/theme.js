;(() => {
  const param = new URLSearchParams(window.location.search).get('theme')
  const preferred = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  const theme = param === 'light' || param === 'dark' ? param : preferred
  document.documentElement.setAttribute('data-theme', theme)
})()
