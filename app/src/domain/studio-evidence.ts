import type { StudioComparison } from './company-design.js'

export function knownRevision(value:string|undefined) {
  const text=value?.trim()
  return text && !['unknown','unversioned'].includes(text.toLowerCase()) ? text : undefined
}

// Callers supply only checks bound by the store to the company's exact saved links.
export function compareLink(checks: StudioComparison[] | undefined, process: string,
  environment: string | undefined, workflow: string | undefined, stage: string) {
  const check = checks?.find(c => c.process === process && c.environment === environment && c.workflow === workflow)
  const discrepancy = !check ? undefined
    : check.status === 'missing' ? 'Workflow not found · check access'
    : check.status === 'drifted' ? 'Definition changed in Studio'
    : check.lifecycle === 'unknown' ? 'Studio state unconfirmed'
    : check.lifecycle !== stage ? 'Studio reports '+check.lifecycle+' · saved state differs'
    : check.revision === 'changed' ? 'Studio revision changed'
    : check.revision === 'unknown' ? 'Studio revision unconfirmed' : undefined
  return { check, discrepancy }
}
