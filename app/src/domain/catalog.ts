export interface CatalogEntry {
  id: string
  parentId: string | null
  level: number | null
  title: string
  products: string[]
  status: string
  referenceUrls: string[]
  row: number
}

export function inactiveCatalogStatus(status:string){
  return /\b(?:deprecated|deleted|inactive|retired|obsolete|removed)\b/i.test(status)
}

export interface CatalogParseResult {
  entries: CatalogEntry[]
  duplicateIds?: string[]
  issues: string[]
  sheetName: string
  sourceKind: 'uploaded-catalog'
}