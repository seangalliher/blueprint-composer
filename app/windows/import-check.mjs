import { expect } from '@playwright/test'

// Time the initial write separately from loading the new diagram. These
// walkthroughs each start with a fresh local database and one process.
export async function importReviewedProcess(page, ownerRole) {
  const endpoint = new URL('/api/packs/import', page.url()).href
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'POST', { timeout: 20000 }),
    page.getByRole('button', { name: 'Add to my library', exact: true }).click(),
  ])
  expect(response.status(), 'Save reviewed process to the local library').toBe(201)
  const result = await response.json()
  expect(result).toMatchObject({ persisted: true, replayed: false, externalCalls: 0 })
  expect(result.pack.processes).toHaveLength(1)
  const { process } = result.pack.processes[0]
  expect(process.ownerRole).toBe(ownerRole)
  await expect(page).toHaveTitle(process.name + ' · Blueprint Composer', { timeout: 15000 })
  await expect(page.locator('.drawing-room .lane-board')).toBeVisible({ timeout: 15000 })
}
