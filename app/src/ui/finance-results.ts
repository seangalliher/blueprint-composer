import { checkedReceipt, type LedgerScope } from '../domain/ledger-check'
import { requestJson } from './workbench'

// Local receipt lookup only. No connection or Studio run is required.
export async function readSavedFinance(scope:LedgerScope, signal?:AbortSignal) {
  const data=await requestJson<{receipt:unknown}>('/api/finance/last-check',{
    method:'POST',body:JSON.stringify(scope),signal,
  })
  return checkedReceipt(scope,data.receipt)
}
