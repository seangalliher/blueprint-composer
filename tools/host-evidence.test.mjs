import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evidence } from './host-evidence.mts'
import { HostEntry } from '../app/server/agent-host/registry.ts'

const entry = (pid, host = '127.0.0.1') => new HostEntry({
  pid, instanceId: 'private-instance', kind: 'standalone',
  endpoint: { type: 'tcp', host, port: 1234 },
})
const selected = entry(42)
const discover = (...entries) => async () => ({ entries })

test('requires exactly one matching usable entry before connecting', async () => {
  let calls = 0
  const probe = async () => { calls++ }
  for (const args of [[], ['42','--yes'], ['0'], ['42.0'], ['2147483648']])
    assert.equal((await evidence(args, discover(selected), probe)).exit, 64)
  for (const entries of [[entry(43)], [entry(42,'example.invalid')], [selected, entry(42)]])
    assert.equal((await evidence(['42'], discover(...entries), probe)).exit, 2)
  assert.equal(calls, 0)
})

test('pins the requested entry without a credential offer or identifying output', async () => {
  let options
  const result = await evidence(['42'], discover(entry(41),selected), async input => {
    options = input
    return {status:'connected', connection:{protocolVersion:'1.0.0',root:'private'},directories:['private']}
  })
  assert.deepEqual(options,{ target:selected,connection:{timeoutMs:90000} })
  assert.deepEqual(result,{ status:'local-handshake',protocol:'1.0.0',exit:0 })
})

test('does not repeat host errors or private fields in a failure', async () => {
  for (const probe of [
    async () => { throw Error('private') },
    async () => ({status:'unreachable',failure:{detail:'private'}}),
    async () => ({status:'connected',connection:{protocolVersion:'1.0.0 private'}}),
    async () => ({status:'connected',connection:{protocolVersion:'1.0.0'},credential:{}}),
  ]) {
    const result = await evidence(['42'],discover(selected),probe)
    assert.equal(result.exit,1)
    assert.ok(!JSON.stringify(result).includes('private'))
  }
})
