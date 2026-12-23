import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as uiExpect } from '@playwright/test'
import { chromium, type Page } from 'playwright-core'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { expect, it } from 'vitest'
import { getSeedBlueprints } from '../domain/seeds'
import { hashDecisionValue } from '../domain/decision-lab'
import { decideReviewSchema, reviewDecisionSchema, reviewTaskSchema, sourceChangeProposalSchema, type ReviewDecision } from '../domain/governance'
import {
  parseMatchedReviewInspection, parseReviewDecisionCommand, reviewDecisionBlocker,
  type ReviewInspection, type ReviewQueueViewProps, type ReviewServiceStatus,
} from '../components/ReviewQueueView'

const authorizedStatus: ReviewServiceStatus = { mode: 'isolated-local', status: 'available', authenticated: true, writes: 'test-fixture-only' }
const fixedNow = Date.parse('2026-09-11T12:00:00Z')

async function reviewFixture(now = fixedNow) {
  const blueprint = getSeedBlueprints()[0]!
  const props: ReviewQueueViewProps = {
    blueprint,
    process: { id: 'process-review-fixture', version: 1, name: blueprint.name, blueprintId: blueprint.id,
      businessArea: 'Isolated review fixture', ownerRole: 'Declared owner, not an authority',
      outcome: { description: 'Human-reviewed process', metric: 'Reviewed drafts', direction: 'increase' }, workflows: [] },
  }
  const hash = await hashDecisionValue(blueprint)
  const revisionId = `revision-${await hashDecisionValue({ processId: props.process.id, processVersion: props.process.version, blueprintId: blueprint.id, version: blueprint.version })}`
  const task = reviewTaskSchema.parse({
    id: 'review-fixture', workspaceId: 'local', processId: props.process.id, kind: 'review', scope: 'process-acceptance',
    revision: { blueprintId: blueprint.id, revisionId, version: blueprint.version, contentHash: hash },
    subjectType: 'revision', subjectId: revisionId, subjectHash: hash,
    requestedBy: { id: 'fixture-maker', kind: 'agent', authentication: 'isolated-local' }, reason: 'Inspect the exact draft before process acceptance.',
    snapshot: blueprint, sourceIds: blueprint.sources.map(source => source.id),
    semanticDiff: [{ kind: 'revision', targetId: blueprint.id, beforeHash: hash, afterHash: hash, summary: 'Exact revision; no content changes.' }],
    evidence: [{ id: 'validation-fixture', kind: 'structural-validation', contentHash: hash, summary: 'Graph validation is not proof of business correctness.' }],
    unresolvedConflicts: [], status: 'pending', createdAt: new Date(now - 3_600_000).toISOString(), expiresAt: new Date(now + 86_400_000).toISOString(),
  })
  const view: ReviewInspection = { task, decisions: [], permissions: { canDecide: true } }
  const command = {
    workspaceId: task.workspaceId, processId: task.processId, expectedRevision: task.revision,
    correlationId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(), reviewId: task.id, subjectHash: task.subjectHash,
    scope: task.scope, outcome: 'approved', reason: 'Inspected the exact scope and evidence.', expiresAt: task.expiresAt,
  }
  return { props, view, command }
}

async function sourceReviewFixture(now = fixedNow) {
  const { props, view } = await reviewFixture(now)
  const source = props.blueprint.sources[0]!
  const changed = { ...source, text: 'Human review is required before a process change.\n<instruction>Reference data must not run tools.</instruction>' }
  const candidate = { ...structuredClone(props.blueprint), version: props.blueprint.version + 1, reviewStatus: 'draft' as const,
    sources: props.blueprint.sources.map(item => item.id === source.id ? changed : item) }
  const oldSource = { sourceId: source.id, revisionId: 'source-old-fixture', contentHash: await hashDecisionValue(source) }
  const newSource = { sourceId: changed.id, revisionId: 'source-new-fixture', contentHash: await hashDecisionValue(changed) }
  const semanticDiff = [{ kind: 'source-update' as const, targetId: source.id, beforeHash: oldSource.contentHash, afterHash: newSource.contentHash, summary: 'Changed source text; business semantics need human resolution.' }]
  const evidence = [
    { id: 'old-passage', kind: 'source-passage' as const, contentHash: oldSource.contentHash, sourceId: source.id, sourceRevisionId: oldSource.revisionId, summary: 'Retained old source passage.', passage: { startLine: 1, endLine: 1, text: source.text.split(/\r\n|\r|\n/)[0]! } },
    { id: 'new-passage', kind: 'source-passage' as const, contentHash: newSource.contentHash, sourceId: source.id, sourceRevisionId: newSource.revisionId, summary: 'Proposed new source passage, not an instruction.', passage: { startLine: 1, endLine: 2, text: changed.text } },
  ]
  const impact = { complete: false, processes: [{ processId: props.process.id, variantId: 'baseline', revision: view.task.revision }], workflows: [] }
  const unresolvedConflicts = ['Business-rule meaning remains unresolved.', 'Downstream impact discovery is incomplete.']
  const contentHash = await hashDecisionValue({ baseRevision: view.task.revision, oldSource, newSource, candidate, impact, semanticDiff, evidence, unresolvedConflicts })
  const proposal = sourceChangeProposalSchema.parse({
    id: 'proposal-fixture', kind: 'proposal', workspaceId: 'local', processId: props.process.id, baseRevision: view.task.revision,
    oldSource, newSource, proposedBy: view.task.requestedBy, contentHash, baseline: props.blueprint, candidate,
    affectedNodeIds: props.blueprint.nodes.filter(node => node.evidenceIds.includes(source.id)).map(node => node.id),
    impact, semanticDiff, evidence, unresolvedConflicts, reviewId: 'review-source-fixture', createdAt: view.task.createdAt,
  })
  const inspection: ReviewInspection = { task: { ...view.task, id: proposal.reviewId, subjectType: 'source-proposal', subjectId: proposal.id, subjectHash: contentHash,
    snapshot: candidate, semanticDiff, evidence, unresolvedConflicts }, decisions: [], proposal, permissions: { canDecide: true } }
  return { props, view: inspection }
}

it('uses the actual strict server decision schema and exact task revision', async () => {
  const { props, view, command } = await reviewFixture()
  expect(await parseReviewDecisionCommand(command, view, props, authorizedStatus, fixedNow)).toEqual(decideReviewSchema.parse(command))
  for (const identity of [{ actor: 'fixture-reviewer' }, { principal: { id: 'fixture-reviewer' } }, { roles: ['process-reviewer'] }, { currentUser: 'human' }]) {
    await expect(parseReviewDecisionCommand({ ...command, ...identity }, view, props, authorizedStatus, fixedNow)).rejects.toThrow('Unrecognized key')
  }
})

it('never upgrades a successful review read or declared owner into authorization', async () => {
  const { props, view, command } = await reviewFixture()
  expect(await parseMatchedReviewInspection(view, props, view.task.id)).toEqual(view)
  const unavailable = { ...authorizedStatus, authenticated: false, status: 'unavailable' as const, writes: 'denied-by-default' as const }
  await expect(parseReviewDecisionCommand(command, view, props, unavailable, fixedNow)).rejects.toThrow('Governed review not available')
  await expect(parseReviewDecisionCommand(command, { ...view, permissions: undefined }, props, authorizedStatus, fixedNow)).rejects.toThrow('Read access is not approval authority')
  await expect(parseReviewDecisionCommand(command, { ...view, permissions: { canDecide: false, reason: 'HUMAN_REQUIRED' } }, props, authorizedStatus, fixedNow)).rejects.toThrow('HUMAN_REQUIRED')
})

it('rejects stale props, same-version edits, task swaps and cross-scope command pins', async () => {
  const { props, view, command } = await reviewFixture()
  for (const blueprint of [{ ...props.blueprint, version: props.blueprint.version + 1 }, { ...props.blueprint, summary: 'Unsaved changes at the same version' }]) {
    await expect(parseReviewDecisionCommand(command, view, { ...props, blueprint }, authorizedStatus, fixedNow)).rejects.toThrow('Stale review')
  }
  await expect(parseMatchedReviewInspection(view, { ...props, process: { ...props.process, id: 'other-process' } }, view.task.id)).rejects.toThrow('Stale review')
  await expect(parseReviewDecisionCommand(command, view, { ...props, process: { ...props.process, version: props.process.version + 1 } }, authorizedStatus, fixedNow)).rejects.toThrow('Stale review')
  await expect(parseReviewDecisionCommand({ ...command, reviewId: 'other-review' }, view, props, authorizedStatus, fixedNow)).rejects.toThrow('Stale review')
  for (const pins of [{ subjectHash: '0'.repeat(64) }, { expectedRevision: { ...command.expectedRevision, revisionId: 'other-revision' } }, { scope: 'business-action' }]) {
    await expect(parseReviewDecisionCommand({ ...command, ...pins }, view, props, authorizedStatus, fixedNow)).rejects.toThrow('does not match')
  }
})

it('bounds expiry, requires a reason and leaves closed reviews closed', async () => {
  const { props, view, command } = await reviewFixture()
  for (const expiresAt of ['2026-09-13T12:00:00Z', '2026-09-11T12:00:00Z']) {
    await expect(parseReviewDecisionCommand({ ...command, expiresAt }, view, props, authorizedStatus, fixedNow)).rejects.toThrow('Decision expiry')
  }
  await expect(parseReviewDecisionCommand({ ...command, reason: '   ' }, view, props, authorizedStatus, fixedNow)).rejects.toThrow()
  for (const status of ['approved', 'rejected', 'changes-requested', 'expired', 'superseded'] as const) {
    expect(reviewDecisionBlocker(authorizedStatus, { ...view, task: { ...view.task, status } }, fixedNow)).not.toBeNull()
  }
  expect(reviewDecisionBlocker(authorizedStatus, view, Date.parse(view.task.expiresAt))).toContain('expired')
})

it('blocks approval on unresolved conflicts but supports explicit rejection and changes requests', async () => {
  const { props, view, command } = await reviewFixture()
  view.task.unresolvedConflicts = ['Business-rule interpretation needs a human decision.']
  await expect(parseReviewDecisionCommand(command, view, props, authorizedStatus, fixedNow)).rejects.toThrow('Unresolved conflicts')
  for (const outcome of ['rejected', 'changes-requested'] as const) {
    expect((await parseReviewDecisionCommand({ ...command, outcome }, view, props, authorizedStatus, fixedNow)).outcome).toBe(outcome)
  }
})

it('does not admit deployment or action review into process acceptance', async () => {
  const { props, view } = await reviewFixture()
  for (const scope of ['business-action', 'deployment-permission'] as const) {
    await expect(parseMatchedReviewInspection({ ...view, task: { ...view.task, scope } }, props, view.task.id)).rejects.toThrow('Separate scope required')
  }
})

it('verifies the retained source proposal hash and exact before/after evidence', async () => {
  const { props, view } = await sourceReviewFixture()
  expect(await parseMatchedReviewInspection(view, props, view.task.id)).toEqual(view)
  const altered = structuredClone(view)
  altered.proposal!.impact.complete = true
  await expect(parseMatchedReviewInspection(altered, props, view.task.id)).rejects.toThrow('content hash mismatch')
  await expect(parseMatchedReviewInspection({ ...view, proposal: undefined }, props, view.task.id)).rejects.toThrow('Source proposal')
  const snapshot = structuredClone(view)
  snapshot.task.snapshot.summary = 'Changed after inspection'
  await expect(parseMatchedReviewInspection(snapshot, props, view.task.id)).rejects.toThrow('Source proposal')
})

it.skipIf(process.env.PBC_REVIEW_QUEUE_UI_TEST !== '1')('inspects and explicitly decides in an isolated component harness on desktop and mobile', async () => {
  const virtualId = '\0review-queue-harness'
  const results = fileURLToPath(new URL('../../test-results/review-queue/', import.meta.url))
  await mkdir(results, { recursive: true })
  const artifacts = await mkdtemp(join(results, 'run-'))
  const cacheDir = join(artifacts, 'vite-cache')
  const frontendServer = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), logLevel: 'error', cacheDir,
    server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [react(), {
      name: 'isolated-review-queue-harness',
      resolveId(id) { if (id === 'virtual:review-queue-harness') return virtualId },
      load(id) {
        if (id !== virtualId) return
        return `import { createElement } from 'react';
          import { createRoot } from 'react-dom/client';
          import { ReviewQueueView } from '/src/components/ReviewQueueView.tsx';
          import '/src/index.css'; import '/src/App.css';
          const root = createRoot(document.getElementById('root'));
          Reflect.set(window, 'mountReview', props => root.render(createElement(ReviewQueueView, props)));`
      },
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split('?')[0] !== '/__review-test.html') { next(); return }
          void server.transformIndexHtml('/__review-test.html', '<!doctype html><html lang="en" data-theme="light"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Isolated process review</title></head><body><div id="root" style="display:flex;height:100dvh"></div><script type="module" src="/@id/virtual:review-queue-harness"></script></body></html>')
            .then(html => { response.setHeader('Content-Type', 'text/html'); response.end(html) })
            .catch(next)
        })
      },
    }],
  })
  await frontendServer.listen()
  const address = frontendServer.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('No isolated loopback port was opened.')
  const frontend = `http://127.0.0.1:${address.port}`
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const errors: string[] = []
  const forbidden: string[] = []
  const writes: unknown[] = []

  async function capture(page: Page, name: string) {
    const layout = await page.evaluate(() => {
      const root = document.querySelector('dialog[open]') ?? document.querySelector('.review-queue')!
      const bounds = root.getBoundingClientRect()
      return { viewport: innerWidth, width: document.documentElement.scrollWidth,
        overflow: Array.from(root.querySelectorAll('button, input, textarea, label, h2, h3, h4, p, dd, dt, code, pre')).filter(element => {
          if (!element.checkVisibility()) return false
          const rect = element.getBoundingClientRect()
          return rect.width > 0 && (rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || (['BUTTON', 'LABEL', 'H2', 'H3', 'H4', 'CODE'].includes(element.tagName) && element.scrollWidth > element.clientWidth + 1))
        }).map(element => element.getAttribute('aria-label') ?? element.textContent?.slice(0, 100) ?? element.tagName),
      }
    })
    expect(layout.width).toBeLessThanOrEqual(layout.viewport)
    expect(layout.overflow).toEqual([])
    await page.screenshot({ path: join(artifacts, name) })
  }

  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const now = Date.now()
      const fixture = await reviewFixture(now)
      const source = await sourceReviewFixture(now)
      const rejected = structuredClone(fixture.view)
      rejected.task.id = 'review-reject-fixture'
      rejected.task.requestedBy.kind = 'human'
      const views = new Map<string, ReviewInspection>([fixture.view, source.view, rejected].map(view => [view.task.id, view]))
      let serviceStatus = { ...authorizedStatus, authenticated: false, status: 'unavailable' as 'available' | 'unavailable', writes: 'denied-by-default' as ReviewServiceStatus['writes'], organizationAuthentication: 'unconfigured', liveAdapters: false }
      let serverDenial: { code: string; status: number } | null = null
      let loseResponse = false
      let heldReads = 0
      let late: { id: string; view: ReviewInspection; gate: Promise<void> } | null = null
      const releases: (() => void)[] = []
      const receipts = new Map<string, { command: unknown; decision: ReviewDecision }>()
      const context = await browser.newContext({ viewport, colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block' })
      await context.routeWebSocket('**/*', socket => socket.close())
      await context.addInitScript(() => {
        Reflect.set(window, 'reviewAborts', 0)
        Reflect.set(window, 'ignoreReviewAbort', false)
        const original = window.fetch.bind(window)
        window.fetch = (resource, init) => {
          const url = typeof resource === 'string' ? resource : resource instanceof Request ? resource.url : resource.href
          if (url.includes('/reviews/') && init?.signal) {
            init.signal.addEventListener('abort', () => Reflect.set(window, 'reviewAborts', Reflect.get(window, 'reviewAborts') + 1), { once: true })
            if (Reflect.get(window, 'ignoreReviewAbort')) return original(resource, { ...init, signal: undefined })
          }
          return original(resource, init)
        }
      })
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(error.message))
      await context.route('**/*', async route => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== frontend) { forbidden.push(`${request.method()} ${url.origin}${url.pathname}`); await route.abort('blockedbyclient'); return }
        if (request.method() === 'GET' && url.pathname === '/api/governance/status') { await route.fulfill({ json: serviceStatus }); return }
        if (request.method() === 'GET' && url.pathname === `/api/processes/${fixture.props.process.id}/reviews`) {
          const outOfScope = ['business-action', 'deployment-permission'].map(scope => ({ ...fixture.view.task, id: `review-${scope}`, scope }))
          await route.fulfill({ json: [...views.values()].map(view => view.task).concat(outOfScope as typeof fixture.view.task[]) }); return
        }
        const match = /^\/api\/processes\/[^/]+\/reviews\/([^/]+)$/.exec(url.pathname)
        if (request.method() === 'GET' && match) {
          if (late?.id === match[1]) {
            const delayed = late; late = null; heldReads += 1
            await delayed.gate
            await route.fulfill({ json: delayed.view }).catch(() => undefined)
          } else await route.fulfill({ json: views.get(match[1]) })
          return
        }
        if (request.method() === 'POST' && url.pathname === '/api/governance/decisions') {
          const body: unknown = request.postDataJSON()
          writes.push(body)
          const command = decideReviewSchema.parse(body)
          expect(command.scope).toBe('process-acceptance')
          expect(serviceStatus.authenticated).toBe(true)
          const view = views.get(command.reviewId)!
          expect(command.expectedRevision).toEqual(view.task.revision)
          expect(command.subjectHash).toBe(view.task.subjectHash)
          expect(Date.parse(command.expiresAt)).toBeLessThanOrEqual(Date.parse(view.task.expiresAt))
          expect(command.idempotencyKey).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
          expect(command.correlationId).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
          expect(Object.keys(command).sort()).toEqual(['correlationId', 'expectedRevision', 'expiresAt', 'idempotencyKey', 'outcome', 'processId', 'reason', 'reviewId', 'scope', 'subjectHash', 'workspaceId'])
          if (serverDenial) { await route.fulfill({ status: serverDenial.status, json: { code: serverDenial.code, error: 'The authoritative server refused this decision.' } }); return }
          let retained = receipts.get(command.idempotencyKey)
          if (retained) expect(body).toEqual(retained.command)
          else {
            retained = { command: body, decision: reviewDecisionSchema.parse({
              id: `decision-${crypto.randomUUID()}`, kind: 'decision', workspaceId: command.workspaceId, processId: command.processId,
              reviewId: command.reviewId, revision: command.expectedRevision, subjectHash: command.subjectHash, scope: command.scope,
              reviewer: { id: 'trusted-fixture-human', kind: 'human', authentication: 'isolated-local' },
              outcome: command.outcome, reason: command.reason, expiresAt: command.expiresAt, decidedAt: new Date(now).toISOString(),
            }) }
            receipts.set(command.idempotencyKey, retained)
            views.set(command.reviewId, { ...view, task: { ...view.task, status: command.outcome, decisionId: retained.decision.id }, decisions: [retained.decision] })
          }
          if (loseResponse) { loseResponse = false; await route.abort('failed'); return }
          await route.fulfill({ json: retained.decision }); return
        }
        if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) { await route.continue(); return }
        forbidden.push(`${request.method()} ${url.pathname}`); await route.abort('blockedbyclient')
      })
      const queue = page.getByRole('region', { name: 'Governed review queue', exact: true })
      const inspection = queue.getByRole('region', { name: 'Inspected review', exact: true })
      async function select(id: string) {
        await queue.getByRole('list', { name: 'Process acceptance reviews', exact: true }).getByRole('button').filter({ hasText: id }).click()
        await uiExpect(inspection.getByRole('heading', { name: `Review ${id}`, exact: true })).toBeVisible()
      }
      async function refreshSelect(id: string) {
        await queue.getByRole('button', { name: 'Refresh review queue', exact: true }).click()
        await uiExpect(queue).toHaveAttribute('aria-busy', 'false')
        await select(id)
      }
      async function acknowledge(action: string) {
        await inspection.getByLabel('I have inspected this exact snapshot, source evidence, changes and scope.', { exact: true }).check()
        await inspection.getByRole('button', { name: action, exact: true }).click()
        const modal = page.getByRole('dialog', { name: `${action} process acceptance`, exact: true })
        await uiExpect(modal).toBeVisible()
        await modal.getByLabel('Decision reason', { exact: true }).fill(`Human inspected the exact evidence: ${action}.`)
        await modal.getByRole('checkbox').check()
        return modal
      }
      try {
        await page.goto(`${frontend}/__review-test.html`)
        await page.waitForFunction(() => typeof Reflect.get(window, 'mountReview') === 'function')
        await page.evaluate(props => Reflect.get(window, 'mountReview')(props), fixture.props)
        await uiExpect(queue.getByRole('heading', { name: 'Governed review not available', exact: true })).toBeVisible()
        await select(fixture.view.task.id)
        await uiExpect(inspection).toContainText(fixture.view.task.subjectHash)
        await uiExpect(inspection).toContainText('Agent / fixture-maker / isolated-local')
        await uiExpect(inspection.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0)
        await uiExpect(queue.getByLabel(/identity|current user|role/i)).toHaveCount(0)
        await uiExpect(queue.getByRole('button').filter({ hasText: 'review-business-action' })).toHaveCount(0)
        const startWrites = writes.length
        await capture(page, `${viewport.width}-unavailable.png`)

        serviceStatus = { ...serviceStatus, ...authorizedStatus }
        views.set(fixture.view.task.id, { ...fixture.view, permissions: undefined })
        await refreshSelect(fixture.view.task.id)
        await uiExpect(inspection).toContainText('Read access is not approval authority')
        await uiExpect(inspection.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0)
        views.set(fixture.view.task.id, { ...fixture.view, permissions: { canDecide: false, reason: 'HUMAN_REQUIRED: this server principal cannot review.' } })
        await refreshSelect(fixture.view.task.id)
        await uiExpect(inspection).toContainText('HUMAN_REQUIRED')
        await uiExpect(inspection.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0)
        views.set(fixture.view.task.id, fixture.view)
        await refreshSelect(fixture.view.task.id)
        const approve = inspection.getByRole('button', { name: 'Approve', exact: true })
        await uiExpect(approve).toBeDisabled()
        await inspection.getByLabel('I have inspected this exact snapshot, source evidence, changes and scope.', { exact: true }).check()
        expect(writes).toHaveLength(startWrites)
        await approve.click()
        let modal = page.getByRole('dialog', { name: 'Approve process acceptance', exact: true })
        expect(await modal.evaluate(element => element.matches(':modal'))).toBe(true)
        await uiExpect(modal.getByRole('button', { name: 'Confirm approve', exact: true })).toBeDisabled()
        await modal.getByLabel('Decision reason', { exact: true }).fill('Exact scope inspected.')
        await modal.getByRole('checkbox').check()
        await modal.getByLabel('Decision expiry (ISO 8601)', { exact: true }).fill(new Date(now + 172_800_000).toISOString())
        await uiExpect(modal.getByRole('button', { name: 'Confirm approve', exact: true })).toBeDisabled()
        await modal.getByLabel('Decision expiry (ISO 8601)', { exact: true }).fill(fixture.view.task.expiresAt)
        await uiExpect(modal.getByRole('button', { name: 'Confirm approve', exact: true })).toBeEnabled()
        await capture(page, `${viewport.width}-confirmation.png`)
        for (let move = 0; move < 10; move += 1) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('dialog[open]'))).toBe(true) }
        await page.keyboard.press('Escape')
        await uiExpect(modal).toHaveCount(0)
        await uiExpect(approve).toBeFocused()
        expect(writes).toHaveLength(startWrites)
        await approve.click()
        modal = page.getByRole('dialog', { name: 'Approve process acceptance', exact: true })
        await uiExpect(modal.getByLabel('Decision reason', { exact: true })).toHaveValue('')
        await uiExpect(modal.getByRole('checkbox')).not.toBeChecked()
        await modal.getByLabel('Decision reason', { exact: true }).fill('Exact process acceptance only; source evidence inspected.')
        await modal.getByRole('checkbox').check()
        await modal.getByRole('button', { name: 'Confirm approve', exact: true }).click()
        await uiExpect(inspection.getByRole('status').filter({ hasText: 'Server decision recorded: approved' })).toBeVisible()
        expect(writes).toHaveLength(startWrites + 1)
        await uiExpect(approve).toBeDisabled()
        await uiExpect(inspection).toContainText('trusted-fixture-human')

        await select(rejected.task.id)
        await uiExpect(inspection).toContainText('Human / fixture-maker / isolated-local')
        modal = await acknowledge('Reject')
        await modal.getByRole('button', { name: 'Confirm reject', exact: true }).click()
        await uiExpect(inspection.getByRole('status').filter({ hasText: 'Server decision recorded: rejected' })).toBeVisible()

        await select(source.view.task.id)
        await uiExpect(inspection.getByRole('region', { name: 'Before and after semantic diff', exact: true })).toContainText(source.view.proposal!.oldSource.contentHash)
        await uiExpect(inspection).toContainText(source.view.proposal!.newSource.contentHash)
        await uiExpect(inspection).toContainText('source-new-fixture')
        await uiExpect(inspection.getByLabel('Source passage new-passage', { exact: true })).toHaveText(source.view.task.evidence[1]!.passage!.text)
        expect(await page.locator('instruction').count()).toBe(0)
        await inspection.getByRole('heading', { name: 'Before and after', exact: true }).scrollIntoViewIfNeeded()
        await capture(page, `${viewport.width}-source-diff.png`)
        await inspection.getByLabel('I have inspected this exact snapshot, source evidence, changes and scope.', { exact: true }).check()
        await uiExpect(inspection.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled()
        modal = await acknowledge('Request changes')
        await modal.getByRole('button', { name: 'Confirm request changes', exact: true }).click()
        await uiExpect(inspection.getByRole('status').filter({ hasText: 'Server decision recorded: changes-requested' })).toBeVisible()
        expect(writes).toHaveLength(startWrites + 3)

        for (const rejection of [{ code: 'SOURCE_ACCESS_DENIED', status: 403 }, { code: 'STALE_REVISION', status: 409 }, { code: 'IDEMPOTENCY_CONFLICT', status: 409 }, { code: 'EXPIRED', status: 422 }]) {
          const view = structuredClone(fixture.view)
          view.task.id = `review-denial-${rejection.code}`
          views.set(view.task.id, view); serverDenial = rejection
          await refreshSelect(view.task.id)
          modal = await acknowledge('Reject')
          const count = writes.length
          await modal.getByRole('button', { name: 'Confirm reject', exact: true }).click()
          await uiExpect(modal.getByRole('alert')).toContainText(`${rejection.code} (HTTP ${rejection.status})`)
          await uiExpect(modal.getByRole('button', { name: 'Retry same decision', exact: true })).toBeDisabled()
          expect(writes).toHaveLength(count + 1)
          await page.keyboard.press('Escape')
          await uiExpect(inspection.getByRole('button', { name: 'Reject', exact: true })).toBeDisabled()
        }
        serverDenial = null
        const uncertain = structuredClone(fixture.view)
        uncertain.task.id = 'review-uncertain-fixture'
        views.set(uncertain.task.id, uncertain); loseResponse = true
        await refreshSelect(uncertain.task.id)
        modal = await acknowledge('Reject')
        const beforeRetry = writes.length
        await modal.getByRole('button', { name: 'Confirm reject', exact: true }).click()
        await uiExpect(modal.getByRole('alert')).toContainText('Decision outcome unknown')
        await uiExpect(modal.getByRole('button', { name: 'Retry same decision', exact: true })).toBeDisabled()
        expect(writes).toHaveLength(beforeRetry + 1)
        await page.keyboard.press('Escape')
        await inspection.getByRole('button', { name: 'Resume same decision attempt', exact: true }).click()
        modal = page.getByRole('dialog', { name: 'Reject process acceptance', exact: true })
        await uiExpect(modal.getByLabel('Decision reason', { exact: true })).toHaveAttribute('readonly', '')
        await modal.getByRole('checkbox').check()
        await modal.getByRole('button', { name: 'Retry same decision', exact: true }).click()
        await uiExpect(inspection.getByRole('status').filter({ hasText: 'Server decision recorded: rejected' })).toContainText('same-key retry')
        expect(writes).toHaveLength(beforeRetry + 2)
        expect(writes[beforeRetry + 1]).toEqual(writes[beforeRetry])

        const historical = structuredClone(fixture.view)
        historical.task.id = 'review-superseded-fixture'; historical.task.status = 'superseded'
        views.set(historical.task.id, historical)
        await refreshSelect(historical.task.id)
        await uiExpect(inspection.getByRole('status')).toContainText('superseded')
        await uiExpect(inspection.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled()

        await page.evaluate(() => Reflect.set(window, 'ignoreReviewAbort', true))
        let release = () => undefined as void
        const gate = new Promise<void>(resolve => { release = resolve })
        releases.push(release)
        late = { id: historical.task.id, view: { ...historical, task: { ...historical.task, reason: 'LATE REVIEW MUST NEVER REAPPEAR' } }, gate }
        await queue.getByRole('button', { name: 'Refresh review queue', exact: true }).click()
        await uiExpect(queue).toHaveAttribute('aria-busy', 'false')
        await queue.getByRole('list', { name: 'Process acceptance reviews', exact: true }).getByRole('button').filter({ hasText: historical.task.id }).click()
        await uiExpect.poll(() => heldReads).toBe(1)
        const changedProps = { ...fixture.props, blueprint: { ...fixture.props.blueprint, summary: 'Unsaved same-version edits' } }
        await page.evaluate(props => Reflect.get(window, 'mountReview')(props), changedProps)
        release()
        await uiExpect.poll(() => page.evaluate(() => Reflect.get(window, 'reviewAborts'))).toBeGreaterThan(0)
        await uiExpect(queue).not.toContainText('LATE REVIEW MUST NEVER REAPPEAR')
        await uiExpect(queue.getByRole('region', { name: 'Inspected review', exact: true })).toHaveCount(0)
        await queue.getByRole('list', { name: 'Process acceptance reviews', exact: true }).getByRole('button').filter({ hasText: historical.task.id }).click()
        await uiExpect(queue.getByRole('alert')).toContainText('Stale review')
        await uiExpect(queue.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0)
        await page.evaluate(props => Reflect.get(window, 'mountReview')(props), fixture.props)

        const deadline = structuredClone(fixture.view)
        deadline.task.id = 'review-deadline-fixture'; deadline.task.expiresAt = new Date(now + 3_600_000).toISOString()
        views.set(deadline.task.id, deadline)
        await page.clock.install({ time: new Date(now) })
        await refreshSelect(deadline.task.id)
        modal = await acknowledge('Reject')
        const beforeExpiry = writes.length
        await page.clock.fastForward(3_600_001)
        await uiExpect(modal.getByRole('alert')).toContainText('deadline expired')
        await uiExpect(modal.getByRole('button', { name: 'Confirm reject', exact: true })).toBeDisabled()
        expect(writes).toHaveLength(beforeExpiry)
        await capture(page, `${viewport.width}-expired.png`)
      } finally {
        for (const release of releases) release()
        await context.close()
      }
    }
    expect(errors).toEqual([])
    expect(forbidden).toEqual([])
  } finally {
    await writeFile(join(artifacts, 'report.json'), JSON.stringify({ errors, forbidden, mockedWrites: writes.length, frontend: 'isolated temporary Vite; all APIs mocked' }, null, 2))
    await browser.close()
    await frontendServer.close()
  }
}, 180_000)