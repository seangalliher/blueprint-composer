/// <reference types="node" />

import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect } from '@playwright/test'
import { chromium } from 'playwright-core'
import type { BootstrapData } from '../domain/contracts'

const base = 'http://127.0.0.1:5177'
const screenshots = fileURLToPath(new URL('../../test-results/canvas/', import.meta.url))
await mkdir(screenshots, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
const page = await context.newPage()
const errors: string[] = []
page.on('pageerror', error => errors.push(error.message))
await context.route('**/*', async route => {
  const request = route.request()
  const url = new URL(request.url())
  if (url.origin !== base || (url.pathname.startsWith('/api/') && (url.pathname !== '/api/bootstrap' || request.method() !== 'GET'))) {
    errors.push(`Unexpected request: ${request.method()} ${url.origin}${url.pathname}`)
    return route.abort()
  }
  return route.continue()
})

async function checkGeometry(label: string) {
  await expect.poll(() => page.evaluate(() => {
    const failures: string[] = []
    const nodes = [...document.querySelectorAll('.react-flow__node')].map(element => element.getBoundingClientRect())
    if (nodes.some((node, index) => nodes.slice(index + 1).some(other => node.left < other.right && node.right > other.left && node.top < other.bottom && node.bottom > other.top))) failures.push('overlapping nodes')
    if ([...document.querySelectorAll('.stage-route')].some(label => {
      const bounds = label.getBoundingClientRect()
      return nodes.some(node => bounds.left < node.right && bounds.right > node.left && bounds.top < node.bottom && bounds.bottom > node.top)
    })) failures.push('label overlaps node')
    if ([...document.querySelectorAll('.process-node')].some(node => node.scrollHeight > node.clientHeight)) failures.push('content exceeds node height')
    if (document.documentElement.scrollWidth > window.innerWidth) failures.push('page overflows horizontally')
    return failures
  }), { message: `${label} must settle without overlaps or overflow` }).toEqual([])
}

try {
  const bootstrapResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/bootstrap')
  await page.goto(base, { waitUntil: 'networkidle' })
  const bootstrap = await (await bootstrapResponse).json() as BootstrapData
  await expect(page.locator('.model-heading h2')).toHaveText('Quality hold to customer promise recovery')
  await expect(page.getByRole('button', { name: 'Stage overview', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.react-flow__node')).toHaveCount(6)
  await expect(page.locator('.react-flow__edge-path')).toHaveCount(7)
  await expect(page.locator('.stage-expand')).toHaveText(['5 steps collapsed', '3 steps collapsed', '3 steps collapsed'])
  await expect(page.locator('.stage-gate')).toHaveText(['Evidence complete and current?', 'Allowed recovery plan available?', 'Quality and finance approval'])
  await expect(page.locator('.react-flow__node[data-id="recovery-stop"]')).toBeInViewport()
  await expect(page.locator('.stage-route')).toContainText(['Complete and verified', 'Otherwise', 'Eligible and within budget', 'Otherwise', 'Approved', 'Rejected or timed out'])
  await expect(page.locator('.blueprint-canvas')).toHaveAttribute('data-viewport-ready', 'true')
  await expect.poll(() => page.locator('.react-flow__node').evaluateAll(elements => {
    const canvas = document.querySelector('.flow-wrap')!.getBoundingClientRect()
    return elements.every(element => {
      const bounds = element.getBoundingClientRect()
      return bounds.left >= canvas.left && bounds.right <= canvas.right && bounds.top >= canvas.top && bounds.bottom <= canvas.bottom - 48
    })
  })).toBe(true)
  assert(Number.parseInt(await page.getByLabel('Graph zoom').innerText(), 10) >= 70, 'Desktop overview must retain readable stage labels.')
  await checkGeometry('Quality overview')
  await page.screenshot({ path: `${screenshots}/overview-1440.png` })
  await page.getByRole('button', { name: 'Expand 5-step stage: Quality hold recorded', exact: true }).click()
  await expect(page.locator('.react-flow__node')).toHaveCount(14)
  await expect(page.locator('.react-flow__edge-path')).toHaveCount(15)
  await expect(page.getByLabel('Graph zoom')).toHaveText('100%')
  await checkGeometry('Expanded graph')
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await expect(page.getByLabel('Graph zoom')).not.toHaveText('100%')
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click()
  const pane = await page.locator('.flow-wrap').boundingBox()
  assert(pane)
  const beforePan = await page.locator('.react-flow__viewport').getAttribute('style')
  await page.mouse.move(pane.x + 100, pane.y + 30)
  await page.mouse.down()
  await page.mouse.move(pane.x + 160, pane.y + 60, { steps: 5 })
  await page.mouse.up()
  await expect(page.locator('.react-flow__viewport')).not.toHaveAttribute('style', beforePan!)
  await page.getByRole('button', { name: 'Arrange top to bottom', exact: true }).click()
  await checkGeometry('Vertical graph')
  await page.getByRole('button', { name: 'Arrange left to right', exact: true }).click()
  await page.getByRole('button', { name: 'Accessible step list', exact: true }).click()
  await expect(page.locator('.step-list > li')).toHaveCount(14)
  await page.locator('.step-list-button').nth(10).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Step label', { exact: true })).toHaveValue('Quality and finance approval')
  await page.getByRole('button', { name: 'Stage overview', exact: true }).click()
  await expect(page.locator('.react-flow__node.selected')).toHaveAttribute('data-id', 'explain-plan')
  await page.screenshot({ path: `${screenshots}/approval-1440.png` })
  await page.getByRole('button', { name: 'Focus selected step at 100%', exact: true }).click()
  await expect(page.locator('.react-flow__node.selected')).toHaveAttribute('data-id', 'approve-recovery')
  await expect(page.getByLabel('Graph zoom')).toHaveText('100%')
  await page.screenshot({ path: `${screenshots}/focused-1440.png` })

  for (const blueprint of bootstrap.blueprints) {
    await page.locator('.library-model').filter({ has: page.getByText(blueprint.name, { exact: true }) }).click()
    await page.getByRole('button', { name: 'Stage overview', exact: true }).click()
    await checkGeometry(`${blueprint.name} overview`)
    const stageLabels = await page.locator('.react-flow__node').evaluateAll(stages => stages.map(stage => stage.getAttribute('aria-label')))
    for (const node of blueprint.nodes) {
      assert.equal(stageLabels.filter(label => label?.includes(`${node.label}.`)).length, 1, `Exactly one stage must represent ${node.id}`)
    }
    await page.getByRole('button', { name: 'Diagram view', exact: true }).click()
    await expect(page.locator('.react-flow__node')).toHaveCount(blueprint.nodes.length)
    await expect(page.locator('.react-flow__edge-path')).toHaveCount(blueprint.edges.length)
    await checkGeometry(`${blueprint.name} detail`)
  }

  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto(`${base}/?theme=dark`, { waitUntil: 'networkidle' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('.react-flow__node')).toHaveCount(6)
  await checkGeometry('Wide dark overview')
  await page.screenshot({ path: `${screenshots}/overview-dark-1920.png` })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${base}/?theme=light`, { waitUntil: 'networkidle' })
  await expect(page.getByLabel('Graph zoom')).toHaveText('90%')
  await checkGeometry('Mobile overview')
  await page.locator('.canvas-heading').scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${screenshots}/overview-390.png`, fullPage: true })
  await page.getByRole('button', { name: 'Accessible step list', exact: true }).click()
  await expect(page.locator('.step-list-button')).toHaveCount(14)
  await page.locator('.step-list-button').last().focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Step label', { exact: true })).toHaveValue('Stop and escalate; no changes')
  await expect(page.getByLabel('Step label', { exact: true })).toBeVisible()
  await page.screenshot({ path: `${screenshots}/inspector-390.png`, fullPage: true })
  await page.getByRole('button', { name: 'Process map', exact: true }).click()
  await page.getByRole('button', { name: 'Diagram view', exact: true }).click()
  await expect(page.getByLabel('Graph zoom')).toHaveText('100%')
  await expect.poll(() => page.locator('.react-flow__node.selected').evaluate(node => {
    const bounds = node.getBoundingClientRect()
    const canvas = document.querySelector('.flow-wrap')!.getBoundingClientRect()
    return bounds.left >= canvas.left && bounds.right <= canvas.right && bounds.top >= canvas.top && bounds.bottom <= canvas.bottom
  })).toBe(true)
  await checkGeometry('Mobile selected outcome')
  assert.deepEqual(errors, [])
  console.log(`PASS: actual local models, stage membership, all branch routes, expansion, keyboard selection, pan/zoom, no overlaps, desktop/dark/mobile framing, and no generation requests. Screenshots: ${screenshots}`)
} catch (error) {
  await page.screenshot({ path: `${screenshots}/failure.png` }).catch(() => undefined)
  throw error
} finally {
  await browser.close()
}