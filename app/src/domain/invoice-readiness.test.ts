import { expect, it } from 'vitest'
import { comparisonWindow, invoiceFinanceGap } from './invoice-readiness'

const now=Date.parse('2026-01-01T12:00:00Z')
const step={state:'confirmed' as const,started:new Date(now-comparisonWindow-1000).toISOString()}
const comparison={country:true,currency:true,calendar:true,ledger:true}
const progress=(offset:number)=>({company:step,ledger:step,check:{checkedAt:new Date(now+offset).toISOString(),comparison}})

it('requires a fresh comparison after both setup events',()=>{
  expect(invoiceFinanceGap(progress(-comparisonWindow),now)).toBe('')
  expect(invoiceFinanceGap(progress(-comparisonWindow-1),now)).toContain('expired')
  expect(invoiceFinanceGap(progress(-comparisonWindow-1000),now)).toContain('after')
  expect(invoiceFinanceGap(progress(1),now)).toContain('clock')
  expect(invoiceFinanceGap({...progress(0),ledger:{...step,state:'uncertain'}},now)).toContain('Reconcile')
  expect(invoiceFinanceGap({...progress(0),company:undefined},now)).toContain('legal entity')
  expect(invoiceFinanceGap({...progress(0),check:undefined},now)).toContain('Compare')
})

it.each(['company','ledger'])('requires a new comparison after recovering the %s receipt',key=>{
  const recovered={...step,reconciledAt:new Date(now-1000).toISOString()}
  expect(invoiceFinanceGap({...progress(-1000),[key]:recovered},now)).toContain('after')
  expect(invoiceFinanceGap({...progress(-2000),[key]:recovered},now)).toContain('after')
  expect(invoiceFinanceGap({...progress(0),[key]:recovered},now)).toBe('')
})

it('identifies only settings that failed comparison',()=>{
  const evidence=progress(0)
  evidence.check.comparison={...comparison,currency:false,ledger:false}
  const message=invoiceFinanceGap(evidence,now)
  expect(message).toContain('Accounting currency, Chart of accounts')
  expect(message).not.toContain('Fiscal calendar')
})
