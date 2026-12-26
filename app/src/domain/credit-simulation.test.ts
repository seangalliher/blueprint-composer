import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProcessNode } from './contracts'
import {
  commasBeforeDisjunction,
  DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
  DEFAULT_CREDIT_SIMULATION_INPUTS,
  parseCreditSimulationInputs,
  formatMoneyUsd,
  leadingNegatorBody,
  projectBlueprintCreditOutcomes,
  readEdgeLabel,
  refusalEdgesOf,
  selectPathNodes,
  simulateBlueprintCredits,
} from './credit-simulation'
import { createGuidedDemo } from './guided-demo'
import { ADVERSARIAL_EDGE_LABELS, denseCyclicBlueprint, wideDecisionBlueprint } from './process-kit-fixtures'
import { getSeedBlueprints } from './seeds'

describe('edge label classification', () => {
  /** The separator pattern as it was before issue 117: the blanks around a separator belonged to it, which is quadratic on a run of blanks. */
  const LEGACY_SEPARATOR = /(\s*(?:;|--|—|,|\b(?:but|yet|however|although|though|except|still|otherwise|and|or|nor)\b|\/)\s*)/i
  const TOKENS = [
    'no', 'not', 'without', 'zero', 'none', 'never', 'failed to', 'approved', 'approval', 'rejected', 'denied', 'missing', 'incomplete', 'invalid',
    'errors', 'duplicate', 'fields', 'within budget', 'ok', 'yes', 'continue', 'timed out', 'stop', 'escalate', 'already exists', 'verified',
    'or', 'nor', 'and', 'but', 'yet', 'however', 'otherwise', 'although', ',', ';', '/', '--', '—', ' ', '  ', '\t', '\n', '\u00a0', 'a', 'x1', 'e-mail', 'é',
  ]

  it('reads a label as it did when a separator carried the blanks around it, on random labels built from the words that it reads', () => {
    let state = 117
    const random = () => {
      state = (state + 0x6d2b79f5) | 0
      let value = Math.imul(state ^ (state >>> 15), 1 | state)
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296
    }
    const sentiments = { refusal: 0, positive: 0, neutral: 0 }
    const samples = 120_000
    for (let sample = 0; sample < samples; sample += 1) {
      let label = ''
      for (let count = 1 + Math.floor(random() * 11); count > 0; count -= 1) label += `${TOKENS[Math.floor(random() * TOKENS.length)]}${random() < 0.7 ? ' ' : ''}`
      const expected = readEdgeLabel(label, LEGACY_SEPARATOR)
      sentiments[expected.sentiment] += 1
      const actual = readEdgeLabel(label)
      if (actual.sentiment !== expected.sentiment || actual.refusalText !== expected.refusalText) throw new Error(`The readings differ on ${JSON.stringify(label)}: ${JSON.stringify(expected)} against ${JSON.stringify(actual)}.`)
    }
    // Every outcome is common, so the comparison is not vacuous.
    for (const count of Object.values(sentiments)) expect(count).toBeGreaterThan(samples * 0.05)
  })

  it('finds the commas before a disjunction as the loop that it replaced did, on random separators', () => {
    // The loop as it was: from a separator, read on through further separators until one is not a comma.
    const original = (tokens: readonly string[], sepIndex: number): boolean => {
      for (let j = sepIndex + 2; j < tokens.length; j += 2) {
        const nextSep = tokens[j].trim().toLowerCase()
        if (nextSep === 'or' || nextSep === 'nor') return true
        if (nextSep !== ',') return false
      }
      return false
    }
    const separators = [',', ' , ', ',', 'or', ' OR ', 'nor', ';', 'and', '/', 'but']
    let state = 1170
    const random = () => {
      state = (state + 0x6d2b79f5) | 0
      let value = Math.imul(state ^ (state >>> 15), 1 | state)
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296
    }
    let carrying = 0
    for (let sample = 0; sample < 20_000; sample += 1) {
      const tokens: string[] = ['text']
      for (let count = Math.floor(random() * 9); count > 0; count -= 1) tokens.push(separators[Math.floor(random() * separators.length)], 'text')
      const precedes = commasBeforeDisjunction(tokens)
      for (let index = 1; index < tokens.length; index += 2) {
        const expected = original(tokens, index)
        if (expected) carrying += 1
        if ((precedes[index] === true) !== expected) throw new Error(`The answers differ at ${index} of ${JSON.stringify(tokens)}.`)
      }
    }
    expect(carrying).toBeGreaterThan(1000)
  })

  it('finds the body after a leading negator as the pattern that it replaced did, on random text with line breaks and unusual blanks', () => {
    const LEGACY = /^(?:no|not|without|zero|none|never|failed\s+to)\b\s*(.*)$/i
    const pieces = ['no', 'No', 'NOT', 'without', 'zero', 'none', 'never', 'failed', 'to', 'failed  to', 'nothing', 'nobody', 'know', 'x', 'approved', 'a-b', '1', ',', '.', ' ', '  ', '\t', '\n', '\r\n', '\r', '\u2028', '\u2029', '\u00a0', '\u3000', '\ufeff', '\v', '\f', 'é']
    let state = 1171
    const random = () => {
      state = (state + 0x6d2b79f5) | 0
      let value = Math.imul(state ^ (state >>> 15), 1 | state)
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296
    }
    let matched = 0
    let refused = 0
    for (let sample = 0; sample < 150_000; sample += 1) {
      let text = ''
      for (let count = 1 + Math.floor(random() * 8); count > 0; count -= 1) text += pieces[Math.floor(random() * pieces.length)]
      const expected = LEGACY.exec(text)?.[1]
      if (expected === undefined) refused += 1
      else matched += 1
      if (leadingNegatorBody(text) !== expected) throw new Error(`The readings differ on ${JSON.stringify(text)}: ${JSON.stringify(expected)} against ${JSON.stringify(leadingNegatorBody(text))}.`)
    }
    expect(matched).toBeGreaterThan(10_000)
    expect(refused).toBeGreaterThan(10_000)
  })

  it('reads a label of every adversarial shape, as long as a label can be, in linear time', () => {
    const size = 4000
    const repeat = (unit: string) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size)
    const shapes: Record<string, string> = {
      'a run of blanks': `x${' '.repeat(size - 2)}q`,
      'a negator, a run of blanks and a line break': `${'no'.padEnd(size - 8, ' ')}x\nz-0000`,
      'a negator, a run of blanks and a carriage return': `${'no'.padEnd(size - 8, ' ')}x\rz-0000`,
      'a negator, a line break and a run of blanks': `no x\n${' '.repeat(size - 6)}z`,
      'lines of blanks': repeat('no   \n  x '),
      'blanks around a comma': `${' '.repeat(size / 2)},${' '.repeat(size / 2)}`,
      'no, no, no': repeat('no '),
      'approved approved': repeat('approved '),
      'approved and a run of blanks': `approved${' '.repeat(size)}z`,
      'within and a run of blanks': `within${' '.repeat(size)}x`,
      'not approved, not approved': repeat('not approved, '),
      'and or nor': repeat('and or nor '),
      'commas': repeat(', '),
      'hyphenated words': repeat('a-'),
      'a long word': 'a'.repeat(size),
      'already and a run of blanks': `already${' '.repeat(size)}x`,
      'timed and out': `timed${' '.repeat(size)}x`,
      'failed to and blanks': `failed${' '.repeat(size)}to`,
      'a negator and a long body': `no ${'a '.repeat(size / 2)}`,
    }
    // The old separator needed about 11 ms for one label of this length, so each shape is read fifty times.
    for (const [name, label] of Object.entries(shapes)) {
      const started = performance.now()
      for (let repetition = 0; repetition < 50; repetition += 1) readEdgeLabel(label)
      expect(performance.now() - started, name).toBeLessThan(100)
    }
  })
})

describe('refusal edges of a step', () => {
  it('simulates every path through a dense cyclic graph whose edges all have the longest labels, in a second or two', () => {
    const cyclic = denseCyclicBlueprint(4000)
    const started = performance.now()
    projectBlueprintCreditOutcomes(cyclic)
    expect(performance.now() - started).toBeLessThan(2500)
  }, 60_000)
  it.each(ADVERSARIAL_EDGE_LABELS.map(({ shape, labelFor }) => [shape, labelFor] as const))('simulates every path through a decision with the most outcomes and the longest labels, with %s, in a second or two', (_shape, labelFor) => {
    const wide = wideDecisionBlueprint(labelFor)
    const started = performance.now()
    projectBlueprintCreditOutcomes(wide)
    expect(performance.now() - started).toBeLessThan(2500)
  }, 60_000)
  it('finds them as asking about every other edge for each edge did, on random fan-outs with shared, ending and missing targets', () => {
    type Fan = { id: string; to: string; label?: string }
    // The function as it was: each edge asked about every other edge.
    const original = (edge: Fan, byId: Map<string, ProcessNode>, siblings: Fan[]): boolean => {
      const sentiment = readEdgeLabel(edge.label).sentiment
      if (sentiment === 'refusal') return true
      if (sentiment === 'positive') return false
      if (siblings.some(sibling => sibling.to !== edge.to && readEdgeLabel(sibling.label).sentiment === 'refusal')) return false
      const target = byId.get(edge.to)
      const hasNonEndSibling = siblings.some(sibling => sibling.to !== edge.to && byId.get(sibling.to)?.kind !== 'end')
      return target?.kind === 'end' && hasNonEndSibling
    }
    const labels = [undefined, '', 'Approved', 'Rejected', 'No errors', 'Missing information', 'Otherwise', 'Escalate', 'Maybe later', 'Continue', 'Duplicate found', 'Within budget', 'Stop']
    const kinds: ProcessNode['kind'][] = ['end', 'end', 'action', 'decision', 'rule']
    let state = 1173
    const random = () => {
      state = (state + 0x6d2b79f5) | 0
      let value = Math.imul(state ^ (state >>> 15), 1 | state)
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296
    }
    let inferred = 0
    let blocked = 0
    let explicit = 0
    for (let sample = 0; sample < 20_000; sample += 1) {
      const count = 1 + Math.floor(random() * 5)
      const byId = new Map<string, ProcessNode>()
      for (let index = 0; index < count; index += 1) byId.set(`t${index}`, { id: `t${index}`, kind: kinds[Math.floor(random() * kinds.length)], label: `T${index}`, lane: 'Ops', description: 'A step.', evidenceIds: [] })
      // The last target is not a step.
      const edges: Fan[] = Array.from({ length: 1 + Math.floor(random() * 6) }, (_, index) => ({ id: `e${index}`, to: `t${Math.floor(random() * (count + 1))}`, label: labels[Math.floor(random() * labels.length)] }))
      const expected = edges.filter(edge => original(edge, byId, edges))
      const actual = refusalEdgesOf(edges, byId)
      if (actual.map(edge => edge.id).join() !== expected.map(edge => edge.id).join()) throw new Error(`The refusals differ for ${JSON.stringify(edges)} to ${JSON.stringify([...byId.values()].map(node => [node.id, node.kind]))}.`)
      if (expected.some(edge => readEdgeLabel(edge.label).sentiment !== 'refusal')) inferred += 1
      else if (expected.some(edge => readEdgeLabel(edge.label).sentiment === 'refusal')) explicit += 1
      if (edges.some(edge => readEdgeLabel(edge.label).sentiment === 'neutral' && byId.get(edge.to)?.kind === 'end') && edges.some(edge => readEdgeLabel(edge.label).sentiment === 'refusal') && !expected.some(edge => readEdgeLabel(edge.label).sentiment !== 'refusal')) blocked += 1
    }
    // Each way of being a refusal, and a refusal that keeps another from being one, is common, so the comparison is not vacuous.
    expect(inferred).toBeGreaterThan(500)
    expect(explicit).toBeGreaterThan(500)
    expect(blocked).toBeGreaterThan(500)
  })
})

describe('Copilot Credit, token, and Dynamics 365 ERP MCP Server simulation (#73)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('computes the monthly human hours freed from the unrounded weighted minutes, not from the rounded per-case figure', () => {
    const blueprint = getSeedBlueprints()[0]
    const assumptions = { ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS, monthlyCases: 1_000_000, baselineManualMinutesPerCase: 4.001, outcomeMix: { normal: 0.999, missing: 0.001, rejected: 0, repeat: 0 } }
    const projection = projectBlueprintCreditOutcomes(blueprint, assumptions)
    const weighted = 0.999 * projection.paths.normal.humanMinutes + 0.001 * projection.paths.missing.humanMinutes
    expect(projection.monthlyHumanHoursFreed).toBeCloseTo(((4.001 - weighted) * 1_000_000) / 60, 6)
    expect(projection.expectedHumanMinutesPerCase).toBe(Math.round(weighted * 100) / 100)
    // The rounded per-case figure would put the answer tens of hours off, and on the other side of zero.
    const fromRounded = ((4.001 - projection.expectedHumanMinutesPerCase) * 1_000_000) / 60
    expect(Math.sign(fromRounded)).not.toBe(Math.sign(projection.monthlyHumanHoursFreed))
    expect(Math.abs(projection.monthlyHumanHoursFreed - fromRounded)).toBeGreaterThan(10)
  })

  it('gives the sign of the exact figure when the minutes of a path are rounded for display, at a high volume', () => {
    const blueprint = getSeedBlueprints()[0]
    // The review takes 4.004 minutes, which is shown as 4 for the path, against a baseline of 4.002, a million times a month.
    const assumptions = { ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS, monthlyCases: 1_000_000, reviewMinutesPerApproval: 4.004, baselineManualMinutesPerCase: 4.002, outcomeMix: { normal: 1, missing: 0, rejected: 0, repeat: 0 } }
    const projection = projectBlueprintCreditOutcomes(blueprint, assumptions)
    expect(projection.paths.normal.humanMinutes).toBe(4)
    expect(projection.paths.normal.exactHumanMinutes).toBeCloseTo(4.004, 12)
    expect(projection.expectedHumanMinutesPerCase).toBe(4)
    // The workflow takes 0.002 minutes more than the baseline for a case, which is 33.3 hours a month and not a gain.
    expect(projection.monthlyHumanHoursFreed).toBeCloseTo(-(0.002 * 1_000_000) / 60, 6)
    expect(((4.002 - projection.expectedHumanMinutesPerCase) * 1_000_000) / 60).toBeGreaterThan(0)
    if (projection.monthlyResidualHumanCost.state !== 'known' || projection.monthlyBaselineHumanCost.state !== 'known') throw new Error('The default rates are set.')
    expect(projection.monthlyResidualHumanCost.value.micros).toBeGreaterThan(projection.monthlyBaselineHumanCost.value.micros)
  })

  it('weights the credits of a path before they are rounded for display, so that a month never multiplies a rounding', () => {
    const seed = getSeedBlueprints()[0]
    // Every agent step runs the same model, and costs 0.333 credits times its tier, which is never a whole number of cents, so the shown amounts of the agent steps of a path are all rounded the same way.
    const blueprint = { ...seed, nodes: seed.nodes.map(node => (node.kind === 'agent' ? { ...node, agentModel: { mode: 'selected' as const, modelId: 'gpt-6.1-sol', complexity: 'medium' as const } } : node)) }
    const assumptions = { ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS, agentBaseCreditsPerTurn: 0.333, monthlyCases: 1_000_000, outcomeMix: { normal: 1, missing: 0, rejected: 0, repeat: 0 } }
    const { paths, monthlyCredits, expectedCreditsPerCase } = projectBlueprintCreditOutcomes(blueprint, assumptions)
    const normal = paths.normal
    expect(normal.steps.filter(step => step.kind === 'agent').length).toBeGreaterThan(1)
    const exactOf = (step: (typeof normal.steps)[number]) => step.kind === 'agent'
      ? assumptions.agentBaseCreditsPerTurn * step.modelTierMultiplier
      : step.kind === 'read' || step.kind === 'action'
        ? step.mcpToolCalls * assumptions.erpMcpCreditsPerToolCall
        : assumptions.workflowActionCreditsPerDeterministicStep
    const exact = normal.steps.reduce((sum, step) => sum + exactOf(step), 0)
    expect(normal.exactCredits).toBeCloseTo(exact, 9)
    expect(Math.abs(normal.totalCredits - normal.exactCredits)).toBeGreaterThan(0.005)
    expect(monthlyCredits).toBeCloseTo(exact * 1_000_000, 1)
    expect(expectedCreditsPerCase).toBe(Math.round(exact * 100) / 100)
    // A month of the shown total would be thousands of credits away.
    expect(Math.abs(monthlyCredits - normal.totalCredits * 1_000_000)).toBeGreaterThan(1_000)
  })

  it('picks the same path between equally deep alternatives whatever the locale of the machine', () => {
    const base = getSeedBlueprints()[0]
    const node = (id: string, kind: ProcessNode['kind']) => ({ id, kind, label: id, lane: 'Ops', description: id, evidenceIds: [] })
    const tied = {
      ...base,
      nodes: [node('t', 'trigger'), node('d', 'decision'), node('ä', 'read'), node('z', 'rule'), node('end', 'end')],
      edges: [
        { id: 'e1', from: 't', to: 'd' },
        { id: 'e2', from: 'd', to: 'ä', label: 'standard' },
        { id: 'e3', from: 'd', to: 'z', label: 'express' },
        { id: 'e4', from: 'ä', to: 'end' },
        { id: 'e5', from: 'z', to: 'end' },
      ],
    }
    const pathUnder = (locale: string) => {
      const collator = new Intl.Collator(locale)
      const spy = vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (this: string, other: string) { return collator.compare(this, other) })
      try { return selectPathNodes(tied, 'normal').nodes.map(entry => entry.id) } finally { spy.mockRestore() }
    }
    // In English "ä" sorts before "z", and in Swedish after it, so a locale-sensitive tie-break would take different paths.
    expect(pathUnder('en')).toEqual(['t', 'd', 'z', 'end'])
    expect(pathUnder('sv')).toEqual(['t', 'd', 'z', 'end'])
  })

  it('separates read and action access costs from the modeled route and agent turns', () => {
    const blueprint = getSeedBlueprints()[0]
    const base = DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS
    const inputs = DEFAULT_CREDIT_SIMULATION_INPUTS
    expect(parseCreditSimulationInputs({ ...inputs, readAccess: 'unknown' }).assumptions).toBeUndefined()
    for (const path of ['normal', 'rejected', 'missing', 'repeat'] as const) {
      const legacy = simulateBlueprintCredits(blueprint, path)
      const explicit = simulateBlueprintCredits(blueprint, path, { ...base, readAccess: 'mcp', actionAccess: 'mcp' })
      expect(explicit.steps).toEqual(legacy.steps)
      for (const readAccess of ['connector', 'mcp']) {
        for (const actionAccess of ['connector', 'mcp']) {
          const { assumptions } = parseCreditSimulationInputs({ ...inputs, readAccess, actionAccess })
          expect(assumptions).toBeDefined()
          const run = simulateBlueprintCredits(blueprint, path, assumptions)
          expect(run.totalAgentCredits).toBe(legacy.totalAgentCredits)
          expect(run.steps.map(s=>s.nodeId)).toEqual(legacy.steps.map(s=>s.nodeId))
          run.steps.forEach((step, i) => {
            if ((step.kind === 'read' && readAccess === 'connector') ||
                (step.kind === 'action' && actionAccess === 'connector')) {
              expect(step).toMatchObject({ mcpToolCalls: 0, mcpActionCredits: 0, totalTokens: 0,
                totalCredits: base.workflowActionCreditsPerDeterministicStep })
            } else expect(step).toEqual(legacy.steps[i])
          })
        }
      }
    }
    const direct = projectBlueprintCreditOutcomes(blueprint, { ...base, readAccess: 'connector', actionAccess: 'connector' })
    expect(direct.monthlyMcpToolCalls).toBe(0)
    expect(direct.monthlyCredits).toBeLessThan(projectBlueprintCreditOutcomes(blueprint, base).monthlyCredits)
  })

  it('breaks down per-step agent credits, ERP MCP tool calls, and token overhead across paths', () => {
    const blueprint = getSeedBlueprints()[0] // quality-hold-recovery: 4 agents, 2 reads, 1 action, 1 approval
    const normal = simulateBlueprintCredits(blueprint, 'normal')
    const missing = simulateBlueprintCredits(blueprint, 'missing')
    const rejected = simulateBlueprintCredits(blueprint, 'rejected')
    const repeat = simulateBlueprintCredits(blueprint, 'repeat')

    expect(normal.steps.length).toBeGreaterThan(missing.steps.length)
    expect(normal.totalMcpToolCalls).toBeGreaterThan(0)
    expect(normal.totalMcpTokens).toBeGreaterThan(0)
    expect(normal.totalAgentCredits).toBeGreaterThan(0)
    expect(normal.totalMcpActionCredits).toBeGreaterThan(0)

    // Stopping early on missing info or repeat saves credits compared to running the full normal path.
    expect(missing.totalCredits).toBeLessThan(normal.totalCredits)
    expect(repeat.totalCredits).toBeLessThan(normal.totalCredits)
    expect(rejected.totalCredits).toBeLessThan(normal.totalCredits)
    expect(missing.stoppedEarly).toBe(true)
    expect(normal.stoppedEarly).toBe(false)
  })

  it('reflects higher model tier multiplier when an inline agent uses a reasoning model vs general model', () => {
    const base = createGuidedDemo().blueprint
    const generalModel = {
      ...base,
      nodes: base.nodes.map(node => (
        node.kind === 'agent'
          ? { ...node, agentModel: { mode: 'selected' as const, modelId: 'claude-sonnet-5', complexity: 'medium' as const } }
          : node
      )),
    }
    const reasoningModel = {
      ...base,
      nodes: base.nodes.map(node => (
        node.kind === 'agent'
          ? { ...node, agentModel: { mode: 'selected' as const, modelId: 'claude-opus-5', complexity: 'high' as const } }
          : node
      )),
    }
    const generalRun = simulateBlueprintCredits(generalModel, 'normal')
    const reasoningRun = simulateBlueprintCredits(reasoningModel, 'normal')
    expect(reasoningRun.totalAgentCredits).toBeGreaterThan(generalRun.totalAgentCredits)
  })

  it('rolls paths up into monthly Copilot Credit cost, net savings, and modeled ROI', () => {
    const blueprint = createGuidedDemo().blueprint
    const projection = projectBlueprintCreditOutcomes(blueprint, {
      ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
      monthlyCases: 1000,
      creditPriceUsd: 0.01,
      humanHourlyRateUsd: 60,
      baselineManualMinutesPerCase: 20,
    })
    expect(projection.provenance).toBe('modeled-projection')
    expect(projection.monthlyCredits).toBeGreaterThan(0)
    expect(projection.monthlyTokens).toBeGreaterThan(0)
    expect(projection.monthlyMcpToolCalls).toBeGreaterThan(0)
    expect(projection.monthlyCreditCost.state).toBe('known')
    expect(projection.monthlyBaselineHumanCost.state).toBe('known')
    expect(projection.monthlyNetSavings.state).toBe('known')
    expect(projection.modeledRoiPercent).not.toBeNull()
    expect(formatMoneyUsd(projection.monthlyCreditCost)).toMatch(/^\$/)
  })

  it('never presents missing credit price or human rate as zero', () => {
    const blueprint = createGuidedDemo().blueprint
    const unknownCredit = projectBlueprintCreditOutcomes(blueprint, {
      ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
      creditPriceUsd: null,
    })
    expect(unknownCredit.monthlyCreditCost.state).toBe('unknown')
    expect(unknownCredit.monthlyNetSavings.state).toBe('unknown')
    expect(unknownCredit.modeledRoiPercent).toBeNull()
    expect(formatMoneyUsd(unknownCredit.monthlyCreditCost)).toBe('Unknown')

    const unknownHuman = projectBlueprintCreditOutcomes(blueprint, {
      ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
      humanHourlyRateUsd: null,
    })
    expect(unknownHuman.monthlyBaselineHumanCost.state).toBe('unknown')
    expect(unknownHuman.monthlyNetSavings.state).toBe('unknown')
    expect(unknownHuman.modeledRoiPercent).toBeNull()
  })

  it('traverses directed edges independent of node array order and never visits mutually exclusive end branches', () => {
    const demo = createGuidedDemo().blueprint
    const reversed = { ...demo, nodes: [...demo.nodes].reverse() }
    for (const path of ['normal', 'missing', 'rejected', 'repeat'] as const) {
      expect(simulateBlueprintCredits(reversed, path).steps.map(s => s.nodeId))
        .toEqual(simulateBlueprintCredits(demo, path).steps.map(s => s.nodeId))
    }
    expect(simulateBlueprintCredits(reversed, 'rejected').steps.some(s => s.nodeId === 'demo-create')).toBe(false)

    // Guided demo: missing stops before approval/creation; repeat skips demo-create while keeping demo-verify; negated labels route to stop.
    const demoNormal = simulateBlueprintCredits(demo, 'normal')
    const demoMissing = simulateBlueprintCredits(demo, 'missing')
    const demoRepeat = simulateBlueprintCredits(demo, 'repeat')
    expect(demoMissing.stoppedEarly).toBe(true)
    expect(demoMissing.steps.some(s => s.nodeId === 'demo-approve' || s.nodeId === 'demo-create')).toBe(false)
    expect(demoRepeat.steps.some(s => s.nodeId === 'demo-create')).toBe(false)
    expect(demoRepeat.steps.some(s => s.nodeId === 'demo-verify')).toBe(true)
    expect(demoRepeat.totalCredits).toBeLessThan(demoNormal.totalCredits)

    for (const refusalLabel of ['Not approved', 'Approval rejected', 'Approval denied']) {
      for (const reversedEdges of [false, true]) {
        const edges = demo.edges.map(edge => (edge.label === 'Rejected or incomplete' ? { ...edge, label: refusalLabel } : edge))
        const variant = { ...demo, edges: reversedEdges ? [...edges].reverse() : edges }
        expect(simulateBlueprintCredits(variant, 'rejected').steps.some(s => s.nodeId === 'demo-create')).toBe(false)
        expect(simulateBlueprintCredits(variant, 'normal').steps.some(s => s.nodeId === 'demo-create')).toBe(true)
      }
    }

    // Multi-refusal gate: Missing information vs Already exists must route by scenario independent of edge order.
    const multiBranchNodes = [
      ...demo.nodes,
      { id: 'duplicate-end', kind: 'end' as const, label: 'Duplicate already recorded', lane: 'Audit', description: 'Stop duplicate.', evidenceIds: [] },
    ]
    const validateNextTarget = demo.edges.find(edge => edge.from === 'demo-validate')!.to
    const baseBranchEdges = [
      ...demo.edges.filter(edge => edge.from !== 'demo-validate'),
      { id: 'v-miss', from: 'demo-validate', to: 'demo-stop', label: 'Missing information' },
      { id: 'v-dup', from: 'demo-validate', to: 'duplicate-end', label: 'Already exists' },
      { id: 'v-ok', from: 'demo-validate', to: validateNextTarget, label: 'Complete and new' },
    ]
    for (const reversedEdges of [false, true]) {
      const multi = { ...demo, nodes: multiBranchNodes, edges: reversedEdges ? [...baseBranchEdges].reverse() : baseBranchEdges }
      expect(simulateBlueprintCredits(multi, 'missing').steps.at(-1)?.nodeId).toBe('demo-stop')
      expect(simulateBlueprintCredits(multi, 'repeat').steps.at(-1)?.nodeId).toBe('duplicate-end')
      expect(simulateBlueprintCredits(multi, 'normal').steps.some(s => s.nodeId === 'demo-create')).toBe(true)
    }

    // Negated refusal labels ("No duplicate", "No missing information") route to the positive continuation in either edge order.
    const negatedRefusalEdges = [
      ...demo.edges.filter(edge => edge.from !== 'demo-validate'),
      { id: 'v-dup-found', from: 'demo-validate', to: 'duplicate-end', label: 'Duplicate found' },
      { id: 'v-no-dup', from: 'demo-validate', to: validateNextTarget, label: 'No duplicate' },
    ]
    for (const reversedEdges of [false, true]) {
      const bp = { ...demo, nodes: multiBranchNodes, edges: reversedEdges ? [...negatedRefusalEdges].reverse() : negatedRefusalEdges }
      expect(simulateBlueprintCredits(bp, 'normal').steps.some(s => s.nodeId === 'demo-create')).toBe(true)
      expect(simulateBlueprintCredits(bp, 'repeat').steps.at(-1)?.nodeId).toBe('duplicate-end')
    }

    // Compound noun-phrase negated refusal labels ("No missing information or incomplete fields") stay positive in either edge order.
    const compoundNegatedEdges = [
      ...demo.edges.filter(edge => edge.from !== 'demo-validate'),
      { id: 'v-compound-miss', from: 'demo-validate', to: 'demo-stop', label: 'Missing information or incomplete fields' },
      { id: 'v-compound-ok', from: 'demo-validate', to: validateNextTarget, label: 'No missing information or incomplete fields' },
    ]
    for (const reversedEdges of [false, true]) {
      const bp = { ...demo, edges: reversedEdges ? [...compoundNegatedEdges].reverse() : compoundNegatedEdges }
      expect(simulateBlueprintCredits(bp, 'normal').steps.some(s => s.nodeId === 'demo-create')).toBe(true)
      expect(simulateBlueprintCredits(bp, 'missing').steps.some(s => s.nodeId === 'demo-create')).toBe(false)
      expect(simulateBlueprintCredits(bp, 'missing').steps.at(-1)?.nodeId).toBe('demo-stop')
    }

    // Terminal "Success -> end" is NOT misclassified as refusal when sibling is "Rejected -> read -> end".
    const terminalSuccessBp = {
      ...demo,
      nodes: [
        { id: 't0', kind: 'trigger' as const, label: 'Start', lane: 'Ops', description: 'Start', evidenceIds: [] },
        { id: 'g0', kind: 'approval' as const, label: 'Approve', lane: 'Ops', description: 'Approve', evidenceIds: [] },
        { id: 'e-ok', kind: 'end' as const, label: 'Done', lane: 'Ops', description: 'Done', evidenceIds: [] },
        { id: 'r-rem', kind: 'read' as const, label: 'Remediation lookup', lane: 'Ops', description: 'Lookup', evidenceIds: [] },
        { id: 'e-rej', kind: 'end' as const, label: 'Rejected end', lane: 'Ops', description: 'Rejected', evidenceIds: [] },
      ],
      edges: [
        { id: 'e1', from: 't0', to: 'g0' },
        { id: 'e2', from: 'g0', to: 'e-ok', label: 'Success' },
        { id: 'e3', from: 'g0', to: 'r-rem', label: 'Rejected' },
        { id: 'e4', from: 'r-rem', to: 'e-rej' },
      ],
    }
    expect(simulateBlueprintCredits(terminalSuccessBp, 'normal').steps.map(s => s.nodeId)).toEqual(['t0', 'g0', 'e-ok'])
    expect(simulateBlueprintCredits(terminalSuccessBp, 'rejected').steps.map(s => s.nodeId)).toEqual(['t0', 'g0', 'r-rem', 'e-rej'])

    // Reconverging 22-diamond DAG completes in well under 50ms (O(V + E), never exponential).
    const diamondNodes: ProcessNode[] = [{ id: 'd-start', kind: 'trigger', label: 'Start', lane: 'Ops', description: 'Start', evidenceIds: [] }]
    const diamondEdges: { id: string; from: string; to: string; label?: string }[] = []
    let prev = 'd-start'
    for (let i = 0; i < 22; i++) {
      const top = `d-top-${i}`, bot = `d-bot-${i}`, join = `d-join-${i}`
      diamondNodes.push(
        { id: top, kind: 'rule' as const, label: `Top ${i}`, lane: 'Ops', description: 'Top', evidenceIds: [] },
        { id: bot, kind: 'rule' as const, label: `Bot ${i}`, lane: 'Ops', description: 'Bot', evidenceIds: [] },
        { id: join, kind: 'decision' as const, label: `Join ${i}`, lane: 'Ops', description: 'Join', evidenceIds: [] },
      )
      diamondEdges.push(
        { id: `e-t-${i}`, from: prev, to: top, label: 'Path A' },
        { id: `e-b-${i}`, from: prev, to: bot, label: 'Path B' },
        { id: `e-tj-${i}`, from: top, to: join },
        { id: `e-bj-${i}`, from: bot, to: join },
      )
      prev = join
    }
    diamondNodes.push({ id: 'd-end', kind: 'end' as const, label: 'End', lane: 'Ops', description: 'End', evidenceIds: [] })
    diamondEdges.push({ id: 'e-fin', from: prev, to: 'd-end' })
    const started = Date.now()
    const diamondProj = projectBlueprintCreditOutcomes({ ...demo, nodes: diamondNodes, edges: diamondEdges })
    expect(Date.now() - started).toBeLessThan(200)
    expect(diamondProj.monthlyCredits).toBeGreaterThan(0)

    // Approval gate handling missing information directly (when no earlier rule/decision gate exists).
    const noRuleNodes = demo.nodes.filter(node => node.id !== 'demo-validate')
    const validateInbound = demo.edges.find(edge => edge.to === 'demo-validate')!.from
    const noRuleEdges = [
      ...demo.edges.filter(edge => edge.from !== 'demo-validate' && edge.to !== 'demo-validate')
        .map(edge => (edge.label === 'Rejected or incomplete' ? { ...edge, label: 'Missing information or rejected' } : edge)),
      { id: 'bypass-validate', from: validateInbound, to: validateNextTarget },
    ]
    const noRuleBp = { ...demo, nodes: noRuleNodes, edges: noRuleEdges }
    const noRuleMissing = simulateBlueprintCredits(noRuleBp, 'missing')
    expect(noRuleMissing.stoppedEarly).toBe(true)
    expect(noRuleMissing.steps.some(s => s.nodeId === 'demo-create')).toBe(false)
    expect(noRuleMissing.steps.at(-1)?.nodeId).toBe('demo-stop')

    // Invoice exception triage has two mutually exclusive end nodes; normal path must visit exactly one.
    const invoice = getSeedBlueprints().find(b => b.id === 'invoice-exception-triage')!
    const invoiceNormal = simulateBlueprintCredits(invoice, 'normal')
    expect(invoiceNormal.steps.filter(s => s.kind === 'end')).toHaveLength(1)
  })

  it('preserves weighted precision before multiplying by monthly volume', () => {
    const demo = createGuidedDemo().blueprint
    const withUnclassified = {
      ...demo,
      nodes: demo.nodes.map(node => (
        node.id === 'demo-verify'
          ? { ...node, agentModel: { mode: 'selected' as const, modelId: 'gpt-6.1-sol', complexity: 'medium' as const } }
          : node
      )),
    }
    const projection = projectBlueprintCreditOutcomes(withUnclassified, {
      ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
      monthlyCases: 1_000_000,
      baselineManualMinutesPerCase: 20,
      humanHourlyRateUsd: null,
    })
    const expectedExact = Math.round((
      projection.paths.normal.totalCredits * 0.75
      + projection.paths.missing.totalCredits * 0.10
      + projection.paths.rejected.totalCredits * 0.10
      + projection.paths.repeat.totalCredits * 0.05
    ) * 1_000_000 * 100) / 100
    expect(projection.monthlyCredits).toBe(expectedExact)
  })

  it('rejects outcome mixes that do not sum to 1.0', () => {
    const blueprint = createGuidedDemo().blueprint
    expect(() => projectBlueprintCreditOutcomes(blueprint, {
      ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
      outcomeMix: { normal: 0.5, missing: 0.1, rejected: 0.1, repeat: 0.1 },
    })).toThrow(/sum to 1\.0/)
  })

  it('produces identical paths regardless of edge order in cyclic graphs and marks dead-end cycles as stoppedEarly', () => {
    const base = getSeedBlueprints()[0]
    const cyclicEdges = [
      { id: 'e1', from: 't', to: 'a' },
      { id: 'e2', from: 't', to: 'b' },
      { id: 'e3', from: 'a', to: 'b' },
      { id: 'e4', from: 'b', to: 'a' },
      { id: 'e5', from: 'b', to: 'tail' },
      { id: 'e6', from: 'tail', to: 'end' },
    ]
    const cyclic = {
      ...base,
      nodes: [
        { id: 't', kind: 'trigger' as const, label: 'Start', lane: 'Ops', description: 'Start', evidenceIds: [] },
        { id: 'a', kind: 'rule' as const, label: 'Check A', lane: 'Ops', description: 'Check A', evidenceIds: [] },
        { id: 'b', kind: 'rule' as const, label: 'Check B', lane: 'Ops', description: 'Check B', evidenceIds: [] },
        { id: 'tail', kind: 'action' as const, label: 'Post in D365', lane: 'ERP', description: 'Post entry in Dynamics 365', evidenceIds: [] },
        { id: 'end', kind: 'end' as const, label: 'Done', lane: 'Ops', description: 'Done', evidenceIds: [] },
      ],
      edges: cyclicEdges,
    }
    const forward = selectPathNodes(cyclic, 'normal')
    const reversed = selectPathNodes({ ...cyclic, edges: [...cyclicEdges].reverse() }, 'normal')
    expect(forward.nodes.map(n => n.id)).toEqual(['t', 'a', 'b', 'tail', 'end'])
    expect(reversed.nodes.map(n => n.id)).toEqual(['t', 'a', 'b', 'tail', 'end'])
    expect(forward.stoppedEarly).toBe(false)
    expect(reversed.stoppedEarly).toBe(false)

    // Closed cycle with no reachable end node must explicitly report stoppedEarly: true.
    const trapped = {
      ...base,
      nodes: [
        { id: 't', kind: 'trigger' as const, label: 'Start', lane: 'Ops', description: 'Start', evidenceIds: [] },
        { id: 'a', kind: 'rule' as const, label: 'Loop A', lane: 'Ops', description: 'Loop A', evidenceIds: [] },
        { id: 'b', kind: 'rule' as const, label: 'Loop B', lane: 'Ops', description: 'Loop B', evidenceIds: [] },
      ],
      edges: [
        { id: 'e1', from: 't', to: 'a' },
        { id: 'e2', from: 'a', to: 'b' },
        { id: 'e3', from: 'b', to: 'a' },
      ],
    }
    expect(selectPathNodes(trapped, 'normal').stoppedEarly).toBe(true)
  })

  it('preserves adversative rejections after negated terms and classifies Unverified / Errors found as refusals', () => {
    const base = getSeedBlueprints()[0]
    const buildBranchPair = (posLabel: string, refLabel: string) => ({
      ...base,
      nodes: [
        { id: 't', kind: 'trigger' as const, label: 'Start', lane: 'Ops', description: 'Start', evidenceIds: [] },
        { id: 'dec', kind: 'decision' as const, label: 'Gate', lane: 'Ops', description: 'Gate', evidenceIds: [] },
        { id: 'ok', kind: 'end' as const, label: 'Complete', lane: 'Ops', description: 'Complete', evidenceIds: [] },
        { id: 'read-err', kind: 'read' as const, label: 'Fetch exception details', lane: 'ERP', description: 'Lookup ERP exception', evidenceIds: [] },
        { id: 'stop', kind: 'end' as const, label: 'Stopped', lane: 'Ops', description: 'Stopped', evidenceIds: [] },
      ],
      edges: [
        { id: 'e1', from: 't', to: 'dec' },
        { id: 'e2', from: 'dec', to: 'ok', label: posLabel },
        { id: 'e3', from: 'dec', to: 'read-err', label: refLabel },
        { id: 'e4', from: 'read-err', to: 'stop' },
      ],
    })

    for (const [posLabel, refLabel, failPath] of [
      ['Approved', 'No duplicates but rejected', 'rejected'],
      ['Verified', 'Unverified', 'missing'],
      ['No errors', 'Errors found', 'missing'],
      ['Approved', 'Not cleared', 'rejected'],
      ['Approved', 'No approval', 'rejected'],
      ['Approved', 'Never approved', 'rejected'],
      ['Approved', 'Failed to approve', 'rejected'],
      ['Approved', 'No errors and not approved', 'rejected'],
      ['Approved', 'No duplicates or approval failed', 'rejected'],
      ['Approved', 'No duplicates or approval has failed', 'rejected'],
      ['Approved', 'No missing information, approval rejected', 'rejected'],
      ['Approved', 'Gaps found', 'missing'],
      ['Approved', 'Blocks found', 'missing'],
      ['No approval issues', 'Rejected', 'rejected'],
      ['No approval has failed', 'Approval has failed', 'rejected'],
      ['No missing information or validation errors', 'Missing information', 'missing'],
      ['Approval issued', 'Rejected', 'rejected'],
    ] as const) {
      const bp = buildBranchPair(posLabel, refLabel)
      const bpRev = { ...bp, edges: [...bp.edges].reverse() }
      expect(selectPathNodes(bp, 'normal').nodes.map(n => n.id)).toEqual(['t', 'dec', 'ok'])
      expect(selectPathNodes(bpRev, 'normal').nodes.map(n => n.id)).toEqual(['t', 'dec', 'ok'])
      const failRun = selectPathNodes(bp, failPath)
      expect(failRun.stoppedEarly).toBe(true)
      expect(failRun.nodes.map(n => n.id)).toEqual(['t', 'dec', 'read-err', 'stop'])
    }

    // Rejection/resubmission loop (`approval -> revise -> approval`) must be preserved on rejected runs, never falling through to creation.
    const resubmitLoop = {
      ...base,
      nodes: [
        { id: 't', kind: 'trigger' as const, label: 'Start', lane: 'Ops', description: 'Start', evidenceIds: [] },
        { id: 'approval', kind: 'approval' as const, label: 'Approval Gate', lane: 'Ops', description: 'Approval', evidenceIds: [] },
        { id: 'revise', kind: 'rule' as const, label: 'Revise request', lane: 'Ops', description: 'Revise and resubmit', evidenceIds: [] },
        { id: 'create', kind: 'action' as const, label: 'Post in Dynamics 365', lane: 'ERP', description: 'Create ERP entry', evidenceIds: [] },
        { id: 'end', kind: 'end' as const, label: 'Done', lane: 'Ops', description: 'Done', evidenceIds: [] },
      ],
      edges: [
        { id: 'e1', from: 't', to: 'approval' },
        { id: 'e2', from: 'approval', to: 'revise', label: 'Rejected' },
        { id: 'e3', from: 'revise', to: 'approval', label: 'Resubmitted' },
        { id: 'e4', from: 'approval', to: 'create', label: 'Approved' },
        { id: 'e5', from: 'create', to: 'end' },
      ],
    }
    const resubmitRejForward = selectPathNodes(resubmitLoop, 'rejected')
    const resubmitRejReversed = selectPathNodes({ ...resubmitLoop, edges: [...resubmitLoop.edges].reverse() }, 'rejected')
    expect(resubmitRejForward.stoppedEarly).toBe(true)
    expect(resubmitRejForward.nodes.map(n => n.id)).toEqual(['t', 'approval', 'revise'])
    expect(resubmitRejReversed.nodes.map(n => n.id)).toEqual(['t', 'approval', 'revise'])
    expect(selectPathNodes(resubmitLoop, 'normal').nodes.map(n => n.id)).toEqual(['t', 'approval', 'create', 'end'])

    // Rejection loop back to an ALREADY-visited upstream node (`t -> revise -> approval -> revise`) must stop rather than approve.
    const backLoop = {
      ...base,
      nodes: [
        { id: 't', kind: 'trigger' as const, label: 'Start', lane: 'Ops', description: 'Start', evidenceIds: [] },
        { id: 'revise', kind: 'rule' as const, label: 'Prepare submission', lane: 'Ops', description: 'Prepare', evidenceIds: [] },
        { id: 'approval', kind: 'approval' as const, label: 'Approval Gate', lane: 'Ops', description: 'Approval', evidenceIds: [] },
        { id: 'create', kind: 'action' as const, label: 'Post in Dynamics 365', lane: 'ERP', description: 'Create ERP entry', evidenceIds: [] },
        { id: 'end', kind: 'end' as const, label: 'Done', lane: 'Ops', description: 'Done', evidenceIds: [] },
      ],
      edges: [
        { id: 'e1', from: 't', to: 'revise' },
        { id: 'e2', from: 'revise', to: 'approval' },
        { id: 'e3', from: 'approval', to: 'revise', label: 'Rejected' },
        { id: 'e4', from: 'approval', to: 'create', label: 'Approved' },
        { id: 'e5', from: 'create', to: 'end' },
      ],
    }
    const backRejForward = selectPathNodes(backLoop, 'rejected')
    const backRejReversed = selectPathNodes({ ...backLoop, edges: [...backLoop.edges].reverse() }, 'rejected')
    expect(backRejForward.stoppedEarly).toBe(true)
    expect(backRejForward.nodes.map(n => n.id)).toEqual(['t', 'revise', 'approval'])
    expect(backRejReversed.nodes.map(n => n.id)).toEqual(['t', 'revise', 'approval'])
    expect(selectPathNodes(backLoop, 'normal').nodes.map(n => n.id)).toEqual(['t', 'revise', 'approval', 'create', 'end'])

    // Multiple refusal-only outgoing edges must still mark stoppedEarly on normal runs.
    const allRefusalGate = {
      ...base,
      nodes: [
        { id: 't', kind: 'trigger' as const, label: 'Start', lane: 'Ops', description: 'Start', evidenceIds: [] },
        { id: 'a', kind: 'approval' as const, label: 'Approval Gate', lane: 'Ops', description: 'Approval', evidenceIds: [] },
        { id: 'rej', kind: 'end' as const, label: 'Rejected end', lane: 'Ops', description: 'Rejected', evidenceIds: [] },
        { id: 'to', kind: 'end' as const, label: 'Timed out end', lane: 'Ops', description: 'Timed out', evidenceIds: [] },
      ],
      edges: [
        { id: 'e1', from: 't', to: 'a' },
        { id: 'e2', from: 'a', to: 'rej', label: 'Rejected' },
        { id: 'e3', from: 'a', to: 'to', label: 'Timed out' },
      ],
    }
    expect(selectPathNodes(allRefusalGate, 'normal').stoppedEarly).toBe(true)

    // Normal scenario must not enter a cycle whose only non-loop exit is an explicit refusal branch.
    const refusalExitLoop = {
      ...base,
      nodes: [
        { id: 't', kind: 'trigger' as const, label: 'Start', lane: 'Ops', description: 'Start', evidenceIds: [] },
        { id: 'a', kind: 'approval' as const, label: 'Approval Gate', lane: 'Ops', description: 'Approval gate', evidenceIds: [] },
        { id: 'b', kind: 'rule' as const, label: 'Re-check', lane: 'Ops', description: 'Re-check', evidenceIds: [] },
        { id: 'ok', kind: 'end' as const, label: 'Approved end', lane: 'Ops', description: 'Approved', evidenceIds: [] },
        { id: 'read', kind: 'read' as const, label: 'Fetch rejection log', lane: 'ERP', description: 'Lookup ERP rejection', evidenceIds: [] },
        { id: 'stop', kind: 'end' as const, label: 'Rejected end', lane: 'Ops', description: 'Stopped', evidenceIds: [] },
      ],
      edges: [
        { id: 'e1', from: 't', to: 'a' },
        { id: 'e2', from: 'a', to: 'b', label: 'Continue' },
        { id: 'e3', from: 'a', to: 'ok', label: 'Approved' },
        { id: 'e4', from: 'b', to: 'a', label: 'Retry' },
        { id: 'e5', from: 'b', to: 'read', label: 'Rejected' },
        { id: 'e6', from: 'read', to: 'stop' },
      ],
    }
    const loopForward = selectPathNodes(refusalExitLoop, 'normal')
    const loopReversed = selectPathNodes({ ...refusalExitLoop, edges: [...refusalExitLoop.edges].reverse() }, 'normal')
    expect(loopForward.nodes.map(n => n.id)).toEqual(['t', 'a', 'ok'])
    expect(loopReversed.nodes.map(n => n.id)).toEqual(['t', 'a', 'ok'])
    expect(loopForward.stoppedEarly).toBe(false)
  })
})
