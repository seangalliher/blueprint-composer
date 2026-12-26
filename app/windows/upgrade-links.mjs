// Synthetic test data only. The caller supplies the disposable workspace API.
import assert from 'node:assert/strict'

const reference = {
  name: 'Example supplier review',
  url: 'https://copilotstudio.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222222',
  lifecycle: 'published',
  verification: 'user-linked',
  blueprintVersion: 1,
  linkedAt: '2026-01-01T00:00:00.000Z',
  context: { trigger: 'finance', cowork: 'Compare delivery quantities' },
}

function step(copy, index) {
  const node = copy.nodes.filter(n => n.id.startsWith('step-'))[index]
  assert.ok(node)
  return node.id
}

export function priorLink(copy) {
  return { ...reference, context: { ...reference.context, stepId: step(copy, 0) } }
}

export function verifyMapping(state, changed) {
  const { local, original, copy, design } = state
  assert.equal(copy.version, changed ? 2 : 1)
  assert.equal(design.version, 1)
  assert.deepEqual(original.workflows, [])
  assert.equal(local.version, changed ? 3 : 2)
  const previous = priorLink(copy)
  const expected = changed ? {
    ...previous, lifecycle: 'unknown', blueprintVersion: 2,
    context: { stepId: step(copy, 1), trigger: 'agent', cowork: 'Prepare discrepancy summary' },
  } : previous
  const linkedAt = local.workflows[0]?.linkedAt
  assert.ok(Number.isFinite(Date.parse(linkedAt)))
  assert.deepEqual(local.workflows, [{ ...expected, linkedAt }])
}

export async function reviseMapping(request, before) {
  const { local, copy, directory } = before
  verifyMapping(before, false)
  const revised = await request('blueprints', { ...copy, summary: 'Resolve exceptions with the receiving team' })
  assert.equal(revised.version, 2)
  const updated = await request('process-catalog/review-link', {
    company: directory.companies[0].id, process: local.id, processVersion: local.version,
    blueprint: copy.id, previous: copy.version, current: revised.version, url: reference.url,
    step: step(revised, 1), description: { trigger: 'agent', cowork: 'Prepare discrepancy summary' },
  })
  assert.equal(updated.workflows[0].linkedAt, local.workflows[0].linkedAt)
  verifyMapping({ ...before, copy: revised, local: updated }, true)
}
