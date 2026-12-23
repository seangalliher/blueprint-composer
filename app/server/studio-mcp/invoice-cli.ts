import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import dotenv from 'dotenv'
import { DEFAULT_ENV_PATH, REPO_ROOT } from '../paths.js'
import { resolveConfiguredDataDirectory } from '../config.js'
import { BlueprintStore } from '../store.js'
import { getSeedBlueprints } from '../../src/domain/seeds.js'
import { buildMappedStudioPlan, invoicePilot } from './invoice-pilot.js'
import { compileStudioWorkflowDefinition, EMBEDDED_AGENT_NODE_BINDING } from './workflow-compiler.js'

dotenv.config({ path: DEFAULT_ENV_PATH, quiet: true })
const sop = readFileSync(join(REPO_ROOT, 'samples/process-documents/source-to-pay/invoice-exception-triage.md'), 'utf8')
const { blueprint, process: record } = invoicePilot(sop)
const db = new BlueprintStore(resolveConfiguredDataDirectory(process.env.PBC_DATA_DIR), getSeedBlueprints())
try {
  const current = db.getProcess(record.id)
  const saved = db.getBlueprint(blueprint.id)
  if (current && !saved) throw new Error('Process already exists without the expected blueprint.')
  const plan = buildMappedStudioPlan(current ?? record, saved ?? blueprint, { includeDecisions: true })
  compileStudioWorkflowDefinition(plan, EMBEDDED_AGENT_NODE_BINDING)
  if (!saved) db.saveEditedBlueprint(blueprint)
  if (!current) db.saveProcess(record)
  console.log('Source to pay / Vendor invoice exception resolution. Open Processes to review the blueprint.')
  console.log('Local check complete. No cloud calls. Only the line check and review brief are automated.')
} finally {
  db.close()
}
