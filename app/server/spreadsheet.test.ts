import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadExcelJs } from './spreadsheet.js'

// A value import, a bare import or a dynamic import of the package. `import type` is erased and loads nothing. The check is
// per line because the code has no semicolons to end a statement.
function loadsThePackage(source: string): boolean {
  return source.split('\n').some(line => /from\s+'exceljs'|^\s*import\s+'exceljs'|import\(\s*'exceljs'\s*\)/.test(line) && !/^\s*import\s+type\s/.test(line))
}

describe('workbook reader', () => {
  it('loads once, on first use, and returns a usable Workbook', async () => {
    const first = loadExcelJs()
    expect(loadExcelJs()).toBe(first)
    const Excel = await first
    const workbook = new Excel.Workbook()
    workbook.addWorksheet('Check')
    expect(workbook.worksheets).toHaveLength(1)
  })

  it('is the only server module that loads the package, so API start-up stays fast', () => {
    const directory = fileURLToPath(new URL('.', import.meta.url))
    const loaders = readdirSync(directory, { recursive: true, encoding: 'utf8' })
      .filter(path => path.endsWith('.ts') && !path.endsWith('.test.ts'))
      .filter(path => loadsThePackage(readFileSync(`${directory}${path}`, 'utf8')))
      .map(path => path.replaceAll('\\', '/'))
    expect(loaders).toEqual(['spreadsheet.ts'])
  })
})
