import type { CompanyView } from '../domain/company-design'
import { requestJson } from './workbench'

export function saveInvoiceLimit(view:CompanyView, process:string, percent:number) {
  return requestJson<CompanyView>('/api/guide/company-invoice-rule',{
    method:'POST',body:JSON.stringify({company:view.current.company.id,version:view.history[0].version,
      fingerprint:view.fingerprint,process,percent}),
  })
}
