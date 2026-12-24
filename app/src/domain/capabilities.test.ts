import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { validateBlueprint } from './blueprint'
import { artifactHash, buildCapabilityReport, buildGenerationPreflight, buildReviewBindings, buildStudioDraftHistory, canonicalArtifactJson, capabilityManifestSchema, compareArtifactReadback, createGenerationManifest, defaultCapabilityManifest, generationManifestSchema, generationPreflightRequestSchema, generationSnapshotSchema, validateGenerationManifest, type AuthorizedReadback, type GenerationArtifact, type GenerationManifestInput, type GenerationPreflightRequest, type StudioArtifactContent, type TargetAccessCheck, type TargetScope } from './capabilities'
import { initialProcessCatalog } from './process-catalog'
import { getSeedBlueprints } from './seeds'
import { buildStudioDraftPlan, type StudioDraftJob } from './studio-draft'
import { supersededCatalogVersions } from './agent-models'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const targetScope: TargetScope = { origin: 'https://copilotstudio.microsoft.com', environmentId: '11111111-1111-1111-1111-111111111111', tenantId: null }
const artifactUrl = `${targetScope.origin}/environments/${targetScope.environmentId}/flows/22222222-2222-2222-2222-222222222222`

function manifestInput(): GenerationManifestInput {
  const blueprint = getSeedBlueprints()[0]!
  const process = initialProcessCatalog([blueprint])[0]!
  return {
    id: 'studio-fixture', createdAt: '2026-09-11T10:00:00Z', process, blueprint, plan: buildStudioDraftPlan(process, blueprint), targetScope,
    compiler: { id: 'studio-draft', version: '1', contentHash: hash('fixture compiler') },
    prompt: { id: 'review-prompt', version: '1', contentHash: hash('fixture prompt') },
  }
}

function readbackFixture(content: StudioArtifactContent): AuthorizedReadback {
  return {
    status: 'found', access: 'authorized', targetScope, artifactUrl,
    observedAt: '2026-09-11T10:01:00Z', validUntil: '2026-09-11T10:06:00Z', source: 'injected-authorized-fixture',
    completeness: 'complete', content: structuredClone(content),
  }
}

const observationRequest = { id: 'observation-fixture', artifactUrl, checkedAt: '2026-09-11T10:02:00Z', configuration: 'configured' as const }

describe('AD-0005 capability coverage', () => {
  const blueprints = getSeedBlueprints()
  const processes = initialProcessCatalog(blueprints)

  it('reports every node and edge without treating review support as executable business semantics', () => {
    for (const process of processes) {
      const blueprint = blueprints.find(candidate => candidate.id === process.blueprintId)!
      const report = buildCapabilityReport(process, blueprint)
      expect(report.nodes.map(node => node.id)).toEqual(blueprint.nodes.map(node => node.id))
      expect(report.edges.map(edge => edge.id)).toEqual(blueprint.edges.map(edge => edge.id))
      expect(report.review).toEqual({ allowed: true, canGenerate: true, blockers: [] })
      expect(report.execution.allowed).toBe(false)
      expect(report.nodes.filter(node => node.status === 'supported').every(node => !node.executionSupported)).toBe(true)
      expect(report.nodes.filter(node => node.reviewTreatment === 'omitted').length).toBeGreaterThan(0)
    }
  })

  it('keeps decisions omitted for browser transport while compiling binary decisions as review-only conditions for MCP transport (#48)', () => {
    // Browser / sequential default keeps decisions omitted so preflight never promises unauthored conditions.
    const browserReport = buildCapabilityReport(processes[0]!, blueprints[0]!)
    for (const kind of ['read', 'decision', 'approval', 'action']) {
      for (const node of blueprints[0]!.nodes.filter(node => node.kind === kind)) {
        expect(browserReport.nodes.find(item => item.id === node.id)).toMatchObject({ reviewTreatment: 'omitted', executionSupported: false })
        expect(browserReport.execution.blockers.some(blocker => blocker.elementIds.includes(node.id))).toBe(true)
      }
    }
    const browserPreflight = buildGenerationPreflight(processes[0]!, blueprints[0]!, preflightRequest())
    expect(browserPreflight.includedDecisions).toEqual([])

    // MCP transport (includeDecisions: true) compiles binary decisions and shrinks omittedControls by exactly them.
    const mcpReport = buildCapabilityReport(processes[0]!, blueprints[0]!, defaultCapabilityManifest, { includeDecisions: true })
    const decisions = blueprints[0]!.nodes.filter(node => node.kind === 'decision')
    expect(decisions.length).toBeGreaterThan(0)
    for (const decision of decisions) {
      expect(mcpReport.nodes.find(item => item.id === decision.id)).toMatchObject({ reviewTreatment: 'included-decision', executionSupported: false })
      expect(mcpReport.execution.blockers.some(blocker => blocker.elementIds.includes(decision.id))).toBe(true)
    }
    const mcpPreflight = buildGenerationPreflight(processes[0]!, blueprints[0]!, { ...preflightRequest(), includeDecisions: true })
    expect(mcpPreflight.includedDecisions.map(d => d.sourceNodeId).sort()).toEqual(decisions.map(d => d.id).sort())
    expect(mcpPreflight.omittedControls.length).toBe(browserPreflight.omittedControls.length - decisions.length)
    for (const decision of decisions) {
      expect(mcpPreflight.omittedControls.some(item => item.nodeId === decision.id)).toBe(false)
    }

    // A 3-way (non-binary) decision stays omitted even when includeDecisions is true.
    const multiBranch = structuredClone(blueprints[0]!)
    const targetEnd = multiBranch.nodes.find(node => node.kind === 'end')!
    multiBranch.edges.push({ id: 'extra-branch', from: decisions[0]!.id, to: targetEnd.id, label: 'Third path' })
    const multiReport = buildCapabilityReport(processes[0]!, multiBranch, defaultCapabilityManifest, { includeDecisions: true })
    expect(multiReport.nodes.find(item => item.id === decisions[0]!.id)).toMatchObject({ reviewTreatment: 'omitted', executionSupported: false })

    // Legacy retained plans (without decisions, with decision IDs in unconfiguredNodeIds) remain readable,
    // while decision-enabled manifests hash plannedDecisions so they cannot be downgraded to sequential snapshots.
    const legacyInput = manifestInput()
    const legacyManifest = createGenerationManifest(legacyInput, hash, { retained: true })
    expect(legacyManifest.expectedArtifact.agents.length).toBeGreaterThan(0)
    const mcpPlan = buildStudioDraftPlan(legacyInput.process, legacyInput.blueprint, { includeDecisions: true })
    const mcpManifest = createGenerationManifest({ ...legacyInput, plan: mcpPlan }, hash, { includeDecisions: true })
    expect(mcpManifest.plannedDecisions?.length).toBe(decisions.length)
    expect(mcpManifest.manifestHash).not.toBe(legacyManifest.manifestHash)
    const local = { ...legacyInput.process, id: 'company-00000000-0000-4000-8000-123456abcdef',
      name: 'Vendor invoice exception resolution (1% price review)' }
    const old = buildStudioDraftPlan(local, legacyInput.blueprint)
    old.name = 'PBC ' + local.name.slice(0, 52) + ' 123456ABCDEF v' + legacyInput.blueprint.version
    const previous = { ...legacyInput, process: local, plan: old }
    expect(() => createGenerationManifest(previous, hash)).toThrow()
    expect(createGenerationManifest(previous, hash, { retained: true }).expectedArtifact.name).toBe(old.name)

    // Phrase-aware polarity classification must not invert negated phrases or prepositions regardless of outgoing-edge order.
    for (const [positiveLabel, negativeLabel] of [['No missing facts', 'Missing facts'], ['Eligible', 'Not eligible'], ['In valid range', 'Out of range']] as const) {
      for (const reversed of [false, true]) {
        const bp = structuredClone(blueprints[0]!)
        const targetDecision = bp.nodes.find(node => node.kind === 'decision')!
        const edges = bp.edges.filter(edge => edge.from === targetDecision.id)
        expect(edges).toHaveLength(2)
        edges[0]!.label = reversed ? negativeLabel : positiveLabel
        edges[1]!.label = reversed ? positiveLabel : negativeLabel
        const compiled = buildStudioDraftPlan(processes[0]!, bp, { includeDecisions: true })
        const planned = compiled.decisions?.find(d => d.sourceNodeId === targetDecision.id)
        expect(planned?.trueBranchLabel).toBe(positiveLabel)
        expect(planned?.falseBranchLabel).toBe(negativeLabel)
      }
    }

    expect(browserReport.edges.some(edge => edge.status === 'unsupported')).toBe(true)
    expect(browserReport.review.canGenerate).toBe(true)
  })

  it('keeps a valid cyclic source reviewable but reports the unchanged compiler refusal instead of flattening its loop', () => {
    const blueprint = structuredClone(blueprints[0]!)
    const agent = blueprint.nodes.find(node => node.kind === 'agent')!
    blueprint.edges.push({ id: 'unsupported-loop', from: agent.id, to: agent.id, label: 'Revisit' })
    expect(validateBlueprint(blueprint).valid).toBe(true)
    const report = buildCapabilityReport(processes[0]!, blueprint)
    expect(report.edges.find(edge => edge.id === 'unsupported-loop')).toMatchObject({ status: 'unsupported' })
    expect(report.review).toMatchObject({ allowed: true, canGenerate: false })
    expect(report.review.blockers[0]!.message).toContain('acyclic')
    expect(report.execution.allowed).toBe(false)
  })

  it('does not permit a capability manifest to invent discovery, tools, model verification, or execution support', () => {
    for (const update of [
      { currentTargetDiscovery: 'verified' }, { modelBinding: 'verified' }, { businessExecution: 'supported' },
      { verified: { ...defaultCapabilityManifest.verified, tools: 'business-tools' } }, { extra: true },
    ]) expect(capabilityManifestSchema.safeParse({ ...defaultCapabilityManifest, ...update }).success).toBe(false)
  })
})

describe('canonical owned JSON', () => {
  it('sorts object keys recursively without reordering arrays or changing exact text', () => {
    expect(canonicalArtifactJson({ second: [{ after: 2, before: 1 }], first: true }))
      .toBe(canonicalArtifactJson({ first: true, second: [{ before: 1, after: 2 }] }))
    expect(canonicalArtifactJson([1, 2])).not.toBe(canonicalArtifactJson([2, 1]))
    expect(canonicalArtifactJson({ text: 'review\nonly' })).not.toBe(canonicalArtifactJson({ text: 'review only' }))
  })

  it('rejects non-JSON inputs instead of silently omitting unknown values', () => {
    for (const value of [undefined, { absent: undefined }, NaN, Infinity, { callback: () => true }, 1n]) {
      expect(() => canonicalArtifactJson(value)).toThrow()
    }
  })
})

describe('pinned generation and exact owned fingerprints', () => {
  it('pins original revisions, source content, compiler, prompt, capabilities, bindings and deterministic hashes', () => {
    const input = manifestInput()
    const manifest = createGenerationManifest(input, hash)
    expect(createGenerationManifest(structuredClone(input), hash)).toEqual(manifest)
    expect(manifest.process).toEqual({ id: input.process.id, version: input.process.version, contentHash: artifactHash(input.process, hash) })
    expect(manifest.blueprint.contentHash).toBe(artifactHash(input.blueprint, hash))
    expect(manifest.sources[0]!.contentHash).toBe(artifactHash(input.blueprint.sources[0], hash))
    expect(manifest.expectedFingerprint).toBe(artifactHash(manifest.expectedArtifact, hash))
    expect(validateGenerationManifest(manifest, hash)).toEqual(manifest)
    input.blueprint.sources[0]!.text += ' A later source edit.'
    expect(() => createGenerationManifest(input, hash)).toThrow('original process and blueprint snapshots')
    input.plan = buildStudioDraftPlan(input.process, input.blueprint)
    const updated = createGenerationManifest(input, hash)
    expect(updated.sources[0]!.contentHash).not.toBe(manifest.sources[0]!.contentHash)
    expect(updated.expectedFingerprint).not.toBe(manifest.expectedFingerprint)
    expect(updated.manifestHash).not.toBe(manifest.manifestHash)
  })

  it('distinguishes compiler/prompt version changes from an actual native instruction or binding change', () => {
    const input = manifestInput()
    const original = createGenerationManifest(input, hash)
    const promptVersion = createGenerationManifest({ ...input, prompt: { ...input.prompt, version: '2' } }, hash)
    expect(promptVersion.manifestHash).not.toBe(original.manifestHash)
    expect(promptVersion.expectedFingerprint).toBe(original.expectedFingerprint)
    const compilerVersion = createGenerationManifest({ ...input, compiler: { ...input.compiler, version: '2' } }, hash)
    expect(compilerVersion.manifestHash).not.toBe(original.manifestHash)
    const promptChange = structuredClone(input)
    promptChange.plan.agents[0]!.instructions = `Additional review constraint.\n${promptChange.plan.agents[0]!.instructions}`
    promptChange.prompt.contentHash = hash('new fixture prompt')
    expect(createGenerationManifest(promptChange, hash).expectedFingerprint).not.toBe(original.expectedFingerprint)
    const bindings = buildReviewBindings(input.plan)
    bindings.agents[1]!.inputs[1]!.path = 'missingFacts'
    const bindingChange = createGenerationManifest({ ...input, bindings }, hash)
    expect(bindingChange.bindings.contentHash).not.toBe(original.bindings.contentHash)
    expect(bindingChange.expectedFingerprint).not.toBe(original.expectedFingerprint)
  })

  it('leaves requested model bindings unverified and outside the verified owned-content scope', () => {
    const input = manifestInput()
    const original = createGenerationManifest(input, hash)
    const requested = createGenerationManifest({ ...input, modelBindings: [{ sourceNodeId: input.plan.agents[0]!.sourceNodeId, modelId: 'requested-model', modelVersion: null, verification: 'unverified' }] }, hash)
    expect(requested.manifestHash).not.toBe(original.manifestHash)
    expect(requested.expectedFingerprint).toBe(original.expectedFingerprint)
    expect(generationManifestSchema.safeParse({ ...requested, modelBindings: [{ ...requested.modelBindings![0], verification: 'verified' }] }).success).toBe(false)
    expect(() => validateGenerationManifest({ ...requested, expectedFingerprint: '0'.repeat(64) }, hash)).toThrow('integrity')
  })

  it('pins model choices and detects drift without treating missing model readback as a match', () => {
    const input = manifestInput()
    const original = createGenerationManifest(input, hash)
    const agent = input.blueprint.nodes.find(node => node.kind === 'agent')!
    agent.agentModel = { mode: 'selected', complexity: 'high', modelId: 'gpt-6-luna' }
    expect(() => createGenerationManifest(input, hash)).toThrow('original process')
    input.plan = buildStudioDraftPlan(input.process, input.blueprint)
    const updated = createGenerationManifest(input, hash)
    expect(updated.expectedArtifact.agents[0]!.modelLabel).toBe('GPT-6 Luna')
    expect(updated.expectedFingerprint).not.toBe(original.expectedFingerprint)
    const tampered = structuredClone(input)
    tampered.plan.agents[0]!.model!.id = 'claude-opus-5'
    expect(() => createGenerationManifest(tampered, hash)).toThrow('original process')
    const observed = structuredClone(updated.expectedArtifact)
    observed.agents[0]!.modelLabel = 'Claude Opus 5'
    expect(compareArtifactReadback(updated, observationRequest, readbackFixture(observed), hash).status).toBe('changed')
    delete observed.agents[0]!.modelLabel
    expect(compareArtifactReadback(updated, observationRequest, readbackFixture(observed), hash)).toMatchObject({ status: 'unknown', modelBinding: 'unverified' })
  })

  it('reads legacy snapshots and manifests without assigning or upgrading an unrecorded model', () => {
    const input = manifestInput()
    const legacy = createGenerationManifest(input, hash)
    for (const agent of input.plan.agents) delete agent.model
    for (const agent of legacy.expectedArtifact.agents) delete agent.modelLabel
    legacy.expectedFingerprint = artifactHash(legacy.expectedArtifact, hash)
    const { manifestHash: _oldHash, ...body } = legacy
    legacy.manifestHash = artifactHash(body, hash)
    expect(validateGenerationManifest(legacy, hash)).toEqual(legacy)
    const snapshot = { process: input.process, blueprint: input.blueprint, plan: input.plan }
    expect(generationSnapshotSchema.parse(snapshot)).toEqual(snapshot)
    expect(compareArtifactReadback(legacy, observationRequest, readbackFixture(legacy.expectedArtifact), hash)).toMatchObject({ status: 'unchanged', modelBinding: 'unverified' })
    expect(() => createGenerationManifest(input, hash)).toThrow('original process')
  })

  it('reopens a retained plan with the model it recorded instead of re-applying the current recommendation', () => {
    const input = manifestInput()
    const recorded = { id: 'gpt-5-chat', label: 'GPT-5 Chat', selection: 'recommended' as const, catalogVersion: supersededCatalogVersions[0]! }
    expect(input.plan.agents[0]!.model).not.toEqual(recorded)
    input.plan.agents[0]!.model = recorded
    expect(() => createGenerationManifest(input, hash)).toThrow('original process and blueprint snapshots')
    const reopened = createGenerationManifest(input, hash, { retained: true })
    expect(reopened.expectedArtifact.agents[0]!.modelLabel).toBe('GPT-5 Chat')
    expect(validateGenerationManifest(reopened, hash)).toEqual(reopened)
    expect(createGenerationManifest(structuredClone(input), hash, { retained: true })).toEqual(reopened)
  })

  it('reopens a retained plan whose chosen model has since left the catalog', () => {
    const input = manifestInput()
    const agent = input.blueprint.nodes.find(node => node.kind === 'agent')!
    agent.agentModel = { mode: 'selected', complexity: 'auto', modelId: 'unlisted-model' }
    input.plan = buildStudioDraftPlan(input.process, input.blueprint, { pinModels: false })
    input.plan.agents.find(item => item.sourceNodeId === agent.id)!.model = { id: 'unlisted-model', label: 'Unlisted model', selection: 'selected', catalogVersion: supersededCatalogVersions[0]! }
    expect(() => createGenerationManifest(input, hash)).toThrow('no substitute')
    const reopened = createGenerationManifest(input, hash, { retained: true })
    expect(reopened.expectedArtifact.agents.find(item => item.sourceNodeId === agent.id)!.modelLabel).toBe('Unlisted model')
  })

  it.each([
    ['the plan name', (input: GenerationManifestInput) => { input.plan.name = 'PBC Another process v1' }],
    ['an agent role name', (input: GenerationManifestInput) => { input.plan.agents[0]!.name = '1. Another role' }],
    ['the unconfigured steps', (input: GenerationManifestInput) => { input.plan.unconfiguredNodeIds = [] }],
    ['the embedded source blueprint', (input: GenerationManifestInput) => { input.blueprint.sources[0]!.text += ' A later source edit.' }],
    ['the process version', (input: GenerationManifestInput) => { input.plan.processVersion += 1 }],
  ])('still refuses a retained plan that differs in %s', (_label, edit) => {
    const input = manifestInput()
    edit(input)
    expect(() => createGenerationManifest(input, hash, { retained: true })).toThrow('original process and blueprint snapshots')
  })

  it('matches reordered JSON keys including the embedded source, without taking the expected fingerprint from readback', () => {
    const manifest = createGenerationManifest(manifestInput(), hash)
    const readback = readbackFixture(manifest.expectedArtifact)
    const content = readback.content as StudioArtifactContent
    const agent = content.agents[0]!
    const start = agent.instructions.indexOf('SOURCE_BLUEPRINT_JSON:') + 'SOURCE_BLUEPRINT_JSON:'.length
    const end = agent.instructions.lastIndexOf('END_SOURCE_BLUEPRINT_JSON.')
    const source = JSON.parse(agent.instructions.slice(start, end)) as Record<string, unknown>
    const reordered = Object.fromEntries(Object.entries(source).reverse())
    agent.instructions = `${agent.instructions.slice(0, start)}\n\n${JSON.stringify(reordered, null, 2)}\n\n${agent.instructions.slice(end)}`
    content.agents[0]!.outputSchema = Object.fromEntries(Object.entries(content.agents[0]!.outputSchema as Record<string, unknown>).reverse()) as StudioArtifactContent['agents'][number]['outputSchema']
    const observation = compareArtifactReadback(manifest, observationRequest, readback, hash)
    expect(observation.status).toBe('unchanged')
    expect(observation.observedFingerprint).toBe(manifest.expectedFingerprint)
    expect(observation).toMatchObject({ checkedAt: observationRequest.checkedAt, observedAt: readback.observedAt, tested: 'unknown', published: 'unknown', executed: 'unknown', modelBinding: 'unverified' })
  })

  it('detects independent native edits without changing the pinned blueprint version or expected content', () => {
    const manifest = createGenerationManifest(manifestInput(), hash)
    const original = structuredClone(manifest)
    const edits: ((content: StudioArtifactContent) => void)[] = [
      content => { content.name += ' edited' },
      content => { content.agents[0]!.instructions = `Native edit.\n${content.agents[0]!.instructions}` },
      content => { content.agents[0]!.bindings[0]!.path = "triggerBody()?['other']" },
      content => { content.agents[1]!.bindings[1]!.sourceNodeId = content.agents[1]!.sourceNodeId },
      content => { content.agents[0]!.toolCount = 1 },
      content => { content.agents[0]!.webSearch = true },
      content => { content.agents[0]!.outputSchema = { type: 'string' } },
      content => { content.edges.pop() },
    ]
    for (const edit of edits) {
      const content = structuredClone(manifest.expectedArtifact)
      edit(content)
      expect(compareArtifactReadback(manifest, observationRequest, readbackFixture(content), hash).status).toBe('changed')
    }
    expect(manifest).toEqual(original)
  })

  it('reports missing only for a complete authorized fresh observation of the exact retained target', () => {
    const manifest = createGenerationManifest(manifestInput(), hash)
    const { content: _content, ...missing } = { ...readbackFixture(manifest.expectedArtifact), status: 'missing' as const }
    expect(compareArtifactReadback(manifest, observationRequest, missing, hash).status).toBe('missing')
    for (const update of [{ access: 'denied' }, { access: 'unknown' }, { completeness: 'partial' }, { validUntil: observationRequest.checkedAt }]) {
      expect(compareArtifactReadback(manifest, observationRequest, { ...missing, ...update }, hash).status).toBe('unknown')
    }
  })

  it('never calls missing configuration, expired access, partial readback, or unknown target alignment Current', () => {
    const manifest = createGenerationManifest(manifestInput(), hash)
    const readback = readbackFixture(manifest.expectedArtifact)
    for (const fixture of [undefined, { ...readback, access: 'denied' }, { ...readback, completeness: 'partial' },
      { ...readback, status: 'unknown' }, { ...readback, content: {} }, { ...readback, validUntil: observationRequest.checkedAt },
      { ...readback, observedAt: '2026-09-11T11:00:00Z' }, { ...readback, content: { ...manifest.expectedArtifact, extra: true } },
      { ...readback, targetScope: { ...targetScope, tenantId: '33333333-3333-3333-3333-333333333333' } },
      { ...readback, artifactUrl: artifactUrl.replace('22222222-', '44444444-') }]) {
      expect(compareArtifactReadback(manifest, observationRequest, fixture, hash).status).toBe('unknown')
    }
    for (const configuration of ['missing', 'stale'] as const) {
      expect(compareArtifactReadback(manifest, { ...observationRequest, configuration }, readback, hash).status).toBe('unknown')
    }
  })
})

function accessCheck(permission: TargetAccessCheck['permission']): TargetAccessCheck {
  return { state: 'verified', permission, targetScope, observedAt: '2026-09-11T10:01:00Z', validUntil: '2026-09-11T10:06:00Z', source: 'injected-scoped-access-fixture' }
}

function preflightRequest(): GenerationPreflightRequest {
  const input = manifestInput()
  return {
    operation: 'create-review-draft', processVersion: input.process.version, blueprintVersion: input.blueprint.version,
    targetScope, checkedAt: observationRequest.checkedAt,
    readiness: { configuration: 'configured', workerReady: true, authentication: accessCheck('authentication'), authorization: accessCheck('create-review-draft') },
    hasUnsavedEdits: false, stagedSourceIds: [], history: { complete: true, jobs: [] }, costUncertaintyReasons: [],
  }
}

function retainedJob(): StudioDraftJob {
  const input = manifestInput()
  return {
    id: input.id, processId: input.process.id, processVersion: input.process.version, blueprintId: input.blueprint.id, blueprintVersion: input.blueprint.version,
    status: 'failed', stage: 'Stopped after creation', createdAt: input.createdAt, updatedAt: observationRequest.checkedAt,
    sourceNodeIds: input.plan.agents.map(agent => agent.sourceNodeId), unconfiguredNodeIds: input.plan.unconfiguredNodeIds,
    workflowUrl: artifactUrl, error: 'Readback interrupted',
  }
}

describe('generation preflight', () => {
  it('includes per-agent model choices, warns about experiments, and blocks unknown or retired choices before creation', () => {
    const input = manifestInput()
    const node = input.blueprint.nodes.find(step => step.kind === 'agent')!
    node.agentModel = { mode: 'selected', complexity: 'high', modelId: 'mistral-medium-3.5' }
    const result = buildGenerationPreflight(input.process, input.blueprint, preflightRequest())
    expect(result.includedRoles.find(role => role.sourceNodeId === node.id)?.model).toMatchObject({ id: 'mistral-medium-3.5', label: 'Mistral Medium 3.5', selection: 'selected', complexity: 'high', experimental: true, availability: 'requires-verification' })
    expect(result.warnings.join(' ')).toContain('Experimental')
    expect(result.requiredConsent.find(consent => consent.code === 'pinned-review-scope')?.message).toContain('proposed models')
    expect(result.costUncertainty.reasons.join(' ')).toContain('Copilot Credit')
    node.agentModel.modelId = 'unavailable-model'
    const blocked = buildGenerationPreflight(input.process, input.blueprint, preflightRequest())
    expect(blocked.canProceed).toBe(false)
    expect(blocked.includedRoles.find(role => role.sourceNodeId === node.id)?.model).toBeNull()
    expect(blocked.blockers.some(blocker => blocker.code === 'review-compiler-blocked')).toBe(true)
    node.agentModel.modelId = 'gpt-5.5-chat'
    const retired = buildGenerationPreflight(input.process, input.blueprint, preflightRequest())
    expect(retired.canProceed).toBe(false)
    expect(retired.includedRoles.find(role => role.sourceNodeId === node.id)?.model).toBeNull()
    expect(retired.blockers.find(blocker => blocker.code === 'review-compiler-blocked')?.message).toContain('retired')
    expect(retired.warnings.find(warning => warning.startsWith(`${node.id}:`))).toContain('GPT-6 Luna')
  })

  it('keeps warning identity distinct for equal labels and omits warnings for unsupported roles', () => {
    const input = manifestInput()
    const agents = input.blueprint.nodes.filter(node => node.kind === 'agent')
    for (const node of agents) {
      node.label = 'Repeated review role'
      node.agentModel = { mode: 'selected', complexity: 'high', modelId: 'mistral-medium-3.5' }
    }
    const result = buildGenerationPreflight(input.process, input.blueprint, preflightRequest())
    expect(new Set(result.warnings).size).toBe(result.warnings.length)
    expect(result.warnings.filter(warning => warning.includes('Experimental'))).toHaveLength(agents.length)
    input.blueprint.edges.push({ id: 'loop', from: agents[0]!.id, to: agents[0]!.id })
    const blocked = buildGenerationPreflight(input.process, input.blueprint, preflightRequest())
    expect(blocked.warnings.some(warning => warning.startsWith(`${agents[0]!.id}:`))).toBe(false)
  })

  it('reports Copilot Credit capacity as known, unknown (warn), or exhausted (block prepaid / warn PAYG) (#45)', () => {
    const input = manifestInput()
    const base = preflightRequest()

    const unknownResult = buildGenerationPreflight(input.process, input.blueprint, base)
    expect(unknownResult.creditCapacity.status).toBe('unknown')
    expect(unknownResult.canProceed).toBe(true)
    expect(unknownResult.warnings.some(warning => warning.includes('capacity is unknown'))).toBe(true)

    const knownResult = buildGenerationPreflight(input.process, input.blueprint, {
      ...base,
      creditCapacity: {
        status: 'known',
        available: 12000,
        entitled: 25000,
        used: 13000,
        payAsYouGo: false,
        unit: 'Copilot Credits',
        checkedAt: observationRequest.checkedAt,
        note: 'Point-in-time environment entitlement.',
      },
    })
    expect(knownResult.creditCapacity).toMatchObject({ status: 'known', available: 12000 })
    expect(knownResult.canProceed).toBe(true)
    expect(knownResult.warnings.some(warning => warning.includes('capacity is unknown'))).toBe(false)

    const exhaustedBlocked = buildGenerationPreflight(input.process, input.blueprint, {
      ...base,
      creditCapacity: {
        status: 'exhausted',
        available: 0,
        entitled: 25000,
        used: 25000,
        payAsYouGo: false,
        unit: 'Copilot Credits',
        checkedAt: observationRequest.checkedAt,
        note: 'No prepaid credits remaining.',
      },
    })
    expect(exhaustedBlocked.creditCapacity.status).toBe('exhausted')
    expect(exhaustedBlocked.canProceed).toBe(false)
    expect(exhaustedBlocked.blockers.map(blocker => blocker.code)).toContain('capacity-exhausted')

    const exhaustedPayg = buildGenerationPreflight(input.process, input.blueprint, {
      ...base,
      creditCapacity: {
        status: 'exhausted',
        available: 0,
        entitled: 25000,
        used: 25000,
        payAsYouGo: true,
        unit: 'Copilot Credits',
        checkedAt: observationRequest.checkedAt,
        note: 'Prepaid exhausted; PAYG enabled.',
      },
    })
    expect(exhaustedPayg.canProceed).toBe(true)
    expect(exhaustedPayg.warnings.some(warning => warning.includes('pay-as-you-go'))).toBe(true)

    // Contradictory capacity states must be rejected by the schema.
    expect(generationPreflightRequestSchema.safeParse({
      ...base,
      creditCapacity: { status: 'known', available: 0, entitled: 25000, used: 25000, payAsYouGo: false, unit: 'Copilot Credits', checkedAt: observationRequest.checkedAt, note: 'Contradictory' },
    }).success).toBe(false)
    expect(generationPreflightRequestSchema.safeParse({
      ...base,
      creditCapacity: { status: 'exhausted', available: 100, entitled: 25000, used: 24900, payAsYouGo: false, unit: 'Copilot Credits', checkedAt: observationRequest.checkedAt, note: 'Contradictory' },
    }).success).toBe(false)
    expect(generationPreflightRequestSchema.safeParse({
      ...base,
      creditCapacity: { status: 'unknown', available: 100, entitled: null, used: null, payAsYouGo: null, unit: null, checkedAt: null, note: 'Contradictory' },
    }).success).toBe(false)
  })

  it('shows the exact review scope and cost uncertainty without elevating reviewed/configured flags', () => {
    const input = manifestInput()
    const result = buildGenerationPreflight(input.process, input.blueprint, preflightRequest())
    expect(result).toMatchObject({ artifactType: 'tool-free-review-draft', targetScope, processVersion: input.process.version, blueprintVersion: input.blueprint.version, canProceed: true, confirmationRequired: true })
    expect(result.includedRoles.map(role => role.sourceNodeId)).toEqual(input.plan.agents.map(agent => agent.sourceNodeId))
    expect(result.omittedControls.map(node => node.nodeId).sort()).toEqual([...input.plan.unconfiguredNodeIds].sort())
    expect(result.costUncertainty).toMatchObject({ status: 'unknown', reasons: expect.arrayContaining(['Effective model binding and platform pricing are unverified.']) })
    expect(result.readiness).toMatchObject({ configuration: 'configured', authentication: 'verified', authorization: 'verified', artifactReadback: 'not-checked', modelBinding: 'unverified', tested: 'unknown', published: 'unknown', executed: 'unknown' })
    expect(result.capabilities.execution.allowed).toBe(false)
  })

  it('defers unknown access only for a configured review-draft attempt with explicit access-check consent', () => {
    const input = manifestInput()
    const request = {
      ...preflightRequest(), accessValidation: 'at-authoring' as const,
      readiness: { configuration: 'configured' as const, workerReady: true, authentication: null, authorization: null },
    }
    const result = buildGenerationPreflight(input.process, input.blueprint, request)
    expect(result).toMatchObject({
      operation: 'create-review-draft', artifactType: 'tool-free-review-draft', canProceed: true,
      accessValidation: 'at-authoring', requiresAccessCheck: true, confirmationRequired: true,
      readiness: { authentication: 'unknown', authorization: 'unknown', executed: 'unknown' },
      accessEvidence: { authentication: null, authorization: null },
      requiredConsent: expect.arrayContaining([expect.objectContaining({ code: 'check-access-before-creation' })]),
    })
    expect(result.capabilities.execution.allowed).toBe(false)
    for (const operation of ['generate-blueprint', 'execute-process'] as const) {
      expect(buildGenerationPreflight(input.process, input.blueprint, { ...request, operation, stagedSourceIds: [input.blueprint.sources[0]!.id] }))
        .toMatchObject({ canProceed: false, accessValidation: 'blocked' })
    }
    expect(buildGenerationPreflight(input.process, input.blueprint, { ...request, targetScope: null, readiness: { ...request.readiness, configuration: 'missing' } }))
      .toMatchObject({ canProceed: false, accessValidation: 'blocked' })
  })

  it('requires fresh scope-specific authentication and operation authorization rather than configuration alone', () => {
    const input = manifestInput()
    const request = preflightRequest()
    for (const readiness of [
      { ...request.readiness, authentication: null, authorization: null },
      { ...request.readiness, authorization: accessCheck('read-artifact') },
      { ...request.readiness, authentication: { ...accessCheck('authentication'), validUntil: request.checkedAt } },
      { ...request.readiness, authorization: { ...accessCheck('create-review-draft'), targetScope: { ...targetScope, tenantId: '33333333-3333-3333-3333-333333333333' } } },
    ]) expect(buildGenerationPreflight(input.process, input.blueprint, { ...request, readiness }).canProceed).toBe(false)
    expect(buildGenerationPreflight(input.process, input.blueprint, { ...request, readiness: { ...request.readiness, authentication: null } }).readiness.authentication).toBe('unknown')
    expect(generationPreflightRequestSchema.safeParse({ ...request, readiness: { ...request.readiness, authorization: { ...accessCheck('create-review-draft'), source: null } } }).success).toBe(false)
  })

  it('never defers denied, missing, stale, or mismatched access evidence', () => {
    const input = manifestInput()
    const request = { ...preflightRequest(), accessValidation: 'at-authoring' as const }
    for (const field of ['authentication', 'authorization'] as const) {
      const check = accessCheck(field === 'authentication' ? 'authentication' : 'create-review-draft')
      for (const denied of [
        ...(['denied', 'missing', 'stale'] as const).map(state => ({ ...check, state })),
        { ...check, validUntil: request.checkedAt },
        { ...check, permission: 'read-artifact' as const },
        { ...check, targetScope: { ...targetScope, tenantId: '33333333-3333-3333-3333-333333333333' } },
      ]) {
        expect(buildGenerationPreflight(input.process, input.blueprint, { ...request, readiness: { ...request.readiness, [field]: denied } }))
          .toMatchObject({ canProceed: false, accessValidation: 'blocked' })
      }
    }
  })

  it('exposes stale revisions, unsaved edits, absent configuration, and unavailable worker as actionable blockers', () => {
    const input = manifestInput()
    const request = preflightRequest()
    const result = buildGenerationPreflight(input.process, input.blueprint, {
      ...request, processVersion: input.process.version + 1, hasUnsavedEdits: true, targetScope: null,
      readiness: { ...request.readiness, configuration: 'missing', workerReady: false },
    })
    expect(result.canProceed).toBe(false)
    expect(result.blockers.map(blocker => blocker.code)).toEqual(expect.arrayContaining(['stale-versions', 'unsaved-edits', 'target-not-configured', 'worker-unavailable']))
    expect(result.blockers.every(blocker => blocker.nextAction.length > 0)).toBe(true)
  })

  it('distinguishes staged blueprint generation from review-draft authoring and unsupported execution', () => {
    const input = manifestInput()
    const request = preflightRequest()
    const generation = { ...request, operation: 'generate-blueprint' as const, history: null, readiness: { ...request.readiness, authorization: accessCheck('generate-blueprint') } }
    const unstaged = buildGenerationPreflight(input.process, input.blueprint, generation)
    expect(unstaged).toMatchObject({ artifactType: 'blueprint-draft', includedRoles: [], canProceed: false })
    expect(unstaged.blockers.map(blocker => blocker.code)).toEqual(['no-staged-sources'])
    expect(buildGenerationPreflight(input.process, input.blueprint, { ...generation, stagedSourceIds: [input.blueprint.sources[0]!.id] }).canProceed).toBe(true)
    const execution = buildGenerationPreflight(input.process, input.blueprint, { ...request, operation: 'execute-process', readiness: { ...request.readiness, authorization: accessCheck('execute-process') } })
    expect(execution).toMatchObject({ artifactType: 'executable-process-plan', canProceed: false })
    expect(execution.blockers.map(blocker => blocker.code)).toContain('execution-unsupported')
  })

  it('blocks duplicate creation after partial failure and restores monitoring without implying cancellation', () => {
    const input = manifestInput()
    const request = preflightRequest()
    const job = retainedJob()
    const retained = buildGenerationPreflight(input.process, input.blueprint, { ...request, history: { complete: true, jobs: [job] } })
    expect(retained.canProceed).toBe(false)
    expect(retained.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'retained-artifact', nextAction: 'verify-or-inspect-retained' })]))
    const { workflowUrl: _url, ...uncertain } = job
    expect(buildGenerationPreflight(input.process, input.blueprint, { ...request, history: { complete: true, jobs: [uncertain] } }).blockers.map(blocker => blocker.code)).toContain('prior-creation-uncertain')
    expect(buildGenerationPreflight(input.process, input.blueprint, { ...request, history: null }).blockers.map(blocker => blocker.code)).toContain('history-unknown')
    expect(buildGenerationPreflight(input.process, input.blueprint, { ...request, history: { complete: false, jobs: [] } }).canProceed).toBe(false)
    const running = { ...job, status: 'running' as const }
    expect(buildGenerationPreflight(input.process, input.blueprint, { ...request, history: { complete: true, jobs: [running] } }).blockers.map(blocker => blocker.code)).toContain('operation-in-flight')
    expect(buildStudioDraftHistory([running], [])[0]).toMatchObject({ actions: ['monitor', 'inspect-retained'], cancellationSupported: false })
  })

  it('releases a failed creation that kept no URL only after a person records that no draft was found', () => {
    const input = manifestInput()
    const request = preflightRequest()
    const { workflowUrl: _url, ...uncertain } = retainedJob()
    const reconciliation = { outcome: 'no-draft-found' as const, note: 'Searched the workflow list for the draft name.', reconciledAt: '2026-09-11T11:00:00.000Z' }
    const blockers = (jobs: StudioDraftJob[]) => buildGenerationPreflight(input.process, input.blueprint, { ...request, history: { complete: true, jobs } }).blockers.map(blocker => blocker.code)
    expect(blockers([uncertain])).toEqual(['prior-creation-uncertain'])
    expect(blockers([{ ...uncertain, reconciliation }])).toEqual([])
    // Another unreconciled attempt, a retained URL or a running job still blocks, whatever else was recorded.
    expect(blockers([{ ...uncertain, reconciliation }, { ...uncertain, id: 'studio-second-attempt' }])).toEqual(['prior-creation-uncertain'])
    expect(blockers([{ ...retainedJob(), reconciliation }])).toEqual(['retained-artifact'])
    expect(blockers([{ ...uncertain, reconciliation }, { ...uncertain, id: 'studio-running', status: 'running' as const }])).toEqual(['operation-in-flight'])
  })

  it('offers reconciliation only for a failed job without a URL that has not been reconciled, and rejects inconsistent records', () => {
    const { workflowUrl: _url, ...uncertain } = retainedJob()
    const reconciliation = { outcome: 'no-draft-found' as const, note: 'Searched the workflow list for the draft name.', reconciledAt: '2026-09-11T11:00:00.000Z' }
    expect(buildStudioDraftHistory([uncertain], [])[0]!.actions).toEqual(['review-failure', 'reconcile-creation'])
    expect(buildStudioDraftHistory([{ ...uncertain, reconciliation }], [])[0]).toMatchObject({ actions: ['review-failure'], job: { reconciliation } })
    expect(buildStudioDraftHistory([retainedJob()], [])[0]!.actions).toEqual(['inspect-retained', 'review-failure'])
    expect(buildStudioDraftHistory([{ ...uncertain, status: 'queued' as const }], [])[0]!.actions).toEqual(['monitor'])
    expect(() => buildStudioDraftHistory([{ ...uncertain, status: 'running' as const, reconciliation }], [])).toThrow('reconciliation applies only')
    expect(() => buildStudioDraftHistory([{ ...retainedJob(), reconciliation }], [])).toThrow('reconciliation applies only')
  })

  it('restores original failed jobs and observations without promoting job success or offering another create action', () => {
    const input = manifestInput()
    const manifest = createGenerationManifest(input, hash)
    const observation = compareArtifactReadback(manifest, observationRequest, readbackFixture(manifest.expectedArtifact), hash)
    const artifact: GenerationArtifact = { jobId: input.id, manifest, snapshot: { process: input.process, blueprint: input.blueprint, plan: input.plan }, artifactUrl, observations: [observation] }
    const reloaded = JSON.parse(JSON.stringify(artifact)) as GenerationArtifact
    const history = buildStudioDraftHistory([retainedJob()], [reloaded])
    expect(history[0]).toMatchObject({ job: { status: 'failed' }, artifactUrl, manifestId: manifest.id, actions: ['inspect-retained', 'review-failure', 'verify-retained'], cancellationSupported: false })
    expect(history[0]!.observations[0]!.status).toBe('unchanged')
    expect(() => buildStudioDraftHistory([retainedJob(), retainedJob()], [reloaded])).toThrow('duplicate job')
    expect(() => buildStudioDraftHistory([retainedJob()], [reloaded, reloaded])).toThrow('only one')
  })
})