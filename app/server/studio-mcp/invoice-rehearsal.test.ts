import { simulateTolerance } from '../../src/domain/invoice-simulation.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { compareBuyerLoad, exampleBatch } from '../../src/domain/buyer-load.js'
import { exampleLine, rehearseInvoice } from '../../src/domain/invoice-rehearsal.js'
import { REPO_ROOT } from '../paths.js'
import { invoicePilot } from './invoice-pilot.js'
import { compileStudioWorkflowDefinition, EMBEDDED_AGENT_NODE_BINDING } from './workflow-compiler.js'

// Evaluate only the fixed expression vocabulary emitted for this pilot. No service or dynamic code.
function interpret(expression: string, input: Record<string, unknown>) {
  let rest = expression.slice(1)
  function read(): unknown {
    const token = /^(?:json\(triggerBody\(\)\?\['caseDetails'\]\)\?\['(\w+)'\]|'([^']*)'|(\d+)|(\w+)\()/.exec(
      rest,
    )
    if (!token) throw Error('Unexpected expression')
    rest = rest.slice(token[0].length)
    if (token[1]) return input[token[1]]
    if (token[2] !== undefined) return token[2]
    if (token[3]) return Number(token[3])
    const values = [read()]
    while (rest.startsWith(',')) {
      rest = rest.slice(1)
      values.push(read())
    }
    if (!rest.startsWith(')')) throw Error('Unclosed call')
    rest = rest.slice(1)
    const [a, b, c] = values
    switch (token[4]) {
      case 'if':
        return a ? b : c
      case 'equals':
        return a === b
      case 'and':
        return values.every(Boolean)
      case 'or':
        return values.some(Boolean)
      case 'not':
        return !a
      case 'max':
        return Math.max(Number(a), Number(b))
      case 'sub':
        return Number(a) - Number(b)
      case 'mul':
        return Number(a) * Number(b)
      case 'greater':
        return Number(a) > Number(b)
      case 'greaterOrEquals':
        return Number(a) >= Number(b)
      default:
        throw Error('Unknown operator')
    }
  }
  const result = read()
  if (rest || !expression.startsWith('@')) throw Error('Invalid expression')
  return result
}

const sop = readFileSync(
  join(REPO_ROOT, 'samples/process-documents/source-to-pay/invoice-exception-triage.md'),
  'utf8',
)
const routine = 'AP - routine review',
  buyer = 'Buyer - verify price',
  receiving = 'Receiving - reconcile quantities',
  prior = 'AP - check prior posting'
const cases: [Partial<typeof exampleLine>, string, string][] = [
  [{}, routine, buyer],
  [{ invoice: '98.50' }, routine, buyer],
  [{ invoice: '101' }, routine, routine],
  [{ invoice: '102' }, routine, buyer],
  [{ invoice: '102.01' }, buyer, buyer],
  [{ invoice: '101', ordered: '100', received: '100', billed: '100' }, routine, routine],
  [{ invoice: '101', ordered: '101', received: '101', billed: '101' }, buyer, buyer],
  [{ invoice: '300', received: '0' }, receiving, receiving],
  [{ ordered: '2' }, receiving, receiving],
  [{ received: '0', posted: '1' }, prior, prior],
  [{ order: '0.01', invoice: '0.02' }, buyer, buyer],
]

it.each([false, true])(
  'compares rehearsal outcomes with compiled decision and branch text, strict=%s',
  (strict) => {
    const { plan } = invoicePilot(sop, undefined, undefined, strict)
    const { actions } = compileStudioWorkflowDefinition(plan, EMBEDDED_AGENT_NODE_BINDING).definition
    const step = actions.cond_1_step_4 as {
      expression: { and: { equals: [string, number] }[] }
      actions: Record<string, { inputs: string }>
      else: { actions: Record<string, { inputs: string }> }
    }
    const [condition, expected] = step.expression.and[0]!.equals
    const batch = compareBuyerLoad(exampleBatch, '15', '60')!
    const projected = strict ? batch.strict : batch.standard
    const routes = exampleBatch.map((line, index) => {
      const input = rehearseInvoice(line).input!
      const investigate = interpret(condition, input) === expected
      const branch = Object.values(investigate ? step.actions : step.else.actions)[0]!.inputs
      const route = investigate ? interpret(branch, input) : branch
      expect(batch.cases[index][strict ? 'strict' : 'standard']).toBe(route)
      return route
    })
    expect(projected.count).toBe(routes.filter(route => route === buyer).length)
    for (const item of simulateTolerance('2%','1%')!.rows) {
      const input = rehearseInvoice(item.line).input!
      const investigate = interpret(condition, input) === expected
      const branch = Object.values(investigate ? step.actions : step.else.actions)[0]!.inputs
      expect(investigate ? interpret(branch, input) : branch).toBe((strict ? item.next : item.previous).route)
    }
    for (const [patch, standard, tighter] of cases) {
      const result = rehearseInvoice({ ...exampleLine, ...patch })
      if (!result.input) throw Error('Invalid case')
      const route = strict ? tighter : standard
      expect((strict ? result.strict : result.standard).route).toBe(route)
      const investigate = interpret(condition, result.input) === expected
      expect(investigate).toBe(route !== routine)
      const branch = Object.values(investigate ? step.actions : step.else.actions)[0]!.inputs
      expect(investigate ? interpret(branch, result.input) : branch).toBe(route)
    }
  },
)

it('accepts only bounded whole quantities and positive USD cents', () => {
  for (const patch of [
    { order: '0' },
    { invoice: '2.001' },
    { invoice: '1e3' },
    { ordered: '0' },
    { posted: '-1' },
    { received: '' },
    { billed: '1.5' },
    { ordered: '1000000' },
  ]) {
    expect(rehearseInvoice({ ...exampleLine, ...patch }).input).toBeUndefined()
  }
  expect(rehearseInvoice({ ...exampleLine, invoice: '1.1' }).input?.invoiceCents).toBe(110)
})
