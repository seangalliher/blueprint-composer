/**
 * Scores blueprint generation on the sample process documents in samples/process-documents/.
 *
 * Usage: npm run samples:eval --prefix app -- [--generators local,host] [--formats md,docx,pdf]
 *                                              [--documents slug,slug] [--api <url>] [--accept-consent-v2] [--json <file>]
 */
import { writeFile } from 'node:fs/promises'
import { DEFAULT_HOST_EVAL_API, EvalUsageError, parseEvalArguments } from './eval-arguments.js'
import {
  evaluateLocalParser,
  evaluateRenditions,
  formatPackReport,
  loadRenditions,
  PACK_FORMATS,
  reportOf,
  selectRenditions,
} from './eval.js'
import { acceptEvaluationConsent, generateWithHost, readHostStatus } from './eval-host.js'

const usage = `Score blueprint generation on the sample process documents.

Usage: npm run samples:eval --prefix app -- [--generators local,host] [--formats md,docx,pdf]
                                             [--documents slug,slug] [--api <url>] [--accept-consent-v2] [--json <file>]

  --generators      local (default) is the offline list parser. host is the Copilot-hosted generator.
  --formats         Which renditions to read. Default: ${PACK_FORMATS.join(',')}. Word and PDF files go through the same
                    extraction as the Sources drawer.
  --documents       Only these documents, by slug.
  --api             The Composer API that talks to the Copilot agent host, a loopback address. Default: ${DEFAULT_HOST_EVAL_API}.
  --accept-consent-v2  Allow one extra answer in the same session after a validation failure. Additional credits may apply.
                    Record the Copilot-host consent for the evaluation workspace behind --api, a data directory that
                    holds a .pbc-sample-eval file. Refused for any other workspace, including your own.
  --json            Also write the reports to this file.

An option that takes a value must have one, and an unknown option is an error, so a typo never widens what runs.

The local parser runs offline and sends nothing anywhere.

The host generator sends each sample document to GitHub Copilot under your signed-in GitHub account and uses its
Copilot entitlement, one generation per file with up to two model turns. The documents are invented. Run it against a separate API that has its own
data directory with a .pbc-sample-eval file in it, so the consent is recorded there and not in your workspace.
From app/, in PowerShell:

  $env:PBC_DATA_DIR = "$env:TEMP\\pbc-sample-eval"; $env:PORT = "4180"
  New-Item -ItemType File -Force "$env:PBC_DATA_DIR\\.pbc-sample-eval" | Out-Null
  npx tsx server/index.ts

In a POSIX shell:

  export PBC_DATA_DIR=/tmp/pbc-sample-eval PORT=4180
  mkdir -p "$PBC_DATA_DIR" && touch "$PBC_DATA_DIR/.pbc-sample-eval"
  npx tsx server/index.ts`

async function main(): Promise<number> {
  const options = parseEvalArguments(process.argv.slice(2))
  if (options.help) {
    process.stdout.write(`${usage}\n`)
    return 0
  }
  const everything = await loadRenditions()
  const known = new Set(everything.map(rendition => rendition.slug))
  const unknownDocuments = options.documents?.filter(slug => !known.has(slug))
  if (unknownDocuments?.length) throw new EvalUsageError(`Unknown document ${unknownDocuments.map(slug => `"${slug}"`).join(', ')}. The sample documents are: ${[...known].join(', ')}.`)
  const renditions = selectRenditions(everything, { formats: options.formats, documents: options.documents })
  if (renditions.length === 0) {
    process.stderr.write('No sample document matches.\n')
    return 1
  }

  const reports = []
  if (options.generators.includes('local')) reports.push(reportOf(await evaluateLocalParser(renditions)))

  if (options.generators.includes('host')) {
    const api = options.api
    const status = await readHostStatus(api)
    if (!status.available) {
      process.stderr.write(`The API at ${api} found no running Copilot agent host. Start one (for example VS Code's) and try again.\n`)
      return 1
    }
    if (!status.consent.accepted || !status.consent.acknowledgedDisclosure) {
      if (!options.acceptConsent) {
        process.stderr.write(`No Copilot-host consent is recorded for the workspace behind ${api} (${status.consent.workspaceId}). Pass --accept-consent-v2 to record it, which is allowed only for an evaluation workspace: a data directory that holds a .pbc-sample-eval file (see --help).\n`)
        return 1
      }
      await acceptEvaluationConsent(api, status)
    }
    process.stderr.write(`Sending ${renditions.length} invented sample files to GitHub Copilot through ${api}.\n`)
    let firstFailures=0,finalFailures=0,corrections=0
    const evaluation = await evaluateRenditions('copilot-host', renditions, async rendition => {
      let retried=false
      try {
        return await generateWithHost(api,rendition,()=>{retried=true;corrections++;firstFailures++})
      }catch(error){
        if(!retried)firstFailures++
        finalFailures++
        throw error
      }
    }, progress => {
      const outcome = progress.failure ? `failed: ${progress.failure}` : `${progress.score.matchedStepCount}/${progress.score.expectedStepCount} matched, ${progress.score.extractedStepCount} extracted`
      process.stderr.write(`[${progress.position}/${progress.total}] ${progress.sampleId} ${progress.seconds.toFixed(0)}s ${outcome}\n`)
    })
    process.stderr.write(`Of ${renditions.length} requests, ${firstFailures} failed initially, ${corrections} had a correction turn and ${finalFailures} failed finally.\n`)
    reports.push(reportOf(evaluation))
  }

  for (const report of reports) process.stdout.write(`${formatPackReport(report)}\n`)
  if (options.json) await writeFile(options.json, `${JSON.stringify({ generatedAt: new Date().toISOString(), reports }, null, 2)}\n`, 'utf8')
  return 0
}

main().then(code => process.exit(code), error => {
  if (error instanceof EvalUsageError) {
    process.stderr.write(`${error.message}\nRun with --help for the options.\n`)
    process.exit(2)
  }
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
