import type ExcelJS from 'exceljs'

let loaded: Promise<typeof ExcelJS> | undefined

/**
 * Loads the workbook reader the first time a workbook is read. The package is large and takes seconds to load, and most
 * sessions never upload a workbook, so it stays out of API start-up.
 */
export function loadExcelJs(): Promise<typeof ExcelJS> {
  loaded ??= import('exceljs').then(module => module.default)
  return loaded
}
