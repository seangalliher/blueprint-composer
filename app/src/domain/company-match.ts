import type { Starter } from './industry-starters'

export type CompanyChoice = Starter | 'Core Finance'

// Deliberately local activity hints. The description is never part of a save request.
export function suggestCompany(description:string): CompanyChoice[] {
  const text=description.toLowerCase().replace(/[’]/g,"'").replace(/\b(no|never|without|not|don't|doesn't|do not)\b[^,.;]*(?=[,.;]|$)/g,' ')
  const choices:CompanyChoice[]=[]
  if (/\b(assembl\w*|machin(?:e|ing)|fabricat\w*|discrete|components?)\b/.test(text)) choices.push('Manufacturing')
  if (/\b(batch\w*|formulas?|blending|blend|ingredients?|process manufacturing)\b/.test(text)) choices.push('Process manufacturing')
  if (/\b(resell\w*|wholesal\w*|distribut\w*|replenish\w*)\b/.test(text)) choices.push('Wholesale distribution')
  if(choices.length)return choices
  if (/\b(manufactur\w*|factory)\b/.test(text)) return ['Manufacturing','Process manufacturing']
  if (/\b(warehouse\w*|warehousing)\b/.test(text)) return ['Wholesale distribution']
  if (/\b(ledger|finance|financials|accounting|accounts payable|record to report)\b/.test(text)) return ['Core Finance']
  return []
}
