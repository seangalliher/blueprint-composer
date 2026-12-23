import { z } from 'zod'
import { agentModelById, agentModelCatalog } from './agent-models'

export const environmentModelStatusSchema = z.enum(['production', 'retiring-soon', 'retired', 'unknown'])
export type EnvironmentModelPublicStatus = z.infer<typeof environmentModelStatusSchema>

export const environmentModelEntrySchema = z.strictObject({
  series: z.string().min(1).max(120),
  displayName: z.string().min(1).max(200),
  provider: z.string().min(1).max(80),
  publicStatus: environmentModelStatusSchema,
  modelType: z.string().min(1).max(80).optional(),
  dataRetention: z.boolean().nullable().optional(),
  retiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})
export type EnvironmentModelEntry = z.infer<typeof environmentModelEntrySchema>

export const environmentModelListSchema = z.strictObject({
  environmentId: z.string().min(1).max(120),
  defaultSeries: z.string().min(1).max(120),
  anthropicAllowed: z.boolean(),
  models: z.array(environmentModelEntrySchema).max(200),
  source: z.enum(['service', 'recorded-fixture']),
  observedAt: z.iso.datetime({ offset: true }),
})
export type EnvironmentModelList = z.infer<typeof environmentModelListSchema>

/**
 * Authoritative mapping from Composer static catalog IDs (plus observed Sandbox additions)
 * to Copilot Studio environment model `series` identifiers (AD-0014, 2026-11-07).
 * Never silently substitutes `Auto` for a specific selected model.
 */
export const CATALOG_MODEL_TO_SERIES: Readonly<Record<string, string>> = {
  // Platform automatic default (not a substitute for an explicit model choice)
  'gpt-5-auto': 'Auto',
  // Current static catalog entries (agent-models.ts, 2026-11-04)
  'gpt-6-astra': 'GPT6Astra',
  'gpt-6.1-sol': 'GPT61Sol',
  'gpt-6-luna': 'GPT6Luna',
  'claude-sonnet-4.6': 'Sonnet46',
  'claude-sonnet-5': 'Sonnet5',
  'claude-fable-5': 'Fable5',
  'claude-fable-5.1': 'Fable51',
  'claude-opus-4.8': 'Opus48',
  'claude-opus-5': 'Opus5',
  'gpt-5-chat': 'GPT5Chat',
  'gpt-5.6-sol': 'GPT56Sol',
  'gpt-5.6-luna': 'GPT56Luna',
  'gpt-5.5-chat': 'GPT55Chat',
  'gpt-5.6-reasoning': 'GPT56Reasoning',
  'mistral-medium-3.5': 'MistralMedium35',
  // Legacy / earlier picker & environment series aliases
  'gpt-5-mini': 'GPT5Mini',
  'gpt-5-reasoning': 'GPT5Reasoning',
  'gpt-5.4-nano': 'GPT54Nano',
  'gpt-5.4-mini': 'GPT54Mini',
  'gpt-5.4': 'GPT54',
  'claude-sonnet-4.5': 'Sonnet45',
  'claude-opus-4.5': 'Opus45',
  'claude-opus-4.6': 'Opus46',
  'claude-haiku-5': 'Haiku5',
  // Six Sandbox models observed 2026-11-07 outside the static 2026-11-04 Learn table (AD-0014)
  'claude-opus-5.5': 'Opus55',
  'claude-sonnet-5.5': 'Sonnet55',
  'claude-haiku-5.5': 'Haiku55',
  'gpt-6-sol': 'GPT6Sol',
  'gpt-6.1-terra': 'GPT61Terra',
  'gpt-5.6-terra': 'GPT56Terra',
  // Additional live Sandbox models observed 2026-12-16 in agent-authoring/models.json
  'gpt-6.2-astra': 'gpt-6-2-astra',
  'gpt-6.2-sol': 'gpt-6-2-sol',
}

/**
 * Normalizes Copilot Studio model series aliases across static PascalCase names (`GPT61Sol`, `Sonnet55`)
 * and live hyphenated `agent-authoring/models.json` series IDs (`gpt-6-1-sol`, `claude-sonnet-5-5`).
 */
export function canonicalSeriesKey(series: string): string {
  const compact = series.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
  if (compact === 'gpt56reasoningterra') return 'gpt56terra'
  return compact.startsWith('claude') ? compact.slice('claude'.length) : compact
}

const SERIES_TO_CATALOG_MODEL: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(CATALOG_MODEL_TO_SERIES).flatMap(([catalogId, series]) => [
    [series.toLowerCase(), catalogId],
    [canonicalSeriesKey(series), catalogId],
  ]),
)

/**
 * Redacted Sandbox environment model list recorded from Copilot Studio authoring guidance
 * (AD-0014 amendment, 2026-11-07). Contains zero tenant, environment, or personal identifiers.
 * Reflects the documented differences against the 2026-11-04 static catalog:
 * - Excludes Claude Fable 5, Claude Fable 5.1, and Mistral Medium 3.5
 * - Includes six additional models: Claude Opus 5.5, Sonnet 5.5, Haiku 5.5, GPT-6 Sol, GPT-6.1 Terra, GPT-5.6 Terra
 */
export const RECORDED_SANDBOX_ENVIRONMENT_MODELS: EnvironmentModelList = environmentModelListSchema.parse({
  environmentId: '00000000-0000-4000-8000-000000000001',
  defaultSeries: 'Auto',
  anthropicAllowed: true,
  source: 'recorded-fixture',
  observedAt: '2026-11-07T00:00:00Z',
  models: [
    { series: 'Auto', displayName: 'Auto (platform default)', provider: 'Microsoft', publicStatus: 'production', modelType: 'router', dataRetention: false },
    { series: 'GPT6Astra', displayName: 'GPT-6 Astra', provider: 'OpenAI', publicStatus: 'production', modelType: 'chat', dataRetention: false },
    { series: 'GPT61Sol', displayName: 'GPT-6.1 Sol', provider: 'OpenAI', publicStatus: 'production', modelType: 'reasoning', dataRetention: false },
    { series: 'GPT6Sol', displayName: 'GPT-6 Sol', provider: 'OpenAI', publicStatus: 'production', modelType: 'reasoning', dataRetention: false },
    { series: 'GPT61Terra', displayName: 'GPT-6.1 Terra', provider: 'OpenAI', publicStatus: 'production', modelType: 'chat', dataRetention: false },
    { series: 'GPT6Luna', displayName: 'GPT-6 Luna', provider: 'OpenAI', publicStatus: 'production', modelType: 'chat', dataRetention: false },
    { series: 'GPT56Terra', displayName: 'GPT-5.6 Terra', provider: 'OpenAI', publicStatus: 'retiring-soon', modelType: 'chat', dataRetention: false },
    { series: 'GPT56Sol', displayName: 'GPT-5.6 Sol', provider: 'OpenAI', publicStatus: 'retiring-soon', modelType: 'reasoning', dataRetention: false, retiresOn: '2026-11-12' },
    { series: 'GPT56Luna', displayName: 'GPT-5.6 Luna', provider: 'OpenAI', publicStatus: 'retiring-soon', modelType: 'chat', dataRetention: false, retiresOn: '2026-11-12' },
    { series: 'GPT5Chat', displayName: 'GPT-5 Chat', provider: 'OpenAI', publicStatus: 'retiring-soon', modelType: 'chat', dataRetention: false, retiresOn: '2026-11-12' },
    { series: 'Sonnet46', displayName: 'Claude Sonnet 4.6', provider: 'Anthropic', publicStatus: 'production', modelType: 'chat', dataRetention: false },
    { series: 'Sonnet5', displayName: 'Claude Sonnet 5', provider: 'Anthropic', publicStatus: 'production', modelType: 'chat', dataRetention: false },
    { series: 'Sonnet55', displayName: 'Claude Sonnet 5.5', provider: 'Anthropic', publicStatus: 'production', modelType: 'chat', dataRetention: false },
    { series: 'Haiku55', displayName: 'Claude Haiku 5.5', provider: 'Anthropic', publicStatus: 'production', modelType: 'chat', dataRetention: false },
    { series: 'Opus48', displayName: 'Claude Opus 4.8', provider: 'Anthropic', publicStatus: 'production', modelType: 'reasoning', dataRetention: false },
    { series: 'Opus5', displayName: 'Claude Opus 5', provider: 'Anthropic', publicStatus: 'production', modelType: 'reasoning', dataRetention: false },
    { series: 'Opus55', displayName: 'Claude Opus 5.5', provider: 'Anthropic', publicStatus: 'production', modelType: 'reasoning', dataRetention: false },
  ],
})

export function resolveCatalogModelToSeries(
  modelId: string,
  overrides?: Readonly<Record<string, string>>,
): string | undefined {
  return overrides?.[modelId] ?? CATALOG_MODEL_TO_SERIES[modelId]
}

export function resolveSeriesToCatalogId(series: string): string | undefined {
  const trimmed = series.trim().toLowerCase()
  return SERIES_TO_CATALOG_MODEL[trimmed] ?? SERIES_TO_CATALOG_MODEL[canonicalSeriesKey(series)]
}

/**
 * Returns every series identifier in `list` that lacks a catalog-ID mapping.
 * Used by tests and contract checks so new service series are never silently ignored.
 */
export function findUnmappedEnvironmentSeries(list: EnvironmentModelList): string[] {
  return list.models
    .map(entry => entry.series)
    .filter(series => resolveSeriesToCatalogId(series) === undefined)
}

/**
 * Verifies every static catalog model in `agentModelCatalog` has an explicit series mapping.
 */
export function findUnmappedCatalogModels(): string[] {
  return agentModelCatalog.models
    .map(model => model.id)
    .filter(id => CATALOG_MODEL_TO_SERIES[id] === undefined)
}

export type EnvironmentModelAvailability =
  | { readonly status: 'offline-fallback'; readonly series: string | undefined }
  | { readonly status: 'available'; readonly series: string; readonly entry: EnvironmentModelEntry }
  | { readonly status: 'retiring-soon'; readonly series: string; readonly entry: EnvironmentModelEntry; readonly warning: string }
  | { readonly status: 'unavailable'; readonly series: string | undefined; readonly reason: string }

/**
 * Evaluates a model ID against a live or recorded environment model list.
 * Never substitutes the environment's default series (`Auto`) or another model when unavailable.
 */
export function evaluateEnvironmentModelAvailability(
  modelId: string,
  environmentModels: EnvironmentModelList | undefined,
  options: { overrides?: Readonly<Record<string, string>>; asOf?: string } = {},
): EnvironmentModelAvailability {
  const series = resolveCatalogModelToSeries(modelId, options.overrides)
  if (!environmentModels) {
    return { status: 'offline-fallback', series }
  }
  const catalogEntry = agentModelById(modelId)
  const label = catalogEntry?.label ?? modelId
  if (!series) {
    return {
      status: 'unavailable',
      series: undefined,
      reason: `Model "${label}" (${modelId}) has no mapped Copilot Studio series for environment ${environmentModels.environmentId}. Choose an offered model explicitly; no substitute is selected.`,
    }
  }
  const canonicalTarget = canonicalSeriesKey(series)
  const entry = environmentModels.models.find(item =>
    item.series.toLowerCase() === series.toLowerCase()
    || canonicalSeriesKey(item.series) === canonicalTarget,
  )
  if (!entry) {
    return {
      status: 'unavailable',
      series,
      reason: `Model "${label}" (series ${series}) is not offered by environment ${environmentModels.environmentId}. Choose an offered model explicitly; no substitute is selected.`,
    }
  }
  const liveSeries = entry.series
  const isAnthropic = entry.provider.toLowerCase() === 'anthropic'
    || catalogEntry?.provider === 'Anthropic'
    || /^(?:claude|sonnet|opus|haiku|fable)/i.test(liveSeries)
  if (isAnthropic && !environmentModels.anthropicAllowed) {
    return {
      status: 'unavailable',
      series: liveSeries,
      reason: `Model "${entry.displayName}" (series ${liveSeries}) requires Anthropic models, which are disabled in environment ${environmentModels.environmentId}.`,
    }
  }
  const asOfDay = (options.asOf ?? new Date().toISOString()).slice(0, 10)
  if (entry.publicStatus === 'retired' || (entry.retiresOn && asOfDay >= entry.retiresOn)) {
    const dateSuffix = entry.retiresOn ? ` (retired ${entry.retiresOn})` : ''
    return {
      status: 'unavailable',
      series: liveSeries,
      reason: `Model "${entry.displayName}" (series ${liveSeries}) is retired in environment ${environmentModels.environmentId}${dateSuffix}. Choose a current model explicitly; no substitute is selected.`,
    }
  }
  if (entry.publicStatus === 'unknown') {
    return {
      status: 'unavailable',
      series: liveSeries,
      reason: `Model "${entry.displayName}" (series ${liveSeries}) has an unrecognized availability status in environment ${environmentModels.environmentId}. Choose a production model explicitly.`,
    }
  }
  if (entry.publicStatus === 'retiring-soon') {
    const dateSuffix = entry.retiresOn ? ` (retires ${entry.retiresOn})` : ''
    return {
      status: 'retiring-soon',
      series: liveSeries,
      entry,
      warning: `Environment ${environmentModels.environmentId} marks "${entry.displayName}" (series ${liveSeries}) as retiring soon${dateSuffix}. Choose a replacement before retirement; no substitute is selected.`,
    }
  }
  return { status: 'available', series: liveSeries, entry }
}
