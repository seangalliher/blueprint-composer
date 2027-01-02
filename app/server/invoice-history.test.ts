import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { CheckReceipt } from '../src/domain/invoice-check-receipt.js'
import { BlueprintStore } from './store.js'

it('keeps unconfirmed shutdowns visible past 50 newer drafts for the same company after restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'invoice-history-'))
  let store = new BlueprintStore(dir, [])
  try {
    const company = randomUUID()
    const environment = randomUUID()
    function draft(owner = company): CheckReceipt {
      const entry = {
        company: owner, process: randomUUID(), version: 1, fingerprint: 'a'.repeat(64),
        blueprintVersion: 1, entity: 'NW02', environment,
        url: 'https://copilotstudio.microsoft.com/environments/' + environment + '/flows/' + randomUUID(),
        draftRevision: 'first', created: new Date().toISOString(),
      }
      store.recordInvoiceCheck(entry)
      return entry
    }
    const pending = draft()
    store.beginInvoiceAttempt(pending, 'absent')
    const observed = draft()
    store.beginInvoiceAttempt(observed, 'present')({
      executionRequested: new Date().toISOString(), observed: 'present',
    })
    const disabled = draft()
    store.beginInvoiceAttempt(disabled, 'absent')({ disabledAt: new Date().toISOString() })
    const recent = Array.from({ length: 50 }, () => draft()).reverse()
    store.beginInvoiceAttempt(recent[0], 'absent')
    const other = draft(randomUUID())
    store.beginInvoiceAttempt(other, 'present')
    store.close()
    store = new BlueprintStore(dir, [])

    const history = store.invoiceChecks(company)
    expect(history.map(item => item.url)).toEqual([...recent, observed, pending].map(item => item.url))
    expect(history.at(-2)?.attempt).toMatchObject({ observed: 'present' })
    expect(history.at(-1)?.attempt?.disabledAt).toBeUndefined()
    expect(history.at(-1)?.run).toBeUndefined()
    expect(() => store.beginInvoiceAttempt(pending, 'absent')).toThrow()
    expect(store.invoiceChecks(other.company).map(item => item.url)).toEqual([other.url])
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
