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
    fs.readFileSync('design/model.css') +
    fs.readFileSync('design/atlas.css') +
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
    const click = async (t) => {
      const scoped = p
        .locator('.atlas:visible main:visible')
        .getByRole('button', { name: t, exact: true })
      if (await scoped.count()) return scoped.first().click()
      return p.getByRole('button', { name: t, exact: true }).click()
    }
    const check = async () => {
      if (
        await p.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )
      )
        throw Error('overflow')
    }
    const pane = p.getByRole('complementary', { name: 'Company Object Tree' })
    if (
      (await p.getByRole('dialog').count()) ||
      (await pane.isVisible()) !== width >= 1000
    )
      throw Error('initial navigation')
    await check()
    await p.screenshot({ path: 'build/model-start-' + width + '.png' })
    const filters = p.getByRole('group', { name: 'Process phase' })
    await filters.getByRole('button', { name: /Operate/ }).click()
    await p
      .locator('main:visible .atlas-link')
      .getByText(/v1 operating/)
      .waitFor()
    await filters.getByRole('button', { name: /Simulate/ }).click()
    if ((await p.locator('main:visible .atlas-link').count()) !== 3)
      throw Error('phase filter')
    await p.locator('main:visible .atlas-link').first().click()
    await click('Back')
    if ((await p.locator('main:visible .atlas-link').count()) !== 3)
      throw Error('phase lost')
    await click('Structure')
    await check()
    await p.screenshot({
      path: 'build/company' + width + '.png',
      fullPage: true,
    })
    const tree = p.getByRole('region', { name: 'Ownership hierarchy' })
    await tree.getByRole('button', { name: /Harbor Partners/ }).click()
    await click('List')
    if (await tree.count()) throw Error('tree still present')
    await p
      .getByRole('button', { name: /Harbor Partners/, pressed: true })
      .waitFor()
    await click('Hierarchy')
    await tree
      .getByRole('button', { name: /Harbor Partners/, pressed: true })
      .waitFor()
    await p.getByLabel('Entity type').selectOption('Acquisition')
    if ((await tree.getByRole('listitem').count()) !== 1)
      throw Error('entity filter')
    await p.getByLabel('Entity type').selectOption('All')
    await p.getByLabel('Search companies').fill('Canada')
    await tree.getByRole('button', { name: /Northwind Canada/ }).waitFor()
    await p.getByLabel('Search companies').fill('')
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
    await p.getByText('Receipt lookup workflow · Draft').waitFor()
    await p.getByText(/Inline intake agent · Included/).waitFor()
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
    await click('Northwind Group')
    await p.getByLabel('Search companies').fill('')
    await tree.getByRole('button', { name: /Northwind Canada/ }).click()
    await click('Copy company')
    await p.getByLabel('New company name').fill('Northwind US')
    if (!(await p.getByText('Create proposed copy').isDisabled()))
      throw Error('duplicate')
    await p.getByLabel('New company name').fill('Northwind Mexico')
    await p.getByLabel('Country or region').fill('Mexico')
    await click('Create proposed copy')
    await p
      .getByLabel('Proposed parent')
      .selectOption({ label: 'Northwind US' })
    await tree
      .getByRole('list', { name: 'Under Northwind US' })
      .getByText('Northwind Mexico')
      .waitFor()
    await click('Compare')
    const dialog = p.getByRole('dialog')
    await dialog.getByText('Northwind Canada', { exact: true }).last().waitFor()
    await dialog.getByText(/3 differences/).waitFor()
    await check()
    await click('Close')
    await tree.getByRole('button', { name: /Northwind US/ }).click()
    if (
      await p
        .getByLabel('Proposed parent')
        .locator('option')
        .getByText('Northwind Mexico')
        .count()
    )
      throw Error('cycle')
    if (width !== 390) {
      await tree
        .getByRole('button', { name: /Northwind Europe/ })
        .dragTo(tree.getByRole('button', { name: /Northwind Canada/ }))
      await tree
        .getByRole('list', { name: 'Under Northwind Canada' })
        .getByText('Northwind Europe')
        .waitFor()
      await click('Undo move')
    }
    await click('Today')
    if (await tree.getByText('Northwind Mexico').count())
      throw Error('proposal in baseline')
    await click('Proposed')
    await tree.getByText('Northwind Mexico').waitFor()
    await click('Undo move')
    await check()
    await click('Operating model')
    await p
      .getByLabel('Company', { exact: true })
      .selectOption({ label: 'Northwind Mexico' })
    const inline = p.getByRole('checkbox', { name: /unstructured invoices/ })
    const lookup = p.getByRole('checkbox', { name: /receipt lookup workflow/ })
    await p.getByText('Reusable review agent', { exact: true }).waitFor()
    await p.getByText('Receipt lookup workflow', { exact: true }).waitFor()
    await check()
    await p.screenshot({ path: 'build/handoffs-' + width + '.png' })
    await inline.uncheck()
    await lookup.uncheck()
    if ((await p.locator('.handoffs li').count()) !== 5)
      throw Error('unexpected steps')
    await lookup.check()
    await click('Explore process')
    await click('Open blueprint')
    await p.getByText(/Call the receipt lookup workflow/).waitFor()
    await click('Northwind Group')
    await p
      .getByLabel('Company', { exact: true })
      .selectOption({ label: 'Northwind Canada' })
    if (!(await inline.isChecked()) || !(await lookup.isChecked()))
      throw Error('handoff isolation')
    const home = async () => {
      if (!(await p.locator('.atlas').isVisible())) await click('Process map')
    }
    const visit = async (name, match) => {
      await home()
      if (!(await pane.isVisible())) await click('Object tree')
      await pane.getByRole('button', { name, exact: true }).first().click()
      await p.getByRole('main').getByText(match).first().waitFor()
      await check()
    }
    await visit('Business OKRs', /Edit review target/)
    await click('Edit review target')
    const field = p.getByRole('main').getByLabel('Target minutes')
    await field.fill('7')
    await home()
    await p.getByLabel('Model company').selectOption('0')
    await visit('Business OKRs', /Edit review target/)
    await click('Edit review target')
    if ((await field.inputValue()) === '7') throw Error('shared target')
    await visit('Business Core', /Dynamics 365 Finance/)
    await click('Compare invoice policy')
    const main = p.getByRole('main')
    await main
      .getByRole('button', { name: 'Choose comparison environment' })
      .click()
    await p.locator('header .pop:visible').getByText('Northwind · Test').click()
    await main.getByLabel('Proposed price tolerance').selectOption('2')
    await main.getByText('Matches sample setup').waitFor()
    await main.getByLabel('Proposed price tolerance').selectOption('1')
    await main.getByText('Policy difference').waitFor()
    await main.getByText('Ask the buyer').waitFor()
    await p.screenshot({ path: 'build/business-core-' + width + '.png' })
    await main.getByRole('button', { name: /Matching rule/ }).click()
    if (
      (await p.getByRole('main').getByLabel('Price tolerance').inputValue()) !==
      '1'
    )
      throw Error('policy not shared')
    await click('View Business Core')
    await click('Test this policy')
    await p.getByRole('main').getByText('Ask the buyer').waitFor()
    await home()
    await p.getByLabel('Model company').selectOption('4')
    await visit('Business Core', /Compare invoice policy/)
    await click('Compare invoice policy')
    await main.getByText('Partner ERP').waitFor()
    await main.getByText('No evidence for this target').waitFor()
    await visit('People', /JV controller/)
    await visit('AI agents', /Invoice agent/)
    await visit('Apps', /Invoice review desk/)
    await visit('Skills', /Three-way matching/)
    await visit('Workflows', /Invoice review/)
    await visit('Strategic objectives', /Pay suppliers on time/)
    await visit('Business outcomes', /Awaiting payment evidence/)
    await click('Feedback to strategy')
    await main
      .getByText(/Protect partner commitments/)
      .first()
      .waitFor()
    await visit('Business capabilities', /Invoice verification/)
    await visit('Operational results', /Compare review times/)
    await visit('Business processes', /Source to pay/)
    await p.screenshot({ path: 'build/atlas-' + width + '.png' })
    await click('Source to pay')
    await check()
    await main.getByRole('button', { name: 'Explore process' }).first().click()
    await p.screenshot({ path: 'build/connected-' + width + '.png' })
    await check()
    await main
      .getByRole('button', { name: 'Invoice agent', exact: true })
      .click()
    await main.getByText('Purchase order matching').waitFor()
    await click('Back')
    await click('Open editable blueprint')
    await click('← Back to overview')
    await click('Back')
    await click('Back')
    await main.getByLabel('Search overview').fill('warranty')
    await main.getByText('Validate warranty coverage').waitFor()
    await check()
    await visit('People', /Buyer/)
    await click('Buyer')
    await main.getByRole('heading', { name: 'Plan replenishment' }).waitFor()
    await main
      .getByRole('heading', { name: 'Validate warranty coverage' })
      .waitFor()
    await visit('Workflows', /Receipt lookup/)
    await click('Receipt lookup')
    await main
      .getByRole('heading', { name: 'Receipt reconciliation' })
      .waitFor()
    await main
      .getByRole('heading', { name: 'Invoice exception review' })
      .waitFor()
    await main.getByRole('button', { name: 'View process' }).last().click()
    await main
      .getByRole('heading', { name: 'Receipt reconciliation' })
      .waitFor()
    await check()
    if (!(await pane.isVisible())) await click('Object tree')
    await pane.getByLabel('Find object').fill('Buyer')
    await pane.getByRole('button', { name: /Buyer/ }).first().click()
    await main.getByRole('heading', { name: 'Buyer' }).waitFor()
    await check()
    await p.screenshot({ path: 'build/object-tree-' + width + '.png' })
    if (await pane.isVisible()) await click('Close tree')
    await visit('Business processes', /Source to pay/)
    await main.locator('.atlas-link').first().click()
    for (const [action, heading] of [
      ['Simulate', /Test a policy change/],
      ['Build', /Prepare a deployment/],
    ]) {
      await click(action)
      await main.getByText(heading).first().waitFor()
      await click('← Back to overview')
    }
    await click('Structure')
    console.log('passed', width)
  }
} finally {
  await b.close()
}
