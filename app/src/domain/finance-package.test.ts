import { it, expect } from 'vitest'
import JSZip from 'jszip'
import { financeArchive, packageLimit } from './finance-archive'
import { financeCsv } from './finance-package'
import { packageSnapshot, reopen } from './company-snapshot'
import { sourceWarning } from './finance-coverage'

function sample() {
  return new JSZip().file('PackageHeader.xml','header').file('Manifest.xml','manifest')
    .file('Legal entities.csv','company').file('Ledger.csv','ledger')
}
const unpack = (zip: JSZip) => zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'})
  .then(data => financeArchive(data, new AbortController().signal))

it('limits ZIP membership, path names, duplicates, integrity and decompressed sizes',async () => {
  expect((await unpack(sample())).get('ledger.csv')).toBe('ledger')
  for (const zip of [sample().file('extra.csv','x'),sample().remove('Ledger.csv'),
    sample().remove('Ledger.csv').file('../Ledger.csv','x',{createFolders:false}),
    sample().remove('Ledger.csv').file('MANIFEST.xml','x'),
    sample().file('Ledger.csv','x'.repeat(131073))]) await expect(unpack(zip)).rejects.toThrow()
  const raw = await sample().generateAsync({type:'arraybuffer'})
  new Uint8Array(raw)[30 + 'PackageHeader.xml'.length] ^= 1
  await expect(financeArchive(raw,new AbortController().signal)).rejects.toThrow()
  await expect(financeArchive(new ArrayBuffer(packageLimit+1),new AbortController().signal)).rejects.toThrow()
  const stop = new AbortController()
  stop.abort()
  await expect(financeArchive(raw,stop.signal)).rejects.toThrow()
})

it('accepts a single CSV row, matching complete fields by name and decoding quoted commas',()=>{
  expect(financeCsv('NAME,LegalEntityId\r\n"Main ""A"", group",ABC\r\n','LegalEntityId,Name'))
    .toEqual({NAME:'Main "A", group',LEGALENTITYID:'ABC'})
  for (const text of ['A,A\nX,Y','A,B,C\nX,Y,Z','A,B\nX','A,B\nX,Y\nX,Y','A,B\n"X,Y','A,B\nX,','A,B\nX,Y\n\n'])
    expect(()=>financeCsv(text,'A,B')).toThrow()
})

it('preserves the declared source separately on reopen and respects the cutoff',()=>{
  const file = packageSnapshot('demo.operations.dynamics.com','ABC','2024-02-01',
    {country:'US',currency:'USD',calendar:'Calendar',ledger:'Group'})!
  expect(file).toMatchObject({profile:'composer.finance.dmf.csv.v1'})
  expect(reopen(JSON.stringify(file))).toEqual(file)
  expect(sourceWarning(file,'2024-02-02')).toContain('Stale')
  expect(sourceWarning(file,'2024-02-01')).toBeUndefined()
  for (const patch of [{exportDay:'2999-01-01'},{profile:'other'},{schema:'composer.private.finance.v1'}, {raw:'private'}])
    expect(reopen(JSON.stringify({...file,...patch}))).toBeUndefined()
})
