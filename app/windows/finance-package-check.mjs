import { expect } from '@playwright/test'
import JSZip from 'jszip'
import { cancelPair } from './finance-capture-check.mjs'
import { checkAccess } from './accessibility-check.mjs'

const ns='http://schemas.microsoft.com/dynamics/2015/01/DataManagement'
const document=(name,body)=>Buffer.from('\ufeff<DataManagementPackage'+name+' xmlns="'+ns+'">'+body+'</DataManagementPackage'+name+'>','utf16le')
const cols=['LEGALENTITYID,ADDRESSCOUNTRYREGIONISOCODE','LEGALENTITYID,NAME,ACCOUNTINGCURRENCY,FISCALCALENDAR,CHARTOFACCOUNTS']
function projection(index){
  const name=['Legal entities','Ledger'][index]
  const fields=cols[index].split(',').map(k=>'<EntityMap><EntityField>'+k+'</EntityField><XMLField>'+k+'</XMLField></EntityMap>').join('')
  return '<DataManagementPackageEntityData><EntityName>'+name+'</EntityName><SourceFormat>CSV</SourceFormat>'+
    '<InputFilePath>'+name+'.csv</InputFilePath><EntityMapList>'+fields+'</EntityMapList><QueryData/></DataManagementPackageEntityData>'
}
async function fixture(kind){
  const header='<PackageType>DefinitionGroup</PackageType><PackageVersion>2</PackageVersion><ManifestType>Microsoft.Dynamics.AX.Framework.Tools.DataManagement.Serialization.DataManagementPackageManifest</ManifestType>'
  let rows=projection(0)+projection(1)
  if(kind==='mapping')rows=rows.replace('<XMLField>NAME','<XMLField>FISCALCALENDAR')
  if(kind==='filter')rows=rows.replace('<QueryData/>','<QueryData>private error</QueryData>')
  if(kind==='duplicate')rows+=projection(1)
  const manifest=document('Manifest','<DefinitionGroupName>finance-test-etag</DefinitionGroupName><PackageEntityList>'+rows+'</PackageEntityList>')
  return new JSZip().file('PackageHeader.xml',document('Header',header))
    .file('Manifest.xml',kind==='invalid'?'<bad/>':manifest)
    .file('Legal entities.csv',cols[0]+'\r\nABC,US\r\n')
    .file('Ledger.csv',cols[1]+(kind==='extra'?',OTHER':'')+'\n'+(kind==='company'?'XYZ':'ABC')+',Private name,CAD,January,"Group, North"'+(kind==='extra'?',sensitive':''))
    .generateAsync({type:'nodebuffer',compression:'DEFLATE'})
}

export async function checkPackage(page,dialog,field,button,download){
  const mode=dialog.getByRole('combobox',{name:'Source',exact:true})
  await mode.selectOption('package')
  const date=field('Package export date (UTC)')
  const reviewed=dialog.getByLabel('I checked the export date, source host and company for this package.')
  const inspect=button('Review Finance package')
  const upload=async kind=>{
    await field('Finance package ZIP').setInputFiles({name:'sample.zip',mimeType:'application/zip',buffer:await fixture(kind)})
    await expect(inspect).toBeDisabled()
    await date.fill('2024-06-03')
    await reviewed.check()
    if (kind === 'cancel') return cancelPair(page,true)
    await inspect.click()
  }
  await upload('cancel')
  await expect(field('Finance package ZIP')).toHaveValue('')
  await expect(reviewed).not.toBeChecked()
  for(const kind of ['company','filter','mapping','extra','duplicate','invalid']){
    await upload(kind)
    await expect(dialog).toContainText(kind==='company'?'Company code differs':'Unsupported Finance package')
    await expect(button('Download private snapshot')).toHaveCount(0)
    await expect(dialog).not.toContainText('private error')
  }
  await upload('valid')
  await expect(dialog).toContainText('Reported export 2024-06-03')
  await checkAccess(page,'Finance CSV package')
  const first=await download('Download private snapshot')
  expect(first.values).toEqual({country:'US',currency:'CAD',calendar:'January',ledger:'Group, North'})
  expect(JSON.stringify(first)).not.toMatch(/Private name|finance-test-etag|sample.zip/)
  await inspect.click()
  const second=await download('Download private snapshot')
  expect({...second,importedAt:first.importedAt}).toEqual(first)
  await button('Clear Finance package').click()
  await expect(button('Download private snapshot')).toHaveCount(0)
  await mode.selectOption('snapshot')
  await field('Open private snapshot').setInputFiles({name:'private.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(first))})
  await expect(dialog).toContainText('Host supplied by the reviewer')
  await mode.selectOption('exports')
}
