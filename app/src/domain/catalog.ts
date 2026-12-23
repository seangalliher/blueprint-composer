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

export interface CatalogParseResult {
  entries: CatalogEntry[]
  issues: string[]
  sheetName: string
  sourceKind: 'uploaded-catalog'
}