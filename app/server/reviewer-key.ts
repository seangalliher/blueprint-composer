import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'

const run = promisify(execFile)
export function parseReviewPolicy(output: string) {
  const lines = output.split(/\r?\n/).filter((line) => /^\s*Ed25519SPKI\s/i.test(line))
  return lines.length === 1
    ? /^\s*Ed25519SPKI[ \t]+REG_SZ[ \t]+([A-Za-z0-9+/]{59}=)[ \t]*$/i.exec(lines[0])?.[1]
    : undefined
}
// Never take a registry path, executable or public key from the request or workspace.
export const installedReviewerKey=(company:string)=>policyKey(company,'InvoiceReview')
export const operatingReviewerKey=(company:string)=>policyKey(company,'OperatingReview')

async function policyKey(company:string,area:'InvoiceReview'|'OperatingReview'):Promise<string|undefined>{
  if (process.platform !== 'win32' || !z.uuid().safeParse(company).success) return
  const path = 'HKLM\\SOFTWARE\\Policies\\BlueprintComposer\\' + area + '\\' + company
  try {
    const { stdout } = await run(
      'C:\\Windows\\System32\\reg.exe',
      ['query', path, '/v', 'Ed25519SPKI', '/reg:64'],
      { windowsHide: true, timeout: 3000, maxBuffer: 4096 },
    )
    return parseReviewPolicy(stdout)
  } catch {
    return
  }
}
