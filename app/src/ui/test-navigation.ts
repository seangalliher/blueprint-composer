import { expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import type { Page, Route } from 'playwright-core'
import { canonicalArtifactJson } from '../domain/capabilities'
import type { Blueprint } from '../domain/contracts'
import { hashDecisionValue } from '../domain/decision-lab'
import type { ManagedProcess } from '../domain/process-catalog'

/** The width at or below which the app uses its compact layout. Keep it in step with the media query in App.tsx. */
const COMPACT_NAVIGATION_MAX_WIDTH = 960

/**
 * Whether the page is at a compact width. It comes from the viewport the test set, not from what is on screen, because the
 * layout follows a resize a moment later and a one-shot check of the page can still see the old one on a slow machine.
 */
function compactViewport(page: Page): boolean {
  return (page.viewportSize()?.width ?? Number.POSITIVE_INFINITY) <= COMPACT_NAVIGATION_MAX_WIDTH
}

export async function workspaceNavigation(page: Page) {
  const trigger = page.getByRole('button', { name: 'Open navigation', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Navigation', exact: true })
  if (compactViewport(page)) {
    if (!await dialog.isVisible()) {
      // Waits for the compact layout, whose trigger is not on screen until the layout has followed the resize.
      await expect(trigger).toBeVisible()
      await trigger.focus()
      await trigger.press('Enter')
      await expect(dialog).toBeVisible()
    }
  } else {
    await expect(trigger).toBeHidden()
  }
  return page.getByRole('navigation', { name: 'Workspace navigation', exact: true })
}

export async function openWorkspaceView(page: Page, name: 'Home' | 'Processes' | 'Templates' | 'Observations') {
  const navigation = await workspaceNavigation(page)
  await navigation.getByRole('link', { name, exact: true }).press('Enter')
  await expect(page).toHaveURL(new RegExp(`[?&]view=${name.toLowerCase()}(?:&|$)`))
  const trigger = page.getByRole('button', { name: 'Open navigation', exact: true })
  if (compactViewport(page)) {
    await expect(page.getByRole('dialog', { name: 'Navigation', exact: true })).toHaveCount(0)
    await expect(trigger).toBeFocused()
  } else {
    await expect(navigation.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page')
  }
}

export async function openBlueprintView(page: Page, name: 'Design' | 'Decision Lab' | 'Workflows') {
  const link = page.getByRole('navigation', { name: 'Blueprint views', exact: true }).getByRole('link', { name: name === 'Workflows' ? /^Workflows\s*\d*$/ : name, exact: true })
  await link.press('Enter')
  await expect(link).toHaveAttribute('aria-current', 'page')
}

/** The list row button that selects a process. Its accessible name is the visible name and business area, so it is matched on the visible name alone. */
export function processListButton(page: Page, name: string) {
  const exactName = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
  return page.locator('button.pc-process-button').filter({ has: page.locator('strong', { hasText: exactName }) })
}

/** The detail pane's button that opens a process's workflows. Its accessible name carries the workflow count after the visible label. */
export function openWorkflowsButton(page: Page) {
  return page.getByRole('button', { name: /^Open workflows\b/ })
}

export async function mockEmptyOutcomePlans(route: Route, snapshots: Blueprint[], processes: ManagedProcess[]): Promise<boolean> {
  const url = new URL(route.request().url())
  const match = /^\/api\/processes\/([^/]+)\/outcome-plans$/.exec(url.pathname)
  if (route.request().method() !== 'GET' || !match) return false
  const process = processes.find(process => process.id === decodeURIComponent(match[1]) && process.version === Number(url.searchParams.get('processVersion')))
  const blueprint = snapshots.find(blueprint => blueprint.id === process?.blueprintId && blueprint.version === Number(url.searchParams.get('blueprintVersion')))
  if (!process || !blueprint) { await route.fulfill({ status: 404, json: { error: 'Exact plan source revision unavailable.' } }); return true }
  const context = { workspaceId: 'local', processId: process.id, processRevision: { version: process.version, contentHash: await hashDecisionValue(process) },
    blueprintRevision: { blueprintId: blueprint.id, version: blueprint.version, contentHash: await hashDecisionValue(blueprint), revisionId: `revision-${await hashDecisionValue({ processId: process.id, processVersion: process.version, blueprintId: blueprint.id, version: blueprint.version })}` } }
  await route.fulfill({ json: { context, currentVersion: 0, current: null, revisions: [], page: { limit: Number(url.searchParams.get('limit') ?? '10'), offset: Number(url.searchParams.get('offset') ?? '0'), total: 0, hasMore: false } } })
  return true
}

export async function mockBlueprintRevisionHistory(route: Route, snapshots: Blueprint[], processes?: ManagedProcess[]): Promise<boolean> {
  if (processes && await mockEmptyOutcomePlans(route, snapshots, processes)) return true
  const url = new URL(route.request().url())
  if (route.request().method() === 'GET' && url.pathname === '/api/setup-check') {
    await route.fulfill({
      json: {
        checkedAt: '2026-12-12T00:00:00.000Z',
        ok: true,
        checks: [
          { id: 'node', label: 'Node.js runtime', required: true, status: 'ok', summary: 'Node.js 24.0.0 meets the >= 24.0.0 requirement.' },
          { id: 'env', label: 'Root .env file', required: false, status: 'ok', summary: 'Root .env exists and uses current configuration names.' },
          { id: 'port', label: 'API port', required: true, status: 'ok', summary: 'Process Blueprint API is running on 127.0.0.1:4174.' },
          { id: 'browser', label: 'Copilot Studio browser endpoint', required: false, status: 'skipped', summary: 'Browser transport is not configured (optional for offline and MCP use).' },
          { id: 'studio-bridge', label: 'Copilot Studio MCP bridge', required: false, status: 'warn', summary: 'Copilot Studio MCP bridge is not installed (optional unless using MCP transport).' },
          { id: 'copilot-host', label: 'Persistent Copilot host', required: false, status: 'warn', summary: 'No standalone Copilot agent host is running (optional; needed only for helper agents).' },
        ],
      },
    })
    return true
  }
  const match = /^\/api\/blueprints\/([^/]+)\/revisions$/.exec(url.pathname)
  if (route.request().method() !== 'GET' || !match) return false
  const limit = Number(url.searchParams.get('limit') ?? '50')
  const offset = Number(url.searchParams.get('offset') ?? '0')
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 100_000) {
    await route.fulfill({ status: 422, json: { code: 'INVALID_REQUEST', error: 'Revision page exceeds the server contract.' } })
    return true
  }
  const id = decodeURIComponent(match[1])
  const available = [...new Map(snapshots.filter(snapshot => snapshot.id === id).map(snapshot => [snapshot.version, snapshot])).values()].sort((left, right) => left.version - right.version)
  if (!available.length) {
    await route.fulfill({ status: 404, json: { error: 'No retained revisions exist for this blueprint.' } })
    return true
  }
  const metadata = available.map((snapshot, index) => ({
    id, version: snapshot.version, contentHash: createHash('sha256').update(canonicalArtifactJson(snapshot)).digest('hex'),
    hashAlgorithm: 'sha256', canonicalization: 'sorted-json-v1', parentVersion: available[index - 1]?.version ?? null,
    revertedFromVersion: null, origin: index ? 'edit' : snapshot.version === 1 ? 'seed' : 'migration',
    recordedAt: '2026-09-12T00:00:00.000Z', authorIdentity: null, changeReason: 'Isolated retained revision fixture.',
  }))
  const revisions = metadata.slice(offset, offset + limit)
  const history = {
    id, currentVersion: available.at(-1)!.version, firstAvailableVersion: available[0].version,
    earlierHistory: available[0].version > 1 ? 'unknown' : 'none', revisions,
    page: { limit, offset, total: metadata.length, hasMore: offset + revisions.length < metadata.length },
  }
  await route.fulfill({ json: history })
  return true
}