import {companyCodes,type WorkflowStart} from './workflow-start'

export type FinanceStart=Extract<WorkflowStart,{kind:'finance'}>
export type PayablesCatalog={
  instance:string
  category:string
  events:{value:string;displayName:string}[]
  event?:string
  companies?:string[]
}

export function filterEvents(catalog:PayablesCatalog,query:string) {
  const term=query.trim().toLowerCase()
  return catalog.events.filter(e=>e.value.toLowerCase().includes(term)||e.displayName.toLowerCase().includes(term))
}

// Finance resolves companies against a fresh catalog. Do not attribute the
// result to a selection that changed meaning between these two reads.
export function sameCatalogSelection(before:PayablesCatalog,after:PayablesCatalog,id:string) {
  const original=before.events.filter(e=>e.value===id)
  const refreshed=after.events.filter(e=>e.value===id)
  return !!id && after.event===id && before.instance===after.instance && before.category===after.category &&
    original.length===1 && refreshed.length===1 && original[0].displayName===refreshed[0].displayName
}

// Only compare metadata already on screen. A proposal never drives a connector request.
export function compareCatalog(plan:FinanceStart,catalog:PayablesCatalog,choice:string) {
  const instance=plan.instance?.trim()
  const event=plan.event.trim()
  const category=plan.category.trim()
  const exact=catalog.events.find(e=>e.value===event)
  const labels=catalog.events.filter(e=>e.displayName===event)
  const requested=companyCodes(plan.company,plan.scope)
  const selected=choice && catalog.events.find(e=>e.value===choice)
  const codes=selected && choice===catalog.event ? catalog.companies : undefined
  const available=new Set(codes?.map(code=>code.toUpperCase()))
  const missing=requested?.filter(code=>!available.has(code))
  const identity=exact && selected && exact.value===selected.value
  const sameHost=instance?.toLowerCase()===catalog.instance.toLowerCase()
  const gaps=[...(!sameHost?['Finance instance']:[]),...(category!==catalog.category?['category']:[]),
    ...(!identity?['event ID']:[])]
  return {
    instance:!instance?'Enter the Finance instance label.':
      sameHost?'Host matches.':
      'Confirm that “'+instance+'” refers to this host.',
    category:!category?'Enter the business event category.':
      category===catalog.category?'Category matches.':'Different category. This list covers Accounts payable only.',
    event:!event?'Enter the proposed event.':
      exact?(!selected?'Event ID listed. Choose it to check company coverage.':
        identity?'Selected ID matches.':'Selected ID differs from the proposal.'):
      labels.length>1?'Several events use this name. Compare their IDs.':
      labels.length===1?'Display name only. Compare the proposed event with ID '+labels[0].value+'.':
      'Proposed event not listed by ID or display name.',
    scope:!requested?'Choose a scope and enter distinct company codes.':
      !selected?'Select a listed event to check the proposed companies.':
      !codes?'Choose Check legal entities for this selection.':
      !codes.length?'No company codes returned. Coverage is unknown.':
      gaps.length?'Draft coverage unconfirmed. Check '+gaps.join(', ')+'.':
      missing?.length?'Not returned for this selection · '+missing.join(', '):
      'All proposed codes listed for this event · '+requested.join(', '),
    filter:plan.filter?.trim()?'Filter behavior unverified.':'Define which records qualify.',
    payload:plan.payloadVersion?.trim()?'Payload version '+plan.payloadVersion.trim()+' unverified.':'Specify the expected payload version.',
  }
}
