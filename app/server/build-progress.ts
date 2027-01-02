import { isDeepStrictEqual } from 'node:util'
import type { CompanyView } from '../src/domain/company-design.js'
import type { BuildProgress, BuildStep } from '../src/domain/build-progress.js'
import type { Registration } from '../src/domain/erp-mcp.js'
import { creationScope } from '../src/domain/finance-creation.js'
import { ledgerSelection } from '../src/domain/ledger-check.js'
import type { BlueprintStore } from './store.js'

export function buildProgress(view:CompanyView,store:Pick<BlueprintStore,'creationAttempt'|'latestDirectFinance'|'lastLedgerInspection'>,
  load:()=>Registration):BuildProgress|undefined{
  const revision=view.history[0]
  const core=revision?.draft.core
  if(revision?.draft.pack!=='Core Finance' || core?.mode==='Existing company')return
  const current=ledgerSelection(view,true)
  // Recover historical evidence across process additions without treating it as current.
  const historical=current ?? ledgerSelection({...view,fingerprint:revision.fingerprint},true)
  if(!historical || view.duplicate)return {status:'incomplete'}
  const scope=creationScope.parse(historical)
  let target:Registration
  try{target=load()}catch{return {status:'mapping'}}
  if(scope.environment.toLowerCase()!==target.environment.toLowerCase())return {status:'mapping'}
  try{
    function step(ledger:boolean):BuildStep|undefined {
      const entry=store.creationAttempt(scope,target,ledger)
      if(!entry)return
      const {selection,state,started}=entry
      if(selection.id!==scope.id || selection.entity!==scope.entity || selection.environment!==scope.environment ||
        entry.tenant!==target.tenantId || entry.host!==target.host)throw Error()
      return {state,started,reconciledAt:entry.reconciledAt,version:selection.version,current:isDeepStrictEqual(selection,current)}
    }
    const company=step(false)
    const ledger=step(true)
    if(ledger && (!company || company.state!=='confirmed' || company.version!==ledger.version))throw Error()
    const last=current && store.latestDirectFinance(current,target)
    const after=[company,ledger].every(item=>!item || (last && Date.parse(last.checkedAt)>Date.parse(item.reconciledAt??item.started)))
    const check=last && after ? {checkedAt:last.checkedAt,comparison:last.comparison} : undefined
    const inspection=current && company?.current && company.state==='confirmed' && ledger?.state!=='confirmed'
      ? store.lastLedgerInspection(scope,target) : undefined
    return {status:'ready',company,ledger,check,inspection}
  }catch{return {status:'unavailable'}}
}
