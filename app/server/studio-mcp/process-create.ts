import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { portableTextIssue } from '../../src/domain/process-packs.js'
import type { BlueprintStore } from '../store.js'
import type { StudioConnection } from './connection.js'
import type { StudioMcpObserver } from './observe.js'
import { unwrapMcpEnvelope } from './contract.js'
import { agentSelection, groupRequest, groupingRefused, workflowGroupingPlan } from './grouping.js'
import { recoverGrouping, reviewForCreation } from './process-recovery.js'

type Plan = ReturnType<typeof workflowGroupingPlan>
type Guidance = NonNullable<Awaited<ReturnType<StudioMcpObserver['checkProcessGuidance']>>> & { companyVersion?: number }
const consent = z.strictObject({
  id: z.uuid(),
  confirmed: z.literal(true),
  environment: z.uuid(),
  displayName: z.string(),
  agents: z.array(agentSelection.extend({fingerprint:z.string().regex(/^[a-f0-9]{64}$/)})).min(1).max(4).optional(),
  workflows: z
    .array(z.strictObject({ id: z.uuid(), revision: z.string() }))
    .min(1)
    .max(10),
})

export function prepareProcess(
  store: BlueprintStore,
  input: z.infer<typeof groupRequest>,
  plan: Plan,
  account: string,
  guidance: Guidance,
) {
  const { scope, preview } = plan
  if (
    !input.prepareDraft ||
    input.agentId ||
    !guidance.name.trim() ||
    [scope.name, scope.displayName, scope.goal, ...scope.steps.map((step) => step.label)].some((text) =>
      portableTextIssue(text),
    )
  )
    groupingRefused()
  const review = reviewForCreation(store, scope, account)
  let confirmed = false
  const expected = {
    id: review.id,
    confirmed: true,
    environment: scope.environment,
    displayName: scope.displayName,
    ...(preview.agents ? { agents:preview.agents } : {}),
    workflows: preview.links.map(({ id, revision }) => ({ id, revision })),
  }
  return {
    input,
    review: { id: review.id, sandbox: guidance.name, environment: scope.environment },
    check(value: unknown) {
      confirmed = isDeepStrictEqual(consent.safeParse(value).data, expected)
      if (!confirmed) groupingRefused()
    },
    async send(
      connection: StudioConnection,
      observer: StudioMcpObserver,
      latest: Guidance,
      refresh: () => Plan,
      signal: AbortSignal,
    ) {
      if (!confirmed || !isDeepStrictEqual(guidance, latest)) groupingRefused()
      confirmed = false
      let reserved = false
      let agentId: string | undefined
      try {
        const result = await connection.runExclusive(async () => {
          const status = await connection.status(signal)
          if (
            !status.ready ||
            !status.signedIn ||
            status.signInKey !== account ||
            status.environment?.id.toLowerCase() !== scope.environment ||
            status.environment.name !== guidance.name ||
            status.environment.type?.toLowerCase() !== 'sandbox' ||
            status.environment.canAuthor === false
          )
            groupingRefused()
          return connection.callOnlineTool(
            'manage_processes',
            { action: 'create', parameters: structuredClone(preview.draft), ...guidance.mode },
            {
              timeoutMs: 90000,
              signal,
              beforeSend: () => {
                signal.throwIfAborted()
                const current = refresh()
                if (!isDeepStrictEqual(current.preview, preview)) groupingRefused()
                review.reserve({ id: review.id, confirmed: true }, account, current.scope)
                reserved = true
              },
            },
          )
        }, signal)
        const envelope = unwrapMcpEnvelope(result.json)
        const parsed = z
          .object({ agentId: z.uuid(), environmentId: z.uuid().optional() })
          .safeParse(envelope.payload)
        if (
          !parsed.success ||
          (parsed.data.environmentId && parsed.data.environmentId.toLowerCase() !== scope.environment)
        )
          groupingRefused()
        agentId = parsed.data.agentId.toLowerCase()
        if (result.isError || envelope.failed) groupingRefused()
        const saved = await observer.readProcessDefinition(scope.environment, agentId, account, signal)
        signal.throwIfAborted()
        for (const agent of preview.agents ?? []) {
          const checked = await observer.readAgentReference(scope.environment,agent.agentId,account,signal)
          if (checked.fingerprint !== agent.fingerprint) groupingRefused()
        }
        signal.throwIfAborted()
        const current = refresh()
        const readback = { ...saved, agentId }
        const pending = recoverGrouping(store, current.scope, account, readback)
        if (!pending || !('challenge' in pending) || !pending.challenge) groupingRefused()
        recoverGrouping(store, current.scope, account, readback, pending.challenge)
        return { verified: true, agentId }
      } catch (error) {
        if (!reserved) throw error
        return { verified: false, ...(agentId ? { agentId } : {}) }
      }
    },
  }
}
