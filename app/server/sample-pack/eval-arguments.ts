import { PACK_FORMATS, type PackFormat } from './eval.js'

export const DEFAULT_HOST_EVAL_API = 'http://127.0.0.1:4180'

export class EvalUsageError extends Error {}

export interface EvalArguments {
  readonly help: boolean
  readonly generators: readonly ('local' | 'host')[]
  readonly formats: readonly PackFormat[] | undefined
  readonly documents: readonly string[] | undefined
  readonly api: string
  readonly acceptConsent: boolean
  readonly json: string | undefined
}

const VALUE_OPTIONS = new Set(['--generators', '--formats', '--documents', '--api', '--json'])
const FLAG_OPTIONS = new Set(['--accept-consent-v2', '--help', '-h'])
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

function items(option: string, value: string): string[] {
  const listed = value.split(',').map(item => item.trim()).filter(Boolean)
  if (listed.length === 0) throw new EvalUsageError(`${option} needs at least one value.`)
  return listed
}

/** The address of the Composer API, as an origin. Only a loopback address is accepted, because the files go through it to GitHub Copilot. */
function apiOrigin(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new EvalUsageError(`--api needs a URL such as ${DEFAULT_HOST_EVAL_API}.`)
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new EvalUsageError('--api must be a loopback address, such as http://127.0.0.1:4180.')
  }
  if (url.username || url.password || !/^\/*$/.test(url.pathname) || url.search || url.hash) {
    throw new EvalUsageError('--api is the address of the API only, without a path, credentials or query.')
  }
  return url.origin
}

/**
 * Reads the command line strictly. An option that takes a value must have one, and an unknown option, a stray word or a
 * repeated option is an error, so a typo can never widen what runs. A missing `--documents` value would otherwise have
 * meant every document, one request each to GitHub Copilot.
 */
export function parseEvalArguments(args: readonly string[]): EvalArguments {
  const values = new Map<string, string>()
  const flags = new Set<string>()
  for (let position = 0; position < args.length; position += 1) {
    const argument = args[position]
    if (FLAG_OPTIONS.has(argument)) {
      flags.add(argument)
    } else if (VALUE_OPTIONS.has(argument)) {
      const value = args[position + 1]
      if (value === undefined || value.startsWith('-') || !value.trim()) throw new EvalUsageError(`${argument} needs a value.`)
      if (values.has(argument)) throw new EvalUsageError(`${argument} was given more than once.`)
      values.set(argument, value)
      position += 1
    } else {
      throw new EvalUsageError(argument.startsWith('-') ? `Unknown option ${argument}.` : `Unexpected argument "${argument}".`)
    }
  }
  const generators = items('--generators', values.get('--generators') ?? 'local')
  const unknownGenerator = generators.find(generator => generator !== 'local' && generator !== 'host')
  if (unknownGenerator) throw new EvalUsageError(`Unknown generator "${unknownGenerator}". Use local or host.`)
  const formats = values.has('--formats') ? items('--formats', values.get('--formats')!) : undefined
  const unknownFormat = formats?.find(format => !PACK_FORMATS.includes(format as PackFormat))
  if (unknownFormat) throw new EvalUsageError(`Unknown format "${unknownFormat}". Use ${PACK_FORMATS.join(', ')}.`)
  return {
    help: flags.has('--help') || flags.has('-h'),
    generators: generators as ('local' | 'host')[],
    formats: formats as PackFormat[] | undefined,
    documents: values.has('--documents') ? items('--documents', values.get('--documents')!) : undefined,
    api: values.has('--api') ? apiOrigin(values.get('--api')!) : DEFAULT_HOST_EVAL_API,
    acceptConsent: flags.has('--accept-consent-v2'),
    json: values.get('--json'),
  }
}
