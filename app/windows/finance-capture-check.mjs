import { expect } from '@playwright/test'

// Observe a synthetic fixture only. Report the channel if a marker escapes,
// never include the message, request, or private file in the failure output.
export function watchFinanceCapture(page, server) {
  const failures = new Set()
  const markers = /example\.operations\.dynamics\.com|Private[ +](name|department|structure|error)|capture\.json|finance-test-etag/i
  function check(channel, value) {
    let text = String(value)
    try { text = decodeURIComponent(text) } catch { /* plain diagnostic text */ }
    if (markers.test(text)) failures.add(channel)
  }
  const consoleMessage = message => check('browser console', message.text())
  const pageError = error => check('browser error', error.message)
  const serverLog = stream => {
    let tail = ''
    const inspect = data => {
      const message = tail + data.toString()
      check('server output', message)
      tail = message.slice(-128)
    }
    stream.on('data', inspect)
    return () => stream.off('data', inspect)
  }
  const stopOutput = [serverLog(server.stdout),serverLog(server.stderr)]
  const request = req => {
    const url = new URL(req.url())
    if (url.protocol === 'blob:' || url.protocol === 'data:') return
    if (url.origin !== 'http://127.0.0.1:48966') failures.add('external request')
    if (req.method() !== 'GET') failures.add('non-read request')
    if (url.pathname.includes('/studio/') || url.pathname.includes('/analytics')) failures.add('connected service')
    check('request', [req.url(), JSON.stringify(req.headers()), req.postData()].join(' '))
  }
  const socket = () => failures.add('socket')
  page.on('request', request)
  page.on('console', consoleMessage)
  page.on('pageerror', pageError)
  page.on('websocket', socket)
  return async portable => {
    check('portable rules', JSON.stringify(portable))
    check('browser storage', JSON.stringify(await page.context().storageState({indexedDB:true})))
    check('session storage', await page.evaluate(() => JSON.stringify(sessionStorage)))
    page.off('request', request)
    page.off('console', consoleMessage)
    page.off('pageerror', pageError)
    page.off('websocket', socket)
    for (const stop of stopOutput) stop()
    expect([...failures], 'Finance capture privacy').toEqual([])
    console.log('Finance capture privacy and portable rules passed')
  }
}

// Cancel in the initiating task, before Edge can deliver a file load event.
export async function cancelPair(page, packaged = false) {
  const result = await page.evaluate(async isPackage => {
    const read = FileReader.prototype.readAsArrayBuffer
    const state = { started: 0, stopped: 0 }
    const click = text => [...document.querySelectorAll('.finance-snapshot button')]
      .find(b => b.textContent === text).click()
    try {
      FileReader.prototype.readAsArrayBuffer = function(file) {
        this.addEventListener('abort', () => state.stopped++)
        state.started++
        return read.call(this, file)
      }
      click(isPackage ? 'Review Finance package' : 'Review Finance settings')
      click(isPackage ? 'Clear Finance package' : 'Clear Finance exports')
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return state
    } finally {
      FileReader.prototype.readAsArrayBuffer = read
    }
  }, packaged)
  const readers = packaged ? 1 : 2
  expect(result).toEqual({started:readers, stopped:readers})
  const form = page.locator('.finance-snapshot')
  await expect(form).not.toContainText('Reading files')
  await expect(form).not.toContainText('Choose a valid UTF-8')
  await expect(form).not.toContainText('Unsupported Finance package')
  await expect(form.getByRole('button',{name:'Download private snapshot'})).toHaveCount(0)
}
