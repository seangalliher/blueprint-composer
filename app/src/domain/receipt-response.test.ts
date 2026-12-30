import { expect, it } from 'vitest'
import { checkReceiptResponse, receiptSourceDifference } from './receipt-response'
import examples from './split-receipts.json'
import invoice from './invoice-lines.json'

it('compares the complete inert source and reports only a line number',()=>{
  const source='# template\ndef main(inputs):\n    return 1\n'
  expect(receiptSourceDifference(source.replaceAll('\n','\r\n'),source)).toBeUndefined()
  for(const text of [source.trimEnd(),source+'private',source.replace('    ','\t'),source.replace('1','0')]){
    expect(receiptSourceDifference(text,source)).toMatch(/^First difference at line [34]\./)
    expect(receiptSourceDifference(text,source)).not.toContain('private')
  }
  expect(receiptSourceDifference('',source)).toContain('Paste')
  expect(receiptSourceDifference('x'.repeat(16385),source)).toContain('too long')
})

it('accepts every bundled result independent of object key order', () => {
  for (const {expected} of [...examples, ...invoice.cases]) {
    const reordered = Object.fromEntries(Object.entries(expected).reverse())
    expect(checkReceiptResponse(JSON.stringify(reordered, null, 2), expected)).toBeUndefined()
  }
})

it('requires a complete typed result and explicit human review', () => {
  const expected = examples[1].expected
  const json = JSON.stringify(expected)
  for (const raw of ['', ' ', 'timeout', 'null', '[]', '{}', ' '.repeat(8193) + json,
    json.replace('2000', '2000.0000000000000001'), json.replace('2000','"2000"'),
    json.replace('true', 'false'), json.replace('true','"true"'),
    json.replace('{','{"requiresReview":false,'), json.replace('{','{"other":true,'),
    JSON.stringify({...expected, reason:undefined})]) {
    expect(checkReceiptResponse(raw, expected)).toBeTruthy()
  }
  const duplicate = examples[3].expected
  expect(checkReceiptResponse(JSON.stringify({...duplicate, receivedUnits:0}),duplicate)).toContain('receivedUnits')
})

it('flags changed policies, missing rows, and unexpected nested fields without reflecting input', () => {
  const expected = invoice.cases[0].expected
  const check = (lines: unknown[]) => checkReceiptResponse(JSON.stringify({...expected,lines}), expected)
  expect(check(expected.lines.slice(1))).toContain('number of invoice lines')
  expect(check(invoice.cases[1].expected.lines)).toContain('Line 1 · priceVariance')
  expect(check([...expected.lines].reverse())).toContain('Line 1 · order')
  const result = check([expected.lines[0], {...expected.lines[1], privateField:'hidden'}])
  expect(result).toContain('Line 2 contains unexpected fields')
  expect(result).not.toMatch(/privateField|hidden/)
})
