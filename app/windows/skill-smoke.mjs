// Run after npm run build. Uses a disposable workspace.
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'collection-browser-'))
// Pass --installed to exercise the shipped runtime, API and UI without touching user data.
const installed = process.argv.includes('--installed')
const root = installed ? join(process.env.LOCALAPPDATA, 'ProcessBlueprintComposer', 'current') : ''
const runtime = installed ? join(root, 'runtime', 'node.exe') : process.execPath
const launch = (workspace) =>
  spawn(runtime, ['dist-server/index.js'], {
    cwd: installed ? join(root, 'app') : process.cwd(),
    env: {
      SYSTEMROOT: process.env.SYSTEMROOT,
      USERPROFILE: process.env.USERPROFILE,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      PORT: '48963',
      PBC_DESKTOP: '1',
      PBC_DATA_DIR: join(dir, workspace),
      PBC_DEV_ORIGINS: '',
    },
  })
let app
async function start(workspace) {
  app = launch(workspace)
  app.stderr.pipe(process.stderr)
  await Promise.race([
    once(app.stdout, 'data'),
    once(app, 'exit').then(() => {
      throw Error('Startup failed')
    }),
  ])
}
let browser
try {
  await start('source')
  browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => console.error(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), r.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto('http://127.0.0.1:48963/?view=portfolio')
  const field = (name) => page.getByLabel(name, { exact: true })
  const library = () => button('Blueprint library').click()
  const add = async () => {
    await field('Local owner role').fill('Finance')
    await page.getByRole('checkbox').check()
    await button('Add to my library').click()
    await expect(page.locator('.drawing-room .lane-board')).toBeVisible()
  }
  await library()
  await button('Community').click()
  await page.getByRole('button', { name: /Complete collection/ }).click()
  const cases = page.getByRole('combobox', { name: /Try a case/ })
  await expect(page.getByText(/Quantities differ/)).toBeVisible()
  await button('Return for investigation').click()
  await expect(page.getByText(/Returned to the investigator/)).toBeVisible()
  await cases.selectOption('2')
  await expect(page.getByText(/Quantities differ/)).toBeVisible()
  await cases.selectOption('1')
  await expect(page.getByText(/Quantities match/)).toBeVisible()
  await button('Keep draft').click()
  await expect(page.getByText(/Simulation only/)).toBeVisible()
  await expect(button('Edit diagram')).toHaveCount(0)

  await add()
  const handoff = async () => {
    await button('Process details').click()
    await page.locator('.pf-tabs').getByRole('button', { name: 'Agents' }).click()
    await page.locator('.skill-editor summary').first().click()
  }
  await handoff()

  const panel = page.locator('.skill-editor')
  await field('Portable name').fill('ap-invoice-check')
  await field('Business objects').fill('Invoice, order and product receipt')
  await field('Worked example and expected result').fill(
    '10 ordered and 8 received. Report two missing units and refer to AP.',
  )
  await button('Draft instructions from passage').click()
  await button('Save skill draft').click()
  await expect(button('Approve skill locally')).toBeDisabled()
  await field('Reviewer name').fill('Demo AP reviewer')
  await panel.getByRole('checkbox').check()
  await button('Approve skill locally').click()
  const { default: JSZip } = await import('jszip')
  const { readFileSync } = await import('node:fs')
  for (const title of ['SKILL.md', 'ERP Markdown', 'Cowork .skill', 'Dataverse ZIP']) {
    const download = page.waitForEvent('download')
    await button(title).click()
    const bytes = readFileSync(await (await download).path())
    let body = bytes.toString('utf8')
    if (title === 'Cowork .skill' || title === 'Dataverse ZIP') {
      const zip = await JSZip.loadAsync(bytes)
      expect(Object.keys(zip.files)).toEqual(['SKILL.md'])
      body = await zip.file('SKILL.md').async('string')
    }
    expect(body.startsWith(title === 'ERP Markdown' ? '## ' : '---')).toBe(true)
    expect(body).toContain('two missing units')
  }
  await page.reload()
  await handoff()
  await expect(panel).toContainText('4 exports prepared')
  await field('Guardrails').fill('Hold for investigation and require reviewer signoff.')
  await expect(button('Dataverse ZIP')).toHaveCount(0)
  await button('Save skill draft').click()
  await expect(button('Approve skill locally')).toBeDisabled()
  console.log('Document passage, manual review, four skill exports, reload and edit invalidation passed')
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.stdin.end()
    await once(app, 'exit')
  }
  rmSync(dir, { recursive: true, force: true })
}
