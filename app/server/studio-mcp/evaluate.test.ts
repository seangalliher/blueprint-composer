import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getSeedBlueprints } from '../../src/domain/seeds.js'
import { BlueprintStore } from '../store.js'
import {
  createExactScopeApproval,
  generateEvaluationCasesFromBlueprint,
  MAX_EVALUATION_CASES,
  MAX_TURNS_PER_EVALUATION_CASE,
  verifyExactScopeApproval,
  type ExactScopeApprovalScope,
} from '../../src/domain/service-evaluation.js'
import { StudioConnection } from './connection.js'
import { contractFingerprint, snapshotTool, type ContractSnapshot } from './contract.js'
import { StudioMcpEvaluator } from './evaluate.js'
import { FakeBridge } from './fake-bridge.js'
import { approvedTestExecutionGrants, authoringGrants, type ToolDescriptor } from './policy.js'
import { StudioMcpSession } from './session.js'

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const ENV_ID = '11111111-1111-4111-8111-111111111111'
const FLOW_ID = '22222222-2222-4222-8222-222222222222'
const NOW = '2026-12-13T10:00:00Z'
const EXPIRES = '2026-12-13T10:30:00Z'

const manageWorkflowsTool: ToolDescriptor = {
  name: 'manage_workflows',
  description: 'Manage Copilot Studio workflows.',
  inputSchema: { type: 'object', properties: { action: { type: 'string' }, parameters: { type: 'object' } }, required: ['action'] },
}

/**
 * Answers the two reads a test start makes the way the live service does: the lifecycle state ("Draft" or "Activated")
 * is on `get_summary` and the revision is on `get_definition` (#90).
 */
function workflowStateReads(args: Record<string, unknown>, workflow: { state: string; revision?: string }): { json: unknown } | undefined {
  if (args.action === 'get_summary') return { json: { status: 'succeeded', data: { summary: { state: workflow.state } } } }
  if (args.action === 'get_definition') return { json: { status: 'succeeded', data: workflow.revision ? { revision: workflow.revision } : {} } }
  return undefined
}

function baseline(): ContractSnapshot {
  const onlineTools = [snapshotTool(manageWorkflowsTool)]
  return {
    schemaVersion: 1,
    probedAt: '2026-12-13T00:00:00Z',
    bridgeVersion: '0.2.21-preview',
    ring: 'preview',
    localTools: [],
    onlineTools,
    fingerprint: contractFingerprint([], onlineTools),
    calls: [],
  }
}

describe('service evaluation, separate exact-scope approvals, and native-node-test diagnostics (#47)', () => {
  it('enforces separate single-use exact-scope approvals for publish, enable, test, and evaluation', () => {
    const scope: ExactScopeApprovalScope = {
      operation: 'run-workflow-test',
      environmentId: ENV_ID,
      workflowId: FLOW_ID,
      serviceRevision: 'rev-5',
      blueprintId: 'bp-1',
      blueprintVersion: 2,
    }
    const validApproval = createExactScopeApproval({
      ...scope,
      id: 'appr-1',
      approvedAt: '2026-12-13T09:55:00Z',
      expiresAt: EXPIRES,
      note: 'Approved single published sandbox test run for rev-5',
    }, sha256)

    // Missing approval is refused.
    expect(verifyExactScopeApproval(undefined, scope, NOW, sha256).valid).toBe(false)

    // Exact-scope approval succeeds once, then replay is refused once consumed.
    const consumed = new Set<string>()
    expect(verifyExactScopeApproval(validApproval, scope, NOW, sha256, consumed).valid).toBe(true)
    consumed.add(validApproval.approvalHash)
    expect(verifyExactScopeApproval(validApproval, scope, NOW, sha256, consumed).valid).toBe(false)

    // Separate operations NEVER transfer (publish != enable != test != evaluate).
    for (const otherOp of ['publish-workflow', 'enable-workflow', 'run-evaluation-suite'] as const) {
      const otherApproval = createExactScopeApproval({
        ...scope,
        operation: otherOp,
        id: `appr-${otherOp}`,
        approvedAt: '2026-12-13T09:55:00Z',
        expiresAt: EXPIRES,
        note: `Approved ${otherOp}`,
      }, sha256)
      expect(verifyExactScopeApproval(otherApproval, scope, NOW, sha256).valid).toBe(false)
    }

    // Wrong revision, wrong environment, expired timestamp, or tampered hash all fail.
    expect(verifyExactScopeApproval(validApproval, { ...scope, serviceRevision: 'rev-6' }, NOW, sha256).valid).toBe(false)
    expect(verifyExactScopeApproval(validApproval, { ...scope, environmentId: '99999999-9999-4999-8999-999999999999' }, NOW, sha256).valid).toBe(false)
    expect(verifyExactScopeApproval(validApproval, scope, '2026-12-13T10:31:00Z', sha256).valid).toBe(false)
    expect(verifyExactScopeApproval({ ...validApproval, note: 'Tampered note' }, scope, NOW, sha256).valid).toBe(false)
  })

  it('proposes deterministic review-only evaluation cases from blueprint rules/decisions/approvals within 25-case and 6-turn caps', () => {
    const blueprint = getSeedBlueprints()[0]
    const suite = generateEvaluationCasesFromBlueprint(blueprint)
    expect(suite.cases.length).toBeGreaterThanOrEqual(4)
    expect(suite.cases.length).toBeLessThanOrEqual(MAX_EVALUATION_CASES)
    for (const item of suite.cases) {
      expect(item.turns.length).toBeGreaterThanOrEqual(1)
      expect(item.turns.length).toBeLessThanOrEqual(MAX_TURNS_PER_EVALUATION_CASE)
      expect(item.reviewStatus).toBe('proposed-for-human-review')
      expect(item.saved).toBe(false)
      expect(item.executed).toBe(false)
    }
    expect(suite.cases.some(c => c.category === 'rule-boundary')).toBe(true)
    expect(suite.cases.some(c => c.category === 'decision-branch')).toBe(true)
    expect(suite.cases.some(c => c.category === 'approval-rejection')).toBe(true)
  })

  it('imports read-only run diagnostics as measured native-node-test evidence without writes or exposing raw payload content', async () => {
    const actionsCalled: string[] = []
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'tester@example.test' },
      environments: [{ id: ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool],
      handlers: {
        manage_workflows: (args) => {
          actionsCalled.push(String(args.action))
          if (args.action === 'get_run') {
            return {
              json: {
                runId: 'run-42',
                status: 'Succeeded',
                startedAt: '2026-12-13T10:00:00Z',
                completedAt: '2026-12-13T10:00:08.5Z',
                secretBody: 'NEVER_EXPOSE_RAW_CONTENT',
              },
            }
          }
          if (args.action === 'list_run_actions') {
            return {
              json: {
                actions: [
                  { name: 'step_1', status: 'Succeeded', rawPayload: 'NEVER_EXPOSE_RAW_CONTENT' },
                  { name: 'step_2', status: 'Failed' },
                ],
              },
            }
          }
          return { isError: true, text: 'Unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: authoringGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(ENV_ID)
      const evaluator = new StudioMcpEvaluator(connection, async () => baseline(), () => new Date(NOW))
      const result = await evaluator.inspectRunDiagnostics(FLOW_ID, 'run-42', { expectedEnvironmentId: ENV_ID })
      expect(result.status).toBe('measured')
      expect(result.diagnostics).toMatchObject({
        runId: 'run-42',
        status: 'succeeded',
        actionCount: 2,
        succeededActionCount: 1,
        failedActionCount: 1,
        durationSeconds: 8.5,
        contentAccessConfirmed: false,
      })
      expect(result.evidence.kind).toBe('native-node-test')
      expect(result.evidence.details.measurementBasis).toBe('measured-service-diagnostic')
      expect(result.evidence.details.notModeledProjection).toBe(true)
      expect(JSON.stringify(result)).not.toContain('NEVER_EXPOSE_RAW_CONTENT')
      expect(actionsCalled).toEqual(['get_run', 'list_run_actions'])
    } finally {
      await connection.close()
    }
  })

  it('reads the run record the live service nests under `run` and does not count a skipped branch as a failure (#90)', async () => {
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'tester@example.test' },
      environments: [{ id: ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool],
      handlers: {
        manage_workflows: (args) => {
          if (args.action === 'get_run') {
            return {
              json: {
                status: 'succeeded',
                data: {
                  environmentId: ENV_ID,
                  workflowId: FLOW_ID,
                  runId: '08584040312226393304652474958CU31',
                  run: {
                    triggerStatus: 'Succeeded',
                    status: 'Succeeded',
                    startTime: '2026-12-18T06:34:22.8489723Z',
                    endTime: '2026-12-18T06:35:17.1517901Z',
                    runId: '08584040312226393304652474958CU31',
                  },
                },
              },
            }
          }
          if (args.action === 'list_run_actions') {
            return {
              json: {
                status: 'succeeded',
                data: {
                  environmentId: ENV_ID,
                  workflowId: FLOW_ID,
                  runId: '08584040312226393304652474958CU31',
                  actions: [
                    { status: 'Succeeded', code: 'NotSpecified', durationMs: 6, errorCode: null, actionName: 'cond_1_invoice_ready' },
                    { status: 'Skipped', code: 'ActionSkipped', durationMs: 0, errorCode: 'ActionBranchingConditionNotSatisfied', actionName: 'cond_1_invoice_ready_false_note' },
                    { status: 'Succeeded', code: 'OK', durationMs: 1, errorCode: null, actionName: 'cond_1_invoice_ready_true_note' },
                    { status: 'Succeeded', code: 'OK', durationMs: 54115, errorCode: null, actionName: 'step_1_invoice_explain' },
                  ],
                },
              },
            }
          }
          return { isError: true, text: 'Unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: authoringGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(ENV_ID)
      const evaluator = new StudioMcpEvaluator(connection, async () => baseline(), () => new Date(NOW))
      const result = await evaluator.inspectRunDiagnostics(FLOW_ID, '08584040312226393304652474958CU31', { expectedEnvironmentId: ENV_ID })
      expect(result.diagnostics).toMatchObject({
        status: 'succeeded',
        startedAt: '2026-12-18T06:34:22.8489723Z',
        completedAt: '2026-12-18T06:35:17.1517901Z',
        durationSeconds: 54.3,
        actionCount: 4,
        succeededActionCount: 3,
        failedActionCount: 0,
      })
      expect(result.evidence.details.runStatus).toBe('succeeded')
    } finally {
      await connection.close()
    }
  })

  it('refuses unapproved or unpublished tests, imports measured evidence on matched runs, and blocks repeating unknown-run starts', async () => {
    let workflowState: { state: string; revision: string } = { state: 'Draft', revision: 'rev-5' }
    let malformedSummary = false
    let testResponse: Record<string, unknown> = { runId: 'run-99' }
    const testCalls: unknown[] = []

    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'tester@example.test' },
      environments: [{ id: ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool],
      handlers: {
        manage_workflows: (args) => {
          // A summary without the `summary.state` field, here a root-level status that says published and not enabled.
          if (args.action === 'get_summary' && malformedSummary) return { json: { status: 'succeeded', data: { status: 'Published', enabled: false } } }
          const stateRead = workflowStateReads(args, workflowState)
          if (stateRead) return stateRead
          if (args.action === 'test') {
            testCalls.push(args.parameters)
            return { json: testResponse }
          }
          if (args.action === 'get_run') {
            return { json: { runId: 'run-99', status: 'Succeeded', startedAt: '2026-12-13T10:00:00Z', completedAt: '2026-12-13T10:00:04Z' } }
          }
          if (args.action === 'list_run_actions') {
            return { json: { actions: [{ name: 'step_1', status: 'Succeeded' }] } }
          }
          return { isError: true, text: 'Unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: approvedTestExecutionGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(ENV_ID)
      const evaluator = new StudioMcpEvaluator(connection, async () => baseline(), () => new Date(NOW))
      const request = {
        workflowId: FLOW_ID,
        expectedEnvironmentId: ENV_ID,
        expectedRevision: 'rev-5',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        triggerInputs: { caseDetails: 'Synthetic test case' },
      }
      const makeApproval = (id: string, operation: 'run-workflow-test' | 'publish-workflow' = 'run-workflow-test') =>
        createExactScopeApproval({
          id,
          operation,
          environmentId: ENV_ID,
          workflowId: FLOW_ID,
          serviceRevision: 'rev-5',
          blueprintId: 'bp-1',
          blueprintVersion: 2,
          approvedAt: '2026-12-13T09:55:00Z',
          expiresAt: EXPIRES,
          note: `Approval ${id}`,
        }, sha256)

      // 1. No approval or publish-only approval -> refused with ZERO test calls.
      await expect(evaluator.executeApprovedTestRun(request, undefined)).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      await expect(evaluator.executeApprovedTestRun(request, makeApproval('appr-pub', 'publish-workflow'))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      expect(testCalls).toHaveLength(0)

      // 2. Unpublished draft, or any state other than the documented `Activated` -> refused with ZERO test calls.
      //    Aliases that merely say published or started (which inventory still maps for display) never authorize a run.
      await expect(evaluator.executeApprovedTestRun(request, makeApproval('appr-draft'))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      for (const state of ['Suspended', 'Published', 'Started', 'Enabled']) {
        workflowState = { state, revision: 'rev-5' }
        await expect(evaluator.executeApprovedTestRun(request, makeApproval(`appr-${state}`))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      }
      malformedSummary = true
      await expect(evaluator.executeApprovedTestRun(request, makeApproval('appr-malformed'))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      malformedSummary = false
      expect(testCalls).toHaveLength(0)

      // 3. Published + enabled + valid approval -> runs once, imports measured native-node-test evidence, and rejects replay.
      workflowState = { state: 'Activated', revision: 'rev-5' }
      const approval1 = makeApproval('appr-run-1')
      const matched = await evaluator.executeApprovedTestRun(request, approval1)
      expect(matched.status).toBe('matched')
      expect(matched.runId).toBe('run-99')
      expect(matched.evidence?.kind).toBe('native-node-test')
      expect(testCalls).toHaveLength(1)
      // The live `test` action accepts only the workflow and its trigger inputs (additionalProperties: false).
      expect(testCalls[0]).toEqual({ workflowId: FLOW_ID, triggerInputs: { caseDetails: 'Synthetic test case' } })
      await expect(evaluator.executeApprovedTestRun(request, approval1)).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      expect(testCalls).toHaveLength(1)

      // 4. Unknown run outcome -> records lock and refuses repeating the start even with a fresh approval until reconciled.
      testResponse = { status: 'Unknown' }
      const unknown = await evaluator.executeApprovedTestRun(request, makeApproval('appr-run-2'))
      expect(unknown.status).toBe('unknown-run')
      expect(unknown.runId).toBeNull()
      expect(evaluator.getUncertainTestStart(ENV_ID, FLOW_ID)).toBeDefined()
      await expect(evaluator.executeApprovedTestRun(request, makeApproval('appr-run-3'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
      expect(testCalls).toHaveLength(2)
    } finally {
      await connection.close()
    }
  })

  it('fails closed on missing live revision, expiring mid-check approval, failed action reads, unregistered workflow diagnostics, and survives restarts via SQLite', async () => {
    let nowMs = Date.parse(NOW)
    let workflow: { state: string; revision?: string } = { state: 'Activated' }
    let advanceClockOnDef = false
    let failActions = false
    const testCalls: unknown[] = []

    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'tester@example.test' },
      environments: [{ id: ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool],
      handlers: {
        manage_workflows: (args) => {
          if (args.action === 'get_definition' && advanceClockOnDef) nowMs = Date.parse('2026-12-13T10:35:00Z')
          const stateRead = workflowStateReads(args, workflow)
          if (stateRead) return stateRead
          if (args.action === 'test') {
            testCalls.push(args.parameters)
            return { json: { status: 'Unknown' } }
          }
          if (args.action === 'get_run') {
            return { json: { runId: 'run-77', status: 'Failed', startedAt: '2026-12-13T10:00:00Z', completedAt: '2026-12-13T10:00:05Z' } }
          }
          if (args.action === 'list_run_actions') {
            return failActions ? { isError: true, text: 'Forbidden' } : { json: { actions: [{ name: 'a1', status: 'Succeeded' }], hasMore: true } }
          }
          return { isError: true, text: 'Unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: approvedTestExecutionGrants, negotiation: 'legacy' })
      },
    })
    const tempDir = mkdtempSync(join(tmpdir(), 'pbc-eval-persist-'))
    const store = new BlueprintStore(join(tempDir, 'eval.sqlite'), getSeedBlueprints())
    try {
      await connection.selectEnvironment(ENV_ID)
      const request = {
        workflowId: FLOW_ID,
        expectedEnvironmentId: ENV_ID,
        expectedRevision: 'rev-5',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        triggerInputs: { caseDetails: 'Synthetic' },
      }
      const makeApproval = (id: string) => createExactScopeApproval({
        id,
        operation: 'run-workflow-test',
        environmentId: ENV_ID,
        workflowId: FLOW_ID,
        serviceRevision: 'rev-5',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        approvedAt: '2026-12-13T09:55:00Z',
        expiresAt: EXPIRES,
        note: `Approval ${id}`,
      }, sha256)

      const evaluator1 = new StudioMcpEvaluator(connection, async () => baseline(), () => new Date(nowMs), store)

      // 1. Missing live revision fails closed with VERSION_CONFLICT.
      await expect(evaluator1.executeApprovedTestRun(request, makeApproval('a-missing-rev'))).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
      expect(testCalls).toHaveLength(0)

      // 2. Approval expiring during get_definition is refused before dispatch.
      workflow = { state: 'Activated', revision: 'rev-5' }
      advanceClockOnDef = true
      await expect(evaluator1.executeApprovedTestRun(request, makeApproval('a-expiring'))).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      expect(testCalls).toHaveLength(0)

      // 3. Unknown-run lock and consumed approval survive creating a fresh StudioMcpEvaluator (restart simulation).
      advanceClockOnDef = false
      nowMs = Date.parse(NOW)
      const persistedApproval = makeApproval('a-persisted')
      const unknown = await evaluator1.executeApprovedTestRun(request, persistedApproval)
      expect(unknown.status).toBe('unknown-run')
      expect(testCalls).toHaveLength(1)

      const evaluatorAfterRestart = new StudioMcpEvaluator(connection, async () => baseline(), () => new Date(nowMs), store)
      await expect(evaluatorAfterRestart.executeApprovedTestRun(request, makeApproval('a-after-restart'))).rejects.toMatchObject({ code: 'STUDIO_WRITE_UNCERTAIN' })
      expect(evaluatorAfterRestart.reconcileUncertainTestStart(ENV_ID, FLOW_ID)).toBe(true)
      // Replaying the already-consumed approval after restart & reconciliation MUST still be refused!
      await expect(evaluatorAfterRestart.executeApprovedTestRun(request, persistedApproval)).rejects.toMatchObject({ code: 'STUDIO_CALL_REFUSED' })
      expect(testCalls).toHaveLength(1)

      // 4. Unregistered workflow diagnostics refused when allowedWorkflowKeys is enforced.
      await expect(evaluatorAfterRestart.inspectRunDiagnostics(FLOW_ID, 'run-77', {
        expectedEnvironmentId: ENV_ID,
        allowedWorkflowKeys: new Set(),
      })).rejects.toMatchObject({ code: 'NOT_FOUND' })

      // 5. Failed list_run_actions reports null / 'unknown' counts (never 0), and truncated lists set actionsTruncated=true.
      failActions = true
      const failedActionsDiag = await evaluatorAfterRestart.inspectRunDiagnostics(FLOW_ID, 'run-77', {
        expectedEnvironmentId: ENV_ID,
        allowedWorkflowKeys: new Set([`${ENV_ID}/${FLOW_ID}`]),
      })
      expect(failedActionsDiag.diagnostics.actionCount).toBeNull()
      expect(failedActionsDiag.evidence.details.actionCount).toBe('unknown')

      failActions = false
      const truncatedDiag = await evaluatorAfterRestart.inspectRunDiagnostics(FLOW_ID, 'run-77', {
        expectedEnvironmentId: ENV_ID,
        allowedWorkflowKeys: new Set([`${ENV_ID}/${FLOW_ID}`]),
      })
      expect(truncatedDiag.diagnostics.actionCount).toBe(1)
      expect(truncatedDiag.diagnostics.actionsTruncated).toBe(true)
    } finally {
      store.close()
      rmSync(tempDir, { recursive: true, force: true })
      await connection.close()
    }
  })

  it('preserves matched runId when diagnostic readback fails without forcing a second test start', async () => {
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'tester@example.test' },
      environments: [{ id: ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool],
      handlers: {
        manage_workflows: (args) => {
          const stateRead = workflowStateReads(args, { state: 'Activated', revision: 'rev-5' })
          if (stateRead) return stateRead
          if (args.action === 'test') return { json: { runId: 'run-matched-1' } }
          if (args.action === 'get_run') return { isError: true, text: 'Temporary diagnostics outage' }
          return { isError: true, text: 'Unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: approvedTestExecutionGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(ENV_ID)
      const evaluator = new StudioMcpEvaluator(connection, async () => baseline(), () => new Date(NOW))
      const approval = createExactScopeApproval({
        id: 'appr-diag-fail',
        operation: 'run-workflow-test',
        environmentId: ENV_ID,
        workflowId: FLOW_ID,
        serviceRevision: 'rev-5',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        approvedAt: '2026-12-13T09:55:00Z',
        expiresAt: EXPIRES,
        note: 'Approved run',
      }, sha256)
      const result = await evaluator.executeApprovedTestRun({
        workflowId: FLOW_ID,
        expectedEnvironmentId: ENV_ID,
        expectedRevision: 'rev-5',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        triggerInputs: { caseDetails: 'Synthetic' },
      }, approval)
      expect(result.status).toBe('matched')
      expect(result.runId).toBe('run-matched-1')
      expect(result.diagnosticsError).toBeDefined()
      expect(evaluator.getUncertainTestStart(ENV_ID, FLOW_ID)).toBeUndefined()
    } finally {
      await connection.close()
    }
  })

  it('flags concurrent publication between preflight and test dispatch as revision-mismatch rather than matched', async () => {
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'tester@example.test' },
      environments: [{ id: ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool],
      handlers: {
        manage_workflows: (args) => {
          const stateRead = workflowStateReads(args, { state: 'Activated', revision: 'rev-5' })
          if (stateRead) return stateRead
          if (args.action === 'test') return { json: { runId: 'run-drifted-6', executedRevision: 'rev-6' } }
          return { isError: true, text: 'Unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: approvedTestExecutionGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(ENV_ID)
      const evaluator = new StudioMcpEvaluator(connection, async () => baseline(), () => new Date(NOW))
      const approval = createExactScopeApproval({
        id: 'appr-rev5',
        operation: 'run-workflow-test',
        environmentId: ENV_ID,
        workflowId: FLOW_ID,
        serviceRevision: 'rev-5',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        approvedAt: '2026-12-13T09:55:00Z',
        expiresAt: EXPIRES,
        note: 'Approved rev-5 only',
      }, sha256)
      const result = await evaluator.executeApprovedTestRun({
        workflowId: FLOW_ID,
        expectedEnvironmentId: ENV_ID,
        expectedRevision: 'rev-5',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        triggerInputs: { caseDetails: 'Synthetic' },
      }, approval)
      expect(result.status).toBe('revision-mismatch')
      expect(result.runId).toBe('run-drifted-6')
      expect(result.executedRevision).toBe('rev-6')
      expect(result.executedRevisionConfirmed).toBe(false)
    } finally {
      await connection.close()
    }
  })

  it('retains runId as revision-unverified when receipt omits revision and post-dispatch check fails', async () => {
    let defCallCount = 0
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'tester@example.test' },
      environments: [{ id: ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool],
      handlers: {
        manage_workflows: (args) => {
          if (args.action === 'get_definition') {
            defCallCount += 1
            if (defCallCount > 1) return { isError: true, text: 'Transient readback error' }
          }
          const stateRead = workflowStateReads(args, { state: 'Activated', revision: 'rev-5' })
          if (stateRead) return stateRead
          if (args.action === 'test') return { json: { runId: 'run-unverified-1' } }
          return { isError: true, text: 'Unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: approvedTestExecutionGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(ENV_ID)
      const evaluator = new StudioMcpEvaluator(connection, async () => baseline(), () => new Date(NOW))
      const approval = createExactScopeApproval({
        id: 'appr-unverified',
        operation: 'run-workflow-test',
        environmentId: ENV_ID,
        workflowId: FLOW_ID,
        serviceRevision: 'rev-5',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        approvedAt: '2026-12-13T09:55:00Z',
        expiresAt: EXPIRES,
        note: 'Approved rev-5',
      }, sha256)
      const result = await evaluator.executeApprovedTestRun({
        workflowId: FLOW_ID,
        expectedEnvironmentId: ENV_ID,
        expectedRevision: 'rev-5',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        triggerInputs: { caseDetails: 'Synthetic' },
      }, approval)
      expect(result.status).toBe('revision-unverified')
      expect(result.runId).toBe('run-unverified-1')
      expect(result.executedRevisionConfirmed).toBe(false)
      expect(result.diagnosticsError).toBeDefined()
    } finally {
      await connection.close()
    }
  })

  it('unwraps { status: succeeded, data } envelopes in diagnostics and approved test runs without mistaking envelope success for workflow success (#84)', async () => {
    const bridge = new FakeBridge({
      signedIn: true,
      account: { username: 'tester@example.test' },
      environments: [{ id: ENV_ID, displayName: 'FSCM Sandbox', type: 'Sandbox' }],
      onlineTools: [manageWorkflowsTool],
      handlers: {
        manage_workflows: args => {
          const stateRead = workflowStateReads(args, { state: 'Activated', revision: 'rev-8' })
          if (stateRead) return stateRead
          if (args.action === 'test') {
            return { json: { status: 'succeeded', data: { runId: 'run-wrapped-1', executedRevision: 'rev-8' } } }
          }
          if (args.action === 'get_run') {
            return { json: { status: 'succeeded', data: { status: 'Failed', startedAt: '2026-12-13T10:00:00Z', completedAt: '2026-12-13T10:00:05Z' } } }
          }
          if (args.action === 'list_run_actions') {
            return { json: { status: 'succeeded', data: { actions: [{ status: 'Succeeded' }, { status: 'Failed' }] } } }
          }
          return { isError: true, text: 'unexpected' }
        },
      },
    })
    const connection = new StudioConnection({
      allowedEnvironmentTypes: ['sandbox'],
      openSession: async () => {
        await bridge.start()
        return StudioMcpSession.open({ transport: bridge.clientTransport, grants: approvedTestExecutionGrants, negotiation: 'legacy' })
      },
    })
    try {
      await connection.selectEnvironment(ENV_ID)
      const evaluator = new StudioMcpEvaluator(connection, async () => baseline(), () => new Date(NOW))
      const approval = createExactScopeApproval({
        id: 'appr-wrapped-8',
        operation: 'run-workflow-test',
        environmentId: ENV_ID,
        workflowId: FLOW_ID,
        serviceRevision: 'rev-8',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        approvedAt: '2026-12-13T09:55:00Z',
        expiresAt: EXPIRES,
        note: 'Approved wrapped rev-8',
      }, sha256)
      const result = await evaluator.executeApprovedTestRun({
        workflowId: FLOW_ID,
        expectedEnvironmentId: ENV_ID,
        expectedRevision: 'rev-8',
        blueprintId: 'bp-1',
        blueprintVersion: 2,
        triggerInputs: { caseDetails: 'Synthetic' },
      }, approval)
      expect(result.status).toBe('matched')
      expect(result.runId).toBe('run-wrapped-1')
      expect(result.diagnostics?.status).toBe('failed')
      expect(result.diagnostics?.actionCount).toBe(2)
      expect(result.diagnostics?.failedActionCount).toBe(1)
      expect(result.evidence?.details?.runStatus).toBe('failed')
    } finally {
      await connection.close()
      await bridge.close()
    }
  })
})
