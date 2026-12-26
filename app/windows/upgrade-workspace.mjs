// Run with the installed Node runtime on a disposable profile, with Composer closed.
import assert from 'node:assert/strict'
import { priorLink, reviseMapping, verifyMapping } from './upgrade-links.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const [, , mode, workspace, snapshot, scenario] = process.argv
assert(['portfolio', 'mapping'].includes(scenario))
const mapping = scenario === 'mapping'
assert(['seed', 'verify', 'change', 'reopen'].includes(mode))
assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(join(snapshot), join(process.env.RUNNER_TEMP, 'upgrade-verification', 'expected.json'))
assert.equal(join(workspace), join(process.env.LOCALAPPDATA, 'ProcessBlueprintComposer', 'workspace'))
const port = '48962'
const origin = 'http://127.0.0.1:' + port
const api = spawn(process.execPath, ['dist-server/index.js'], {
  env: {
    SYSTEMROOT: process.env.SYSTEMROOT,
    USERPROFILE: process.env.USERPROFILE,
    LOCALAPPDATA: process.env.LOCALAPPDATA,
    PBC_DATA_DIR: workspace,
    PBC_DESKTOP: '1',
    PBC_DEV_ORIGINS: '',
    PORT: port,
  },
  windowsHide: true,
  stdio: ['pipe', 'pipe', 'inherit'],
})
const closed = once(api, 'exit')
async function request(path, body) {
  const response = await fetch(origin + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Origin: origin, 'Content-Type': 'application/json', Connection: 'close' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  assert(response.ok, path + ' returned ' + response.status)
  return response.json()
}
const title = 'Upgrade rehearsal'
const source = '1. Compare the invoice to the receipt.\n2. Record the discrepancy.'
async function capture() {
  const directory = await request('companies')
  assert.equal(directory.companies.length, 1)
  assert.equal(directory.adoptions.length, 1)
  const link = directory.adoptions[0]
  const items = await request('process-catalog')
  const original = items.find(p => p.name === title)
  const local = items.find(p => p.id === link.processId)
  assert.equal(link.companyId, directory.companies[0].id)
  assert.equal(link.sourceId, original.id)
  assert.equal(local.blueprintId, link.blueprintId)
  assert.notEqual(original.blueprintId, local.blueprintId)
  assert.equal(local.ownerRole, 'Finance lead')
  assert.equal(local.version, mode === 'reopen' && mapping ? 3 : 2)
  const design = await request('blueprints/' + original.blueprintId)
  const copy = await request('blueprints/' + local.blueprintId)
  assert(design.sources.some(s => s.text === source))
  for (const b of [design, copy]) {
    assert.deepEqual(b.nodes.filter(n => n.id.startsWith('step-')).map(n => n.label),
      ['Compare the invoice to the receipt.', 'Record the discrepancy.'])
  }
  const state = { directory, original, local, design, copy }
  if (mapping) verifyMapping(state, mode === 'reopen')
  return state
}
try {
  const [line] = await Promise.race([once(api.stdout, 'data'), closed.then(() => { throw Error('API exited early') })])
  assert(line.toString().includes(origin))
  if (mode === 'seed') {
    assert.equal((await request('companies')).companies.length, 0)
    const saved = await request('guide/save', { title, source })
    assert.equal(saved.pilot, false)
    const original = (await request('process-catalog')).find(p => p.name === title)
    const company = await request('companies', { name: 'Example North', entity: '', version: 1 })
    const local = await request('companies/adopt', {
      companyId: company.id, companyVersion: company.version, processId: original.id,
      processVersion: original.version, blueprintVersion: 1, owner: 'Clerk', reviewer: 'Controller',
      metric: 'Minutes', goal: 'Shorten review', today: 'Manual review', changes: 'Assign lead', direction: 'reduce',
    })
    const workflows = mapping ? [priorLink(await request('blueprints/' + local.blueprintId))] : local.workflows
    await request('process-catalog', { ...local, ownerRole: 'Finance lead', workflows })
    writeFileSync(snapshot, JSON.stringify(await capture()), { flag: 'wx' })
  } else {
    const expected = JSON.parse(readFileSync(snapshot, 'utf8'))
    const actual = await capture()
    if (mode === 'reopen') {
      assert.equal(actual.directory.companies[0].name, 'After backup')
      assert.deepEqual(actual.original, expected.original)
      assert.deepEqual(actual.design, expected.design)
      assert.equal(actual.local.id, expected.local.id)
      if (mapping) assert.equal(actual.local.workflows[0].linkedAt, expected.local.workflows[0].linkedAt)
    } else assert.deepEqual(actual, expected)
    if (mode === 'change') {
      if (mapping) await reviseMapping(request, expected)
      const changed = await request('companies', { ...expected.directory.companies[0], name: 'After backup' })
      assert.equal(changed.name, 'After backup')
      assert.equal((await request('companies')).companies[0].name, changed.name)
    }
  }
} finally {
  api.stdin.end()
  assert.equal((await closed)[0], 0)
}
const db = new DatabaseSync(join(workspace, 'blueprints.sqlite'), { readOnly: true })
try {
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0)
} finally { db.close() }
if (mapping) console.log('Verified owner link, step, trigger, Cowork description and revision (' + mode + ')')
console.log('Verified company, process revision, independent design, evidence and SQLite integrity (' + mode + ')')
