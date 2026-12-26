import type { CurrentState } from './current-state'
import { reconcileProcedure } from './procedure-review'
import { portableTextIssue } from './process-packs'

export type ProposalRow={ids:number[];role:string;action:string}
export function discoveryDraft(map:CurrentState,fields:{name:string;area:string;owner:string},rows:ProposalRow[]) {
  const clean=(text:string)=>{
    const value=text.trim()
    if(!value || value.length>120 || portableTextIssue(value) || /[\p{Cc}|<>@]/u.test(value) ||
      /https?:|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i.test(value))throw Error('Use plain business wording without identifiers.')
    return value
  }
  if(!rows.length || rows.length>20)throw Error('Choose 1 to 20 business steps.')
  const seen=new Set<number>()
  const name=clean(fields.name)
  const passages=rows.map(row=>{
    if(!row.ids.length)throw Error('Select a source step.')
    const quote='Owner interpretation of Studio steps '+row.ids.map(id=>{
      const step=map.steps.find(s=>s.id===id)
      if(!step || seen.has(id))throw Error('Check the selected steps.')
      seen.add(id)
      return '#'+id+' ('+step.role+')'
    }).join(', ')
    return {action:clean(row.action),role:clean(row.role),kind:'Task' as const,quote}
  })
  const text='Proposed order only. Review branches, retries, controls and handoffs with the owner.\n'+
    reconcileProcedure(name,passages.map(r=>r.quote).join('\n'),passages)
  if(text.length>12000)throw Error('Shorten the proposed actions.')
  return {name,area:clean(fields.area),owner:clean(fields.owner),mode:'procedure' as const,text}
}
