import { baselineTarget } from '../src/domain/workflow-baseline.js'
import { starterKeys } from '../src/domain/industry-starters.js'
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { z } from 'zod'
import { join } from 'node:path'
import { APP_DIRECTORY } from './paths.js'
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express'
import type { Blueprint, BootstrapData, ProofEvidence, RecoveryScenario } from '../src/domain/contracts.js'
import { parseCatalogWorkbook } from './catalog.js'
import { createConfiguration, type ServerConfiguration } from './config.js'
import { DocumentExtractError, extractDocumentText } from './document-extract.js'
import { ApiError, safeError } from './errors.js'
import { BrowserNativeGenerator, type BlueprintGenerator } from './generator.js'
import { GenerationWorker, type DomainValidator } from './jobs.js'
import { loadExcelJs } from './spreadsheet.js'
import { buildReference, connectorSetup } from './desktop-build.js'
import { invoiceFinanceGap } from '../src/domain/invoice-readiness.js'
import { buildProgress } from './build-progress.js'
import { financeMapping } from './finance-mapping.js'
import { registration } from '../src/domain/erp-mcp.js'
import { financeRequest } from '../src/domain/core-finance-starter.js'
import { isDeepStrictEqual } from 'node:util'
import { desktopVault } from './finance-vault.js'
import { creationEnabled, erpSession, readRegistration, signIn } from './erp-mcp.js'
import { ledgerSelection } from '../src/domain/ledger-check.js'
import { runSetupCheck, type SetupCheckReport } from './setup-check.js'
import { BlueprintStore, ProcessCatalogError } from './store.js'
import { BrowserStudioAuthor, type StudioAuthor } from './studio-author.js'
import { registerStudioConnectionRoutes } from './studio-connection-routes.js'
import { PacProvisioner } from './provisioning/pac-provisioner.js'
import type { EnvironmentProvisioner } from './provisioning/provisioner.js'
import { ProvisioningService } from './provisioning/service.js'
import { registerProvisioningRoutes } from './provisioning-routes.js'
import { studioDraftReconcileRequestSchema } from '../src/domain/studio-draft.js'
import type { EnvironmentModelList } from '../src/domain/environment-models.js'
import { studioDraftEnqueueRequestSchema, StudioDraftPreflightError, StudioDraftWorker, type StudioAccessEvidence } from './studio-jobs.js'
import { BRIDGE_SERVER_NAME, createBridgeTransport, SUPPORTED_BRIDGE_VERSIONS } from './studio-mcp/bridge.js'
import { AGENT_HOST_CONSENT_DISCLOSURE, AgentHostBlueprintGenerator } from './agent-host/blueprint-generator.js'
import { AgentHostConnection } from './agent-host/connection.js'
import { parseCredentialSource, readCredential, type GitHubCredential } from './agent-host/credential.js'
import { formatHostGenerationDiagnostic, HostGenerationError, HOST_ERROR_KINDS } from './agent-host/generation-diagnostic.js'
import { classifyHosts, pickHost, readRegistry } from './agent-host/registry.js'
import { handleComposerMcpMessage } from './composer-mcp/server.js'
import { StudioConnection, signInKey } from './studio-mcp/connection.js'
import { loadLatestSnapshot, type ContractSnapshot } from './studio-mcp/contract.js'
import { registerMicrosoftCatalog } from './microsoft-catalog.js'
import { ApprovalDrafts } from './studio-mcp/approval-drafts.js'
import { registerGuide, pilotGrants } from './studio-mcp/guided.js'
import { approvedTestExecutionGrants, BRIDGE_TOOLS, approvedPublishGrants, processAgentOutline, reviewedProcessDraft } from './studio-mcp/policy.js'
import type { StudioPublisherOptions } from './studio-mcp/publish.js'
import { StudioMcpSession } from './studio-mcp/session.js'
import { blueprintSchema, catalogUploadSchema, documentExtractUploadSchema, generationRequestSchema, hasUnsafeNarrative, identifierSchema, MAX_CATALOG_BYTES, MAX_CATALOG_JSON_BYTES, MAX_DOCUMENT_EXTRACT_BYTES, MAX_DOCUMENT_EXTRACT_JSON_BYTES, MAX_JSON_BYTES, proofEvidenceListSchema } from './validation.js'
import { checkInvoiceOutcomes, inspectionRequest } from './invoice-verification.js'
import { loadOidcAuthenticatorFromEnv } from './oidc-auth.js'
import { handleWorkspaceError, registerIntakeRoutes, registerWorkspaceRoutes, type WorkspaceTestDependencies } from './workspace-routes.js'

interface TestOnlyDependencies {
  prerequisiteSession?: (select: Parameters<typeof erpSession>[0], load: Parameters<typeof erpSession>[1],
    shutdown: AbortSignal) => ReturnType<typeof erpSession>
  generator?: BlueprintGenerator
  studioAuthor?: StudioAuthor
  studioAccess?: () => StudioAccessEvidence
  studioConnection?: StudioConnection
  rehearsalConnection?: () => StudioConnection
  provisioner?: EnvironmentProvisioner
  studioContractBaseline?: () => Promise<ContractSnapshot | undefined>
  studioPublisherOptions?: StudioPublisherOptions
  openAgentHostConnection?: () => Promise<AgentHostConnection>
  /** Receives the line that the server writes for a failed Copilot-hosted generation, which goes to the terminal otherwise. */
  agentHostLog?: (line: string) => void
  setupCheck?: () => Promise<SetupCheckReport>
  deadlineMs?: number
  cleanupMs?: number
  workspace?: WorkspaceTestDependencies
}

export interface DomainServices {
  getSeedBlueprints(): Blueprint[]
  seedScenario: RecoveryScenario
  blueprintJsonSchema: unknown
  validateBlueprint: DomainValidator
}

export interface AppOptions {
  dataDirectory?: string
  env?: NodeJS.ProcessEnv
  TEST_ONLY?: TestOnlyDependencies
}

export interface AppRuntime {
  app: Express
  configuration: ServerConfiguration
  waitForIdle(): Promise<void>
  close(): Promise<void>
}

async function catalogColumnMappings(buffer: Buffer, sheetName: string) {
  const aliases: Record<string, string[]> = {
    id: ['process sequence id', 'process sequence id ms bpc', 'business process sequence id', 'id'],
    parentId: ['parent id', 'parent process sequence id'],
    title: ['title', 'name', 'business process name'],
    level: ['level'],
    workItemType: ['work item type'],
    products: ['products', 'products ms bpc'],
    status: ['catalog status', 'catalog status ms bpc'],
    referenceUrls: ['microsoft references', 'microsoft references ms bpc'],
  }
  const Excel = await loadExcelJs()
  const workbook = new Excel.Workbook()
  await workbook.xlsx.load(Uint8Array.from(buffer).buffer, { ignoreNodes: ['mergeCells', 'conditionalFormatting', 'dataValidations', 'drawing', 'picture', 'extLst'] })
  const mappings: { field: string; column: string; header: string }[] = []
  workbook.getWorksheet(sheetName)!.getRow(1).eachCell(cell => {
    const value = cell.value !== null && typeof cell.value === 'object' && 'hyperlink' in cell.value ? cell.value.text : cell.value
    const header = typeof value === 'string' ? value.trim() : value !== null && typeof value === 'object' && 'richText' in value ? value.richText.map(part => part.text).join('').trim() : ''
    const normalized = header.replace(/\s+/g, ' ').toLowerCase()
    const field = Object.keys(aliases).find(key => aliases[key].includes(normalized))
    if (field) mappings.push({ field, column: cell.address.replace(/\d+$/, ''), header })
  })
  if (!mappings.some(mapping => mapping.field === 'title')) workbook.getWorksheet(sheetName)!.getRow(1).eachCell(cell => {
    const header = cell.text.trim().replace(/\s+/g, ' ')
    const numbered = /^title ([1-7])$/i.exec(header)
    if (numbered) mappings.push({ field: `title${numbered[1]}`, column: cell.address.replace(/\d+$/, ''), header })
  })
  return mappings.some(mapping => mapping.field === 'id' && mapping.header.replace(/\s+/g, ' ').toLowerCase() === 'process sequence id ms bpc')
    ? mappings.filter(mapping => !(mapping.field === 'id' && mapping.header.replace(/\s+/g, ' ').toLowerCase() === 'id')) : mappings
}

function readNativeEvidence(dataDirectory: string): ProofEvidence[] {
  const maximumBytes = 256 * 1024
  let descriptor: number | undefined
  try {
    descriptor = openSync(join(dataDirectory, 'native-evidence.json'), 'r')
    const info = fstatSync(descriptor)
    if (!info.isFile() || info.size > maximumBytes) return []
    const buffer = Buffer.alloc(maximumBytes + 1)
    const bytesRead = readSync(descriptor, buffer, 0, buffer.length, 0)
    if (bytesRead > maximumBytes) return []
    const result = proofEvidenceListSchema.safeParse(JSON.parse(buffer.toString('utf8', 0, bytesRead)))
    return result.success ? result.data : []
  } catch {
    return []
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
  }
}

const OIDC_GOVERNANCE_PATH = /^\/api\/(?:governance\/|processes\/[^/]+\/(?:governance|reviews|actions)(?:\/|$))/

function localBoundary(configuration: ServerConfiguration, oidcConfigured: boolean): RequestHandler {
  return (request, response, next) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
    const hostCount = request.rawHeaders.filter((value, index) => index % 2 === 0 && value.toLowerCase() === 'host').length
    const remote = request.socket.remoteAddress
    if (hostCount !== 1 || !configuration.allowedHosts.has(request.headers.host ?? '')
      || !remote || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) {
      next(new ApiError('HOST_REJECTED'))
      return
    }
    const authCount = request.rawHeaders.filter((value, index) => index % 2 === 0 && value.toLowerCase() === 'authorization').length
    const allowsBearerHere = oidcConfigured && OIDC_GOVERNANCE_PATH.test(request.path) && authCount <= 1
    if (request.headers['x-api-key'] || (request.headers.authorization && !allowsBearerHere) || authCount > 1) {
      next(new ApiError('AUTH_HEADER_REJECTED'))
      return
    }
    const origin = request.headers.origin
    if ((origin !== undefined && !configuration.allowedOrigins.has(origin))
      || (!origin && request.headers['sec-fetch-site'] === 'cross-site')) {
      next(new ApiError('ORIGIN_REJECTED'))
      return
    }
    response.vary('Origin')
    if (origin) response.setHeader('Access-Control-Allow-Origin', origin)
    if (request.method === 'OPTIONS') {
      const method = request.headers['access-control-request-method']
      const requestedHeaders = String(request.headers['access-control-request-headers'] ?? '').toLowerCase().split(',').map((header) => header.trim()).filter(Boolean)
      const allowedRequestHeaders = oidcConfigured && OIDC_GOVERNANCE_PATH.test(request.path)
        ? new Set(['content-type', 'authorization'])
        : new Set(['content-type'])
      if (!origin || !['GET', 'POST'].includes(String(method)) || requestedHeaders.some((header) => !allowedRequestHeaders.has(header))) {
        next(new ApiError('ORIGIN_REJECTED'))
        return
      }
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      response.setHeader('Access-Control-Allow-Headers', oidcConfigured && OIDC_GOVERNANCE_PATH.test(request.path) ? 'Content-Type, Authorization' : 'Content-Type')
      response.setHeader('Access-Control-Max-Age', '600')
      response.status(204).end()
      return
    }
    if (!['GET', 'HEAD', 'POST'].includes(request.method)) {
      next(new ApiError('METHOD_REJECTED'))
      return
    }
    if (request.method === 'POST' && (!request.is('application/json') || !['', 'identity'].includes(String(request.headers['content-encoding'] ?? '')))) {
      next(new ApiError('CONTENT_TYPE_REQUIRED'))
      return
    }
    next()
  }
}

export function createApp(domain: DomainServices, options: AppOptions = {}): AppRuntime {
  if (options.TEST_ONLY && process.env.NODE_ENV !== 'test') throw new Error('TEST_ONLY generator injection is allowed only under NODE_ENV=test.')
  const { blueprintJsonSchema, getSeedBlueprints, seedScenario, validateBlueprint } = domain
  const configuration = createConfiguration(options.env, options.dataDirectory)
  const seeds = getSeedBlueprints()
  if (seeds.some((blueprint) => !blueprintSchema.safeParse(blueprint).success || !validateBlueprint(blueprint).valid)) {
    throw new ApiError('INTERNAL_ERROR')
  }
  const store = new BlueprintStore(configuration.dataDirectory, seeds)
  const generator = configuration.native
    ? options.TEST_ONLY?.generator ?? new BrowserNativeGenerator(configuration.native, blueprintJsonSchema)
    : undefined
  const worker = new GenerationWorker(store, generator, validateBlueprint, {
    deadlineMs: options.TEST_ONLY?.deadlineMs,
    cleanupMs: options.TEST_ONLY?.cleanupMs,
  })
  const environmentModelsByEnv = new Map<string, EnvironmentModelList>()
  const studioWorker = new StudioDraftWorker(
    store,
    configuration.native
      ? options.TEST_ONLY ? options.TEST_ONLY.studioAuthor : new BrowserStudioAuthor(configuration.native)
      : undefined,
    configuration.native,
    undefined,
    options.TEST_ONLY?.studioAccess,
    environmentId => environmentModelsByEnv.get(environmentId.toLowerCase()),
    configuration.capabilities.mode === 'native-mcp',
  )
  const oidcAuthenticator = loadOidcAuthenticatorFromEnv(options.env ?? process.env)
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', false)
  app.use(localBoundary(configuration, Boolean(oidcAuthenticator)))
  if ((options.env ?? process.env).PBC_DESKTOP === '1') {
    app.use(express.static(join(APP_DIRECTORY, 'dist'), {
      dotfiles: 'ignore', redirect: false, setHeaders(response) {
        response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:")
      },
    }))
  }
  app.post('/api/catalog', express.json({ limit: MAX_CATALOG_JSON_BYTES, strict: true, inflate: false }), async (request, response) => {
    const parsed = catalogUploadSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_CATALOG_UPLOAD')
    const { workbookBase64 } = parsed.data
    if (workbookBase64.length > Math.ceil(MAX_CATALOG_BYTES / 3) * 4) throw new ApiError('CATALOG_TOO_LARGE')
    const workbook = Buffer.from(workbookBase64, 'base64')
    if (!workbook.length || workbook.toString('base64') !== workbookBase64) throw new ApiError('INVALID_CATALOG_UPLOAD')
    if (workbook.length > MAX_CATALOG_BYTES) throw new ApiError('CATALOG_TOO_LARGE')
    const filename = parsed.data.filename.replace(/\\/g, '/').split('/').at(-1)!
      // oxlint-disable-next-line no-control-regex -- strips control and bidirectional override characters from a name that is echoed back
      .replace(/[<>:"|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_')
    try {
      const catalog = await parseCatalogWorkbook(workbook)
      const mappedColumns = await catalogColumnMappings(workbook, catalog.sheetName)
      response.json({ ...catalog, filename, mappedColumns })
    } catch (error) {
      const safe = new ApiError('CATALOG_PARSE_FAILED')
      const detail = error instanceof Error && error.message.startsWith('Catalog ')
        // oxlint-disable-next-line no-control-regex -- this text is echoed to the client, so control characters are replaced first
        ? error.message.replace('Set sheetName/headerRow/columns explicitly.', 'Keep one matching catalog worksheet with recognized ID and Title headers in row 1; rename ambiguous columns.').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 1200)
        : safe.message
      response.status(safe.status).json({ error: detail, code: safe.code })
    }
  })
  app.post('/api/documents/extract', express.json({ limit: MAX_DOCUMENT_EXTRACT_JSON_BYTES, strict: true, inflate: false }), async (request, response) => {
    const parsed = documentExtractUploadSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_DOCUMENT_UPLOAD')
    const { contentBase64 } = parsed.data
    if (contentBase64.length > Math.ceil(MAX_DOCUMENT_EXTRACT_BYTES / 3) * 4) throw new ApiError('DOCUMENT_TOO_LARGE')
    const binary = Buffer.from(contentBase64, 'base64')
    if (!binary.length || binary.toString('base64') !== contentBase64) throw new ApiError('INVALID_DOCUMENT_UPLOAD')
    if (binary.length > MAX_DOCUMENT_EXTRACT_BYTES) throw new ApiError('DOCUMENT_TOO_LARGE')
    const filename = parsed.data.filename.replace(/\\/g, '/').split('/').at(-1)!
      // oxlint-disable-next-line no-control-regex -- strips control and bidirectional override characters from a name that is echoed back
      .replace(/[<>:"|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_')
    try {
      const extracted = await extractDocumentText(filename, binary)
      response.json({ filename, ...extracted })
    } catch (error) {
      if (error instanceof DocumentExtractError) {
        const code = error.status === 413 ? 'DOCUMENT_TOO_LARGE' : 'DOCUMENT_EXTRACT_FAILED'
        // oxlint-disable-next-line no-control-regex -- strips control characters before echoing message
        const detail = error.message.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 1200)
        response.status(error.status).json({ error: detail, code })
        return
      }
      const safe = new ApiError('DOCUMENT_EXTRACT_FAILED')
      response.status(safe.status).json({ error: safe.message, code: safe.code })
    }
  })
  registerIntakeRoutes(app, store)
  app.use(express.json({ limit: MAX_JSON_BYTES, strict: true, inflate: false }))
  registerMicrosoftCatalog(app, store, configuration.dataDirectory)
  registerWorkspaceRoutes(app, store, options.TEST_ONLY?.workspace, studioWorker, oidcAuthenticator)
  // The bridge starts lazily on the first request, so selecting this transport spawns nothing at startup.
  const guided = (options.env ?? process.env).PBC_GUIDED_SANDBOX === '1'
  const studioConnection = configuration.mcp
    ? options.TEST_ONLY?.studioConnection ?? new StudioConnection({
      allowedEnvironmentTypes: configuration.mcp.allowedEnvironmentTypes,
      openSession: () => StudioMcpSession.open({
        transport: createBridgeTransport(), grants: [...(guided ? pilotGrants : approvedPublishGrants), processAgentOutline, reviewedProcessDraft],
        expectServer: { name: BRIDGE_SERVER_NAME, versions: SUPPORTED_BRIDGE_VERSIONS },
      }),
    })
    : undefined
  const approvalDrafts = guided && studioConnection ? new ApprovalDrafts(join(configuration.dataDirectory, 'approval-drafts'),store,studioConnection,{
    baseline:options.TEST_ONLY?.studioContractBaseline ?? (()=>loadLatestSnapshot(join(configuration.dataDirectory,'studio-contract'))),
    open:options.TEST_ONLY?.rehearsalConnection ?? (() => {
      if (options.TEST_ONLY) throw Error('Missing test bridge')
      return new StudioConnection({
        allowedEnvironmentTypes:['sandbox'],
        openSession:()=>StudioMcpSession.open({
          transport:createBridgeTransport(),
          grants:[...approvedTestExecutionGrants.filter(g=>!('sideEffect' in g) || g.sideEffect!=='authoring-write'),{tool:BRIDGE_TOOLS.clearReadCache,sideEffect:'session'}],
          expectServer:{name:BRIDGE_SERVER_NAME,versions:SUPPORTED_BRIDGE_VERSIONS},
        }),
      })
    }),
  }) : undefined
  const drainGuide = registerGuide(app, store, guided ? studioConnection : undefined, options.TEST_ONLY?.studioContractBaseline
    ?? (() => loadLatestSnapshot(join(configuration.dataDirectory, 'studio-contract'))), configuration.dataDirectory)
  if (studioConnection) {
    const contractDirectory = join(configuration.dataDirectory, 'studio-contract')
    const loadContractBaseline = options.TEST_ONLY?.studioContractBaseline
      ?? (() => loadLatestSnapshot(contractDirectory))
    registerStudioConnectionRoutes(app, studioConnection, store, loadContractBaseline, {
      contractDirectory, approvalDrafts,
      getEnvironmentModels: environmentId => environmentModelsByEnv.get(environmentId.toLowerCase()),
      onEnvironmentModelsObserved: list => {
        environmentModelsByEnv.set(list.environmentId.toLowerCase(), list)
      },
      onDisconnected: () => {
        environmentModelsByEnv.clear()
      },
      ...(options.TEST_ONLY?.studioPublisherOptions ? { publisher: options.TEST_ONLY.studioPublisherOptions } : {}),
    })
    if (configuration.mcp) {
      registerProvisioningRoutes(app, new ProvisioningService({
        provider: options.TEST_ONLY?.provisioner ?? new PacProvisioner(configuration.mcp.pacCommand ? { command: configuration.mcp.pacCommand } : {}),
        store,
        allowedTypes: configuration.mcp.provisioningTypes,
        composerIdentity: async signal => {
          const identity = await studioConnection.identity(signal)
          return { ...identity, signInKey: signInKey(identity) }
        },
        listEnvironments: (query, signal) => studioConnection.listEnvironmentsAs(query, signal),
      }))
    }
  }

  const capabilities = (): BootstrapData['capabilities'] => ({
    ...configuration.capabilities,
    generatorReady: worker.available,
    ...(!worker.available && configuration.native ? { message: new ApiError('WORKER_UNAVAILABLE').message } : {}),
  })

  // Read the installed release once, without probing any connections or workspace data.
  const packaged = (options.env ?? process.env).PBC_DESKTOP === '1'
  const build = packaged ? buildReference() : undefined
  app.get('/api/build-reference', (_request,response) => {
    response.json({packaged, build:build ?? null})
  })

  app.get('/api/health', (_request, response) => {
    response.json({ status: 'ok', generatorReady: worker.available })
  })

  // Propose-only Composer MCP server over loopback HTTP (inherits localBoundary Host/Origin/Content-Type checks, #50).
  app.post('/api/mcp', express.json({ limit: MAX_JSON_BYTES, strict: true, inflate: false }), (request, response) => {
    const reply = handleComposerMcpMessage(store, request.body)
    if (!reply) {
      response.status(204).end()
      return
    }
    response.json(reply)
  })

  app.get('/api/mcp/proposals', (request, response) => {
    const rawStatus = request.query.status
    const status = rawStatus === undefined
      ? undefined
      : rawStatus === 'pending' || rawStatus === 'applied' || rawStatus === 'rejected'
        ? rawStatus
        : null
    if (status === null) throw new ApiError('INVALID_REQUEST')
    response.json({ proposals: store.listMcpProposals(status) })
  })

  app.post('/api/mcp/proposals/:id/decide', express.json({ limit: 8_192, strict: true, inflate: false }), (request, response) => {
    const id = identifierSchema.safeParse(request.params.id)
    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body)
      ? request.body as Record<string, unknown>
      : undefined
    const decision = body?.decision === 'apply' || body?.decision === 'reject' ? body.decision : undefined
    const note = body?.note === undefined ? undefined : typeof body.note === 'string' ? body.note : null
    if (!id.success || !decision || note === null) throw new ApiError('INVALID_REQUEST')
    response.json(store.decideMcpProposal(id.data, decision, note))
  })

  const agentHostWorkspaceId = configuration.dataDirectory
  const openDefaultAgentHost = async (): Promise<AgentHostConnection> => {
    if (options.TEST_ONLY?.openAgentHostConnection) return options.TEST_ONLY.openAgentHostConnection()
    const snapshot = await readRegistry()
    const chosen = pickHost(classifyHosts(snapshot.entries))
    if (!chosen) throw new ApiError('AGENT_HOST_NOT_FOUND')
    return AgentHostConnection.open(chosen.entry)
  }

  app.get('/api/agent-host/status', async (_request, response, next) => {
    try {
      const consent = store.getAgentHostConsent(agentHostWorkspaceId)
      let available = Boolean(options.TEST_ONLY?.openAgentHostConnection)
      if (!available) {
        const snapshot = await readRegistry()
        available = Boolean(pickHost(classifyHosts(snapshot.entries)))
      }
      response.json({
        available,
        consentDisclosure: AGENT_HOST_CONSENT_DISCLOSURE,
        consent: consent ?? {
          workspaceId: agentHostWorkspaceId,
          accepted: false,
          acknowledgedDisclosure: false,
          updatedAt: null,
        },
      })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/agent-host/consent', express.json({ limit: 8_192, strict: true, inflate: false }), (request, response) => {
    const body = request.body as Record<string, unknown> | undefined
    if (!body || typeof body.accepted !== 'boolean' || typeof body.acknowledgedDisclosure !== 'boolean' || (body.accepted && body.disclosureVersion!==2)) {
      throw new ApiError('INVALID_REQUEST')
    }
    const saved = store.setAgentHostConsent(agentHostWorkspaceId, body.accepted, body.acknowledgedDisclosure)
    response.json({ consent: saved, consentDisclosure: AGENT_HOST_CONSENT_DISCLOSURE })
  })

  let agentHostGenerationInFlight = false
  let appClosing = false
  let activeAgentHostController: AbortController | undefined
  let activeAgentHostOperation: Promise<void> = Promise.resolve()

  app.post('/api/agent-host/generate', express.json({ limit: MAX_JSON_BYTES, strict: true, inflate: false }), async (request, response, next) => {
    request.socket.setTimeout(180_000)
    if (appClosing) {
      next(new ApiError('WORKER_UNAVAILABLE'))
      return
    }
    if (agentHostGenerationInFlight) {
      next(new ApiError('NATIVE_BUSY'))
      return
    }
    const abortController = new AbortController()
    const onClose = () => { if (!response.writableEnded) abortController.abort() }
    response.on('close', onClose)
    agentHostGenerationInFlight = true
    activeAgentHostController = abortController
    let finishOperation!: () => void
    activeAgentHostOperation = new Promise<void>(resolve => { finishOperation = resolve })
    try {
      const rawBody = request.body && typeof request.body === 'object' && !Array.isArray(request.body)
        ? request.body as Record<string, unknown>
        : undefined
      if (!rawBody) throw new ApiError('INVALID_REQUEST')
      const { credentialSource: rawCredSource, ...rawRequest } = rawBody
      const parsed = generationRequestSchema.safeParse(rawRequest)
      if (!parsed.success) throw new ApiError('INVALID_REQUEST')

      // Check per-workspace consent BEFORE reading any credential or touching the host.
      const currentConsent = store.getAgentHostConsent(agentHostWorkspaceId)
      if (!currentConsent || !currentConsent.accepted || !currentConsent.acknowledgedDisclosure) {
        throw new ApiError('AGENT_HOST_CONSENT_REQUIRED')
      }

      let credential: GitHubCredential | undefined
      if (rawCredSource !== undefined && rawCredSource !== '') {
        if (typeof rawCredSource !== 'string') throw new ApiError('AGENT_HOST_CREDENTIAL_SOURCE_INVALID')
        const parsedSource = parseCredentialSource(rawCredSource)
        credential = await readCredential(parsedSource, { env: options.env ?? process.env })
      }

      const generator = new AgentHostBlueprintGenerator({
        openConnection: openDefaultAgentHost,
        getConsent: () => store.getAgentHostConsent(agentHostWorkspaceId),
        onCorrection:()=>{if(!response.headersSent)response.setHeader('X-Composer-Correction','1')},
        credential,
        onFailure: diagnostic => (options.TEST_ONLY?.agentHostLog ?? console.warn)(formatHostGenerationDiagnostic(diagnostic)),
      })
      const blueprint = await generator.generate(parsed.data, { signal: abortController.signal, onStage: () => undefined })
      if (appClosing || abortController.signal.aborted) {
        throw new ApiError('AGENT_HOST_TIMEOUT')
      }
      const saved = store.saveHostGeneratedBlueprint(blueprint)
      response.status(201).json({ blueprint: saved })
    } catch (error) {
      if (request.get('X-Composer-Evaluation') === '1' && !response.headersSent
        && error instanceof HostGenerationError && error.code === 'AGENT_HOST_TURN_FAILED'
        && error.hostKind && HOST_ERROR_KINDS.includes(error.hostKind)) {
        response.setHeader('X-Composer-Host-Kind', error.hostKind)
      }
      next(error)
    } finally {
      agentHostGenerationInFlight = false
      if (activeAgentHostController === abortController) activeAgentHostController = undefined
      response.off('close', onClose)
      finishOperation()
    }
  })

  const financeShutdown = new AbortController()
  const selectFinance: Parameters<typeof erpSession>[0] = (id,after)=>ledgerSelection(store.companyDesign(id),after)
  const loadMapping = ()=>readRegistration(configuration.dataDirectory)
  const vault=packaged && !oidcAuthenticator && !options.TEST_ONLY ? desktopVault() : undefined
  const financeLogin:typeof signIn=async(target,show,signal)=>{
    const saved=vault?.open(target)
    if(!saved)return signIn(target,show,signal)
    const valid=()=>saved.valid() && isDeepStrictEqual(loadMapping(),target)
    return signIn(target,show,signal,{...saved,valid})
  }
  const financeCheck = options.TEST_ONLY?.prerequisiteSession
    ? options.TEST_ONLY.prerequisiteSession(selectFinance,loadMapping,financeShutdown.signal)
    : erpSession(selectFinance,loadMapping,financeLogin,undefined,financeShutdown.signal,{
    save:receipt=>store.recordDirectFinance(receipt),
    latest:(scope,target)=>store.latestDirectFinance(scope,target),
    eligibleInvoice:(scope,target)=>{
      const view=store.companyDesign(scope.id)
      const draft=view.history[0]?.draft
      if(draft?.core?.mode!=='New company' || !draft.financeAreas?.includes('Source to pay'))return false
      const progress=buildProgress(view,store,()=>target)
      return progress?.status==='ready' && !invoiceFinanceGap(progress,Date.now())
    },
  },undefined,{
    ledger:{
      previous:(scope,target)=>store.creationAttempt(scope,target,true),
      inspected:(scope,target,observation)=>store.recordLedgerInspection(scope,target,observation),
      save:entry=>store.saveCreationAttempt(entry,true),
      enabled:(scope,target,user)=>creationEnabled(configuration.dataDirectory,scope,target,user,true),
    },
    profile:scope=>store.creationProfile(scope),
    previous:(scope,target)=>store.creationAttempt(scope,target),
    save:entry=>store.saveCreationAttempt(entry),
    enabled:(scope,target,user)=>creationEnabled(configuration.dataDirectory,scope,target,user),
  })
  const mappingOrigin:RequestHandler=(req,res,next)=>{
    res.setHeader('Cache-Control','no-store')
    if(!req.headers.origin || !configuration.allowedOrigins.has(req.headers.origin) || !req.is('application/json') ||
      req.headers.origin!=='http://'+req.headers.host || !['127.0.0.1:'+configuration.port,'localhost:'+configuration.port].includes(req.headers.host ?? '')){
      res.status(403).json({state:'blocked'})
      return
    }
    next()
  }
  app.post('/api/company-blueprints/core-finance/mapped',mappingOrigin,(req,res)=>{
    if(!packaged || oidcAuthenticator)return res.status(403).json({state:'desktop'})
    const {target,company}=z.strictObject({target:registration,company:financeRequest}).parse(req.body)
    const current=financeMapping(configuration.dataDirectory,{action:'inspect'})
    if(current.state!=='configured' || !isDeepStrictEqual(current.target,target)){
      return res.status(409).json({code:'TARGET_CHANGED',message:'Review the saved sandbox again.'})
    }
    if(company.entity===target.companyId.toUpperCase()){
      return res.status(409).json({code:'LOOKUP_COMPANY',message:'Choose a new legal entity code.'})
    }
    res.json(store.startFinanceCompany(company,current.target.environment.toLowerCase()))
  })
  app.post('/api/finance/mapping',mappingOrigin,(req,res)=>{
    if(!packaged || oidcAuthenticator)return res.json({state:'desktop'})
    res.json(financeMapping(configuration.dataDirectory,req.body))
  })
  app.post('/api/finance/sign-in',mappingOrigin,(req,res)=>{
    if(!vault)return res.json({state:'unavailable'})
    try{
      const {action}=z.strictObject({action:z.enum(['status','enable','forget'])}).parse(req.body)
      if(action==='forget'){
        vault.forget()
        return res.json({state:'off'})
      }
      const target=loadMapping()
      if(!vault.matches(target))return res.json({state:'unavailable'})
      if(action==='enable')vault.enable(target)
      const status=vault.status()
      return res.json({state:!status?'off':status.saved?'remembered':'enabled'})
    }catch{return res.json({state:'blocked'})}
  })
  app.post('/api/erp-mcp',async (req,res)=>{
    res.setHeader('Cache-Control','no-store')
    if (!req.headers.origin || !configuration.allowedOrigins.has(req.headers.origin) || !req.is('application/json')) {
      res.sendStatus(403)
      return
    }
    // Allow the client to receive the result of a bounded review or submission,
    // including independent readback. Do not extend the underlying grant.
    if (['prerequisites', 'invoiceRecords', 'invoiceCollisions', 'inspect', 'inspectLedger',
      'compare', 'create', 'ledger'].includes(req.body?.action)) {
      req.socket.setTimeout(120_000)
    }
    res.json(await financeCheck(req.body))
  })

  app.get('/api/setup-check', async (_request, response, next) => {
    try {
      const report = options.TEST_ONLY?.setupCheck
        ? await options.TEST_ONLY.setupCheck()
        : await runSetupCheck({ mode: 'api', env: options.env ?? process.env, port: configuration.port })
      response.json(report)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/bootstrap', (_request, response) => {
    const data: BootstrapData = {
      blueprints: store.listBlueprints(),
      origins: store.blueprintOrigins(),
      scenario: seedScenario,
      nativeEvidence: readNativeEvidence(configuration.dataDirectory),
      capabilities: capabilities(),
    }
    response.json(data)
  })

  app.post('/api/company-changes/:id/impact-receipt',async(req,res)=>{
    res.set('Cache-Control','no-store')
    res.json(await store.checkOperatingReceipt(req.params.id,req.body))
  })
  app.post('/api/company-changes/:id/impact-peers',(req,res)=>
    res.set('Cache-Control','no-store').json(store.operatingPeers(req.params.id,req.body)))
  app.post('/api/company-changes/:id/impact-spending/read',(req,res)=>
    res.set('Cache-Control','no-store').json(store.operatingSpending(req.params.id,req.body)))
  app.post('/api/company-changes/:id/impact-spending',(req,res)=>
    res.set('Cache-Control','no-store').json(store.saveOperatingSpending(req.params.id,req.body)))
  app.get('/api/company-changes/:id/performance-plans',(req,res)=>{
    const query=z.strictObject({process:z.string().min(1).max(1500),cutoff:z.iso.date()}).safeParse(req.query)
    if(!query.success || query.data.cutoff>new Date().toISOString().slice(0,10))
      return res.status(400).json({message:'Choose a process and reporting cutoff.'})
    res.set('Cache-Control','no-store').json(store.performancePlans(req.params.id,query.data.process,query.data.cutoff))
  })
  app.post('/api/company-changes/:id/performance-plans',(req,res)=>
    res.set('Cache-Control','no-store').json(store.savePerformancePlan(req.params.id,req.body)))
  app.get('/api/company-changes/:id/impact',(req,res)=>{
    const query=z.strictObject({process:z.string().min(1).max(1500),cutoff:z.iso.date()}).safeParse(req.query)
    if(!query.success || query.data.cutoff>new Date().toISOString().slice(0,10))
      return res.status(400).json({message:'Choose a process and reporting cutoff.'})
    res.set('Cache-Control','no-store').json(store.operatingImpacts(req.params.id,query.data.process,query.data.cutoff))
  })
  app.post('/api/company-changes/:id/impact',(req,res)=>
    res.set('Cache-Control','no-store').json(store.saveOperatingImpact(req.params.id,req.body)))
  app.post('/api/company-changes/:id/reported-design',(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.json(store.reportedDesign(req.params.id,req.body))
  })
  app.post('/api/company-changes/:id/invoice-rule',(req,res)=>
    res.set('Cache-Control','no-store').json(store.exportInvoiceRule(req.params.id,req.body)))
  app.post('/api/company-changes/:id/manual', (req,res)=>res.json(store.confirmManualWork(req.params.id,req.body)))
  app.get('/api/company-changes/:id',(req,res)=>res.json(store.companyChanges(req.params.id)))
  app.post('/api/company-changes/:id',(req,res)=>res.json(store.changeCompanyPlan(req.params.id,req.body)))
  app.get('/api/invoice-switch-failures/:company/:process',(req,res)=>{
    res.set('Cache-Control','no-store').json(store.invoiceSwitchFailures(req.params.company,req.params.process))
  })
  app.get('/api/invoice-switch-reports/:company/:process',(req,res)=>{
    res.set('Cache-Control','no-store').json(store.invoiceSwitchReports(req.params.company,req.params.process))
  })
  app.get('/api/invoice-trials/:company/:process',(req,res)=>{
    res.set('Cache-Control','no-store').json(store.invoiceTrials(req.params.company,req.params.process))
  })
  app.post('/api/company-invoice-samples',(req,res)=>{
    try { res.set('Cache-Control','no-store').json(store.companyExamples(req.body)) }
    catch { res.status(409).json({message:'Reopen Compare to review the company, process and sample pack.'}) }
  })
  app.post('/api/invoice-trials',(req,res)=>{
    try { res.status(201).json(store.saveInvoiceTrial(req.body)) }
    catch { res.status(409).json({message:'Review the current invoice design and trial history.'}) }
  })
  app.get('/api/setup-baselines/:company',(req,res)=>res.json(store.setupBaselines(req.params.company)))
  app.post('/api/setup-baselines',(req,res)=>res.json(store.recordSetupBaseline(req.body)))
  app.get('/api/setup-follow-ups/:company/:baseline',(req,res)=>res.json(
    store.setupFollowUps({...req.params,baseline:Number(req.params.baseline)})))
  app.post('/api/setup-follow-ups',(req,res)=>res.json(store.recordSetupFollowUp(req.body)))
  app.post('/api/company-design/reference-preview',(req,res)=>{
    res.set('Cache-Control','no-store')
    res.json(store.previewFinanceReferences(req.body))
  })
  app.get('/api/company-design/:id',(req,res)=>{
    const view=store.companyDesign(req.params.id)
    res.setHeader('Cache-Control','no-store')
    res.json({...view,ownerFlags:store.ownerFlags(view),invoiceChecks:store.invoiceChecks(view.current.company.id),buildProgress:buildProgress(view,store,()=>readRegistration(configuration.dataDirectory))})
  })
  app.post('/api/company-blueprints/core-finance',(req,res)=>res.json(store.startFinanceCompany(req.body)))
  app.post('/api/company-design/flag-clash',(req,res)=>res.json(store.flagClash(req.body)))
  app.post('/api/company-design/approval-cover',(req,res)=>res.json(store.reportApprovalCover(req.body)))
  app.post('/api/company-design/approval-role',(req,res)=>res.json(store.saveApprovalRole(req.body)))
  app.post('/api/company-design',(req,res)=>res.json(store.saveCompanyDesign(req.body)))
  app.get('/api/execution-choices/:id',(req,res)=>res.json(store.executionChoices(req.params.id,req.query.blueprint,req.query.cadence)))
  app.post('/api/execution-choices',(req,res)=>res.json(store.saveChoice(req.body)))
  app.get('/api/business-skills/:id/impact',(req,res)=>res.json(store.skillImpact(req.params.id)))
  app.get('/api/business-skills/:id',(req,res)=>res.json(store.skills(req.params.id)))
  app.post('/api/business-skills',(req,res)=>res.json(store.changeSkill(req.body)))
  app.post('/api/invoice-journal/:id/check', async (req,res) => {
    res.set('Cache-Control','no-store')
    const request = inspectionRequest.safeParse(req.body)
    const result = request.success && await checkInvoiceOutcomes(store.invoiceJournal(req.params.id),request.data)
    if (!result) { res.status(400).json({code:'INVALID_INVOICE_RECEIPT'}); return }
    if (request.success && request.data.review && result.results) {
      const { reference, cohort, review } = request.data
      const quality = store.compareInvoiceQuality(req.params.id, reference, cohort, review, result.results)
      res.json({ ...result, quality: quality ?? { pending: 'Reopen the company model and check the target, scope and operating revision.' } })
      return
    }
    res.json(result)
  })
  app.post('/api/invoice-journal/:id/review', (req, res) => res.json(store.reviewOutcome(req.params.id, req.body)))
  app.get('/api/enterprise-scope', (_req,res)=>res.set('Cache-Control','no-store').json(store.enterpriseScope()))
  app.post('/api/enterprise-direction', (req,res)=>res.json(store.saveEnterpriseDirection(req.body)))
  app.post('/api/home-groups', (req,res)=>res.json(store.changeHomeGroup(req.body)))
  app.get('/api/enterprise-invoice-reports', (req, res) => {
    const days = req.query.days
    res.set('Cache-Control', 'no-store').json(store.enterpriseInvoiceReports(days === '365' ? 365 : days === '90' ? 90 : 30, Date.now(),
      req.query.scope===undefined ? 'enterprise' : typeof req.query.scope==='string' ? req.query.scope : ''))
  })
  app.get('/api/invoice-journal/:id',(req,res)=>res.json(store.invoiceJournal(req.params.id)))
  app.post('/api/invoice-journal/:id',(req,res)=>res.json(store.recordFollowup(req.params.id,req.body)))
  app.post('/api/invoice-design', (req,res)=>res.json(store.reviewInvoiceDesign(req.body)))
  app.get('/api/step-maps/:id', (req,res) => {
    const query = z.strictObject({
      from:z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int()).optional(),
      to:z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int()).optional(),
    }).safeParse(req.query)
    if (!query.success) return res.status(400).json({message:'Choose saved revisions.'})
    res.json(store.stepMap(req.params.id,query.data.from,query.data.to))
  })
  app.post('/api/step-maps/:id',(req,res)=>res.json(store.saveStepMap(req.params.id,req.body)))
  app.get('/api/adoption-checks', (req,res) => {
    const source = z.string().min(1).max(160).safeParse(req.query.source)
    if (!source.success) return res.status(400).json({message:'Choose a shared process.'})
    res.set('Cache-Control','no-store').json(store.checkAdopters(source.data))
  })
  app.get('/api/group-coverage', (req,res) => {
    const date = z.iso.date().safeParse(req.query.date)
    if (!date.success) return res.status(400).json({ message:'Choose a valid operating date.' })
    res.set('Cache-Control','no-store').json(store.groupCoverage(date.data))
  })
  app.get('/api/company-changes/:id/studio-history', (req,res) => {
    const input=z.strictObject({process:z.string().min(1).max(1500),environment:z.guid(),workflow:z.guid()}).safeParse(req.query)
    if (!input.success) return res.status(400).json({message:'Choose a linked Studio workflow.'})
    const {process,environment,workflow}=input.data
    res.set('Cache-Control','no-store').json(store.studioHistory(req.params.id,process,environment,workflow))
  })
  app.get('/api/company-changes/:id/coverage', (req,res) => {
    const input = z.strictObject({date:z.iso.date(),process:z.string().min(1).max(1500)}).safeParse(req.query)
    if (!input.success) return res.status(400).json({message:'Select a process and operating date.'})
    const {date,process} = input.data
    const row = store.groupCoverage(date).rows.find(r=>r.company===req.params.id && r.id===process)
    if (!row) return res.status(404).json({message:'Select a current company process.'})
    res.set('Cache-Control','no-store').json({date,row})
  })
  app.get('/api/company-ownership/history',(req,res)=>{
    const query=z.strictObject({version:z.coerce.number().int().positive().optional()}).safeParse(req.query)
    if(!query.success) return res.status(400).json({message:'Choose a saved revision.'})
    res.set('Cache-Control','no-store').json(query.data.version
      ? store.enterpriseSnapshot(query.data.version) : store.enterpriseIndex())
  })
  app.get('/api/company-ownership', (req,res) => {
    const date = req.query.date
    if (date !== undefined && (typeof date !== 'string' || !z.iso.date().safeParse(date).success)) {
      res.status(400).json({ message: 'Choose a date.' })
      return
    }
    res.json(store.ownership(date))
  })
  app.post('/api/company-ownership', (req,res) => res.json(store.saveOwnership(req.body)))
  app.get('/api/process-handoffs/:company',(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.json(store.processHandoffs(req.params.company))
  })
  app.post('/api/process-handoffs/:company',(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.json(store.changeProcessHandoff(req.params.company,req.body))
  })
  app.get('/api/existing-assets',(_req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.json(store.existingAssets())
  })
  app.post('/api/existing-assets',(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.json(store.changeAsset(req.body))
  })
  app.get('/api/workflow-baselines/company/:id',(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.json(store.workflowMapIndex(req.params.id))
  })
  app.post('/api/workflow-baselines/history',(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.json(store.workflowBaselines(req.body))
  })
  app.post('/api/workflow-baselines/handoff',(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.json(store.reviewMapHandoff(req.body))
  })
  app.post('/api/workflow-baselines/forget',(req,res)=>{
    const input=z.strictObject({target:baselineTarget,latest:z.uuid(),revision:z.int().nonnegative().optional()}).safeParse(req.body)
    if(!input.success)throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    store.forgetWorkflowBaselines(input.data.target,input.data.latest,input.data.revision)
    res.json({removed:true})
  })
  app.get('/api/company-model/:id', (req,res) => res.set('Cache-Control','no-store').json(store.companyModel(req.params.id)))
  app.get('/api/company-model/:id/history/:version',(req,res)=>{
    const revision=z.coerce.number().int().positive().safeParse(req.params.version)
    if(!revision.success) return res.status(400).json({message:'Choose a saved goal revision.'})
    res.set('Cache-Control','no-store').json(store.goalSnapshot(req.params.id,revision.data))
  })
  app.get('/api/company-model/:id/:version', (req,res) => {
    const revision = Number(req.params.version)
    if (!Number.isSafeInteger(revision) || revision < 1) return res.sendStatus(400)
    return res.json(store.companyModel(req.params.id, revision))
  })
  app.post('/api/company-model', (req,res) => res.json(store.saveCompanyModel(req.body)))
  app.get('/api/comparisons/:company/:process',(req,res)=>
    res.json(store.comparisons(req.params.company,req.params.process)))
  app.post('/api/comparisons',(req,res)=>res.json(store.saveComparison(req.body)))
  app.get('/api/strategy', (_,res)=>res.json(store.listStrategies()))
  app.post('/api/strategy', (req,res)=>res.json(store.saveStrategy(req.body)))
  app.get('/api/companies/model-copies', (_,res)=>res.json(store.modelCopies()))
  app.get('/api/companies/model-copies/:id/source', async(req,res)=>{
    try{res.json(await store.originalExample(req.params.id))}
    catch{res.status(409).json({message:'The original example could not be verified.'})}
  })
  app.post('/api/companies/model-copies/preview',async(req,res)=>{
    try{res.json(await store.previewModel(req.body))}
    catch{res.status(409).json({message:'Review the example, destination and independent roles.'})}
  })
  app.post('/api/companies/model-copies',async(req,res)=>{
    try{res.status(201).json(await store.adoptModel(req.body))}
    catch{res.status(409).json({message:'Review the latest company and source before saving a new draft.'})}
  })
  app.get('/api/recent-design', (_,res)=>res.set('Cache-Control','no-store').json({selection:store.recentDesign(),company:store.recentCompany()}))
  app.post('/api/recent-design', (req,res)=>res.json({selection:store.rememberDesign(req.body?.selection)}))
  app.get('/api/companies', (req,res)=>res.json(req.query.include==='groups'
    ? {...store.directory(),groups:store.homeGroups()} : store.directory()))
  app.post('/api/companies', (req,res)=>{
    try { res.json(store.saveCompany(req.body)) }
    catch { res.status(409).json({message:'Check the company name and refresh before trying again.'}) }
  })
  app.get('/api/companies/templates', (_,res) => res.json(store.companyTemplates()))
  app.post('/api/companies/templates', (req,res) => {
    try { res.status(201).json(store.saveCompanyTemplate(req.body)) }
    catch { res.status(409).json({message:'Check the template name and shared revisions.'}) }
  })
  app.post('/api/companies/templates/export', async (req,res)=>{
    try { res.json(await store.exportCompanyFile(req.body)) }
    catch { res.status(409).json({message:'Check design versions, names and sharing rights.'}) }
  })
  app.post('/api/companies/templates/review', (req,res) => {
    try { res.json(store.reviewCompanyTemplate(req.body)) }
    catch { res.status(409).json({message:'Check shared designs and revision history.'}) }
  })
  app.post('/api/companies/templates/requirements', (req,res)=>{
    try { res.status(201).json(store.copyWithRequirements(req.body)) }
    catch { res.status(409).json({message:'Check the template name and requirement matches.'}) }
  })
  app.post('/api/companies/templates/finance', (req,res)=>{
    try { res.status(201).json(store.copyWithFinance(req.body)) }
    catch { res.status(409).json({message:'Check the template name, finance definitions and source versions.'}) }
  })
  app.post('/api/companies/templates/revise', (req,res) => {
    try { res.status(201).json(store.reviseCompanyTemplate(req.body)) }
    catch { res.status(409).json({message:'Review the latest revisions and choose a unique name.'}) }
  })
  app.post('/api/companies/templates/manufacturing', async (req,res) => {
    const input = z.strictObject({industry:z.enum(starterKeys).optional()}).safeParse(req.body ?? {})
    if (!input.success) return res.status(400).json({message:'Choose a supported purchasing example.'})
    try { res.status(201).json(await store.addManufacturingTemplate(input.data.industry)) }
    catch { res.status(409).json({ message:'Check the existing templates and refresh before trying again.' }) }
  })
  app.post('/api/companies/templates/apply', (req,res) => {
    try { res.status(201).json(store.applyCompanyTemplate(req.body)) }
    catch { res.status(409).json({message:'Refresh the company and review all template references.'}) }
  })
  app.post('/api/companies/adopt', (req,res)=>{
    try { res.json(store.adoptProcess(req.body)) }
    catch { res.status(409).json({message:'Check the process and company revisions before trying again.'}) }
  })

  app.get('/api/process-catalog', (_request, response) => {
    response.json(store.listProcesses())
  })

  app.post('/api/process-catalog/review-link', (request,response)=>{
    response.json(store.reviewWorkflowLink(request.body))
  })

  app.post('/api/process-catalog', (request, response) => {
    const saved = store.saveProcess(request.body)
    response.location('/api/process-catalog').status(saved.version === 1 ? 201 : 200).json(saved)
  })

  app.get('/api/studio-drafts', (_request, response) => {
    response.json({ available: studioWorker.available, busy: studioWorker.busy })
  })

  app.post('/api/studio-drafts', (request, response) => {
    const parsed = studioDraftEnqueueRequestSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_DRAFT')
    const job = studioWorker.enqueue(parsed.data)
    response.location(`/api/studio-drafts/${job.id}`).status(202).json(job)
  })

  app.get('/api/studio-drafts/:id', (request, response) => {
    const id = identifierSchema.safeParse(request.params.id)
    const job = id.success ? store.getStudioDraft(id.data) : undefined
    if (!job) throw new ApiError('NOT_FOUND')
    response.json(job)
  })

  app.post('/api/studio-drafts/:id/verify', (request, response) => {
    const id = identifierSchema.safeParse(request.params.id)
    if (!id.success || !request.body || Object.keys(request.body).length) throw new ApiError('INVALID_STUDIO_DRAFT')
    const job = studioWorker.verifyRetained(id.data)
    response.location(`/api/studio-drafts/${job.id}`).status(202).json(job)
  })

  app.post('/api/studio-drafts/:id/reconcile', (request, response) => {
    const id = identifierSchema.safeParse(request.params.id)
    const body = studioDraftReconcileRequestSchema.safeParse(request.body)
    if (!id.success || !body.success) throw new ApiError('INVALID_STUDIO_RECONCILIATION')
    response.json(store.reconcileStudioDraft(id.data, body.data))
  })

  app.post('/api/jobs', (request, response) => {
    if (studioWorker.busy) throw new ApiError('NATIVE_BUSY')
    const parsed = generationRequestSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_REQUEST')
    const job = worker.enqueue(parsed.data)
    response.location(`/api/jobs/${job.id}`).status(202).json(job)
  })

  app.get('/api/jobs/:id', (request, response) => {
    const id = identifierSchema.safeParse(request.params.id)
    const job = id.success ? store.getJob(id.data) : undefined
    if (!job) throw new ApiError('NOT_FOUND')
    response.json(job)
  })

  app.post('/api/blueprints', (request, response) => {
    const parsed = blueprintSchema.safeParse(request.body)
    if (!parsed.success || hasUnsafeNarrative(parsed.data) || !validateBlueprint(parsed.data).valid) throw new ApiError('INVALID_BLUEPRINT')
    const existing = store.getBlueprint(parsed.data.id)
    const saved = store.saveEditedBlueprint(parsed.data)
    response.location(`/api/blueprints/${saved.id}`).status(existing ? 200 : 201).json(saved)
  })

  app.get('/api/blueprints/:id', (request, response) => {
    const id = identifierSchema.safeParse(request.params.id)
    const blueprint = id.success ? store.getBlueprint(id.data) : undefined
    if (!blueprint) throw new ApiError('NOT_FOUND')
    response.json(blueprint)
  })

  app.use((_request, _response, next) => next(new ApiError('NOT_FOUND')))
  app.use(handleWorkspaceError)
  const handleError: ErrorRequestHandler = (error: unknown, request, response, _next) => {
    if (error instanceof StudioDraftPreflightError) {
      response.status(error.status).json({ error: error.message, code: error.code, preflight: error.preflight })
      return
    }
    if (error instanceof ProcessCatalogError) {
      response.status(error.status).json({ error: error.message, code: error.code })
      return
    }
    let safe = safeError(error)
    if (typeof error === 'object' && error !== null && 'type' in error) {
      if (error.type === 'entity.too.large') {
        safe = new ApiError(
          request.route?.path === '/api/catalog'
            ? 'CATALOG_BODY_TOO_LARGE'
            : request.route?.path === '/api/documents/extract'
              ? 'DOCUMENT_BODY_TOO_LARGE'
              : 'BODY_TOO_LARGE',
        )
      }
      else if (error.type === 'entity.parse.failed' || error.type === 'request.aborted' || error.type === 'request.size.invalid') safe = new ApiError('INVALID_JSON')
      else if (error.type === 'encoding.unsupported' || error.type === 'charset.unsupported') safe = new ApiError('CONTENT_TYPE_REQUIRED')
    }
    if (safe.code === 'QUEUE_FULL') response.setHeader('Retry-After', '5')
    const desktop = (options.env ?? process.env).PBC_DESKTOP==='1'
    const message = desktop && safe.code==='STUDIO_BRIDGE_NOT_INSTALLED'
      ? 'The optional Studio connector is missing. You can still design locally. '+connectorSetup
      : desktop && safe.code==='STUDIO_MCP_UNAVAILABLE'
      ? 'The Studio connector could not start. '+connectorSetup : safe.message
    response.status(safe.status).json({ error: message, code: safe.code })
  }
  app.use(handleError)

  let closing: Promise<void> | undefined
  return {
    app,
    configuration,
    waitForIdle: async () => { await Promise.all([worker.waitForIdle(), studioWorker.waitForIdle(), activeAgentHostOperation]) },
    close: () => {
      appClosing = true
      activeAgentHostController?.abort()
      financeShutdown.abort()
      closing ??= Promise.all([worker.close(), studioWorker.close(), Promise.all([drainGuide(),approvalDrafts?.drain()]).then(() => studioConnection?.close()), activeAgentHostOperation]).then(() => store.close())
      return closing
    },
  }
}
