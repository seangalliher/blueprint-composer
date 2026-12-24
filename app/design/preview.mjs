import { mkdirSync } from 'node:fs'
import { build } from 'esbuild'
import fs from 'node:fs'
import { chromium } from '@playwright/test'
mkdirSync('build', { recursive: true })
const licenses = ['react', 'react-dom', 'scheduler', 'lucide-react']
  .map(
    (name) =>
      name +
      '\n' +
      fs.readFileSync(
        (process.env.PREVIEW_MODULES || 'node_modules') +
          '/' +
          name +
          '/LICENSE',
        'utf8',
      ),
  )
  .join('\n')
const js = (
  await build({
    entryPoints: ['design/company.jsx'],
    bundle: true,
    write: false,
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
).outputFiles[0].text
fs.writeFileSync(
  'build/Composer.html',
  '<!doctype html><html lang="en"><meta charset="utf-8"><title>Composer · Company model</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>' +
    fs.readFileSync('design/company.css') +
    fs.readFileSync('design/group.css') +
    '</style><div id="root"></div><script>' +
    js.replaceAll('</script', '<\\/script') +
    '</script><!--' +
    licenses.replaceAll('--', '—') +
    '--></html>',
)
const b = await chromium.launch({ channel: 'msedge' })
try {
  for (const width of [1366, 1600, 390]) {
    const p = await b.newPage({
      viewport: { width, height: width === 1366 ? 768 : 900 },
      deviceScaleFactor: width === 1600 ? 1 : 0.65,
    })
    p.setDefaultTimeout(2500)
    await p.goto(new URL('../build/Composer.html', import.meta.url).href)
    const click = (t) => p.getByRole('button', { name: t, exact: true }).click()
    const check = async () => {
      if (
        await p.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )
      )
        throw Error('overflow')
    }
    await check()
    await p.screenshot({
      path: 'build/company' + width + '.png',
      fullPage: true,
    })
    await p.getByRole('button', { name: /Group strategy/ }).click()
    await p.getByRole('button', { name: /Integrate Alpine Works/ }).click()
    await p.getByText('Transition lead · Transition plan').waitFor()
    await p.getByRole('button', { name: /View capabilities/ }).click()
    await click('Strategy')
    await check()
    await click('Capabilities')
    await check()
    await click('Change plans')
    await click('Acquire Alpine Works')
    await click('Proposed')
    await p.getByText('Parent oversight').waitFor()
    await click('Today')
    await click('Form Harbor Partners')
    await click('Proposed')
    await check()
    await click('Explore process')
    await p.getByRole('spinbutton').fill('17')
    await click('Northwind Group')
    await click('Organization')
    await p.getByLabel('Search companies').fill('United States')
    await click('Explore process')
    if ((await p.getByRole('spinbutton').inputValue()) !== '8')
      throw Error('target isolation')
    await click('Open blueprint')
    await check()
    await p.getByLabel('Step name').fill('Explain the price variance')
    await click('Try a scenario')
    await check()
    await p.getByText('Buyer investigation', { exact: false }).click()
    await click('Prepare to build')
    await check()
    await click('Select environment')
    await click('Northwind · Test')
    await p.getByLabel(/Evidence review/).uncheck()
    if (!(await p.getByText('Review plan').isDisabled())) throw Error()
    await p.getByLabel(/Evidence review/).check()
    await click('Review plan')
    await p.getByText('Sample plan ready').waitFor()
    await click('See sample results')
    await check()
    await click('Review strategy')
    await click('Northwind · Test')
    await click('Create environment')
    await p.getByLabel('Sandbox name').fill('Training')
    await click('Create sample sandbox')
    await click('Explore')
    await p.getByRole('button', { name: /Receipt reconciliation/ }).click()
    await click('Return to invoice example')
    console.log('passed', width)
  }
} finally {
  await b.close()
}
