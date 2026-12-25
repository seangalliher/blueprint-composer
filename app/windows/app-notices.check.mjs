import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { verifyRuntime } from './verify-runtime.mjs'
import { appNotices } from './write-app-notices.mjs'

test('keeps only lockfile-pinned runtime packages in the offline payload',t=>{
  const root=mkdtempSync(join(tmpdir(),'composer-offline-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const write=(path,value)=>writeFileSync(join(root,path),JSON.stringify(value))
  const pin={version:'1.0.1',integrity:'sha512-'+Buffer.alloc(64).toString('base64')}
  const runtime={'node_modules/example':pin}
  mkdirSync(join(root,'node_modules/example'),{recursive:true})
  write('package-lock.json',{packages:{...runtime,'node_modules/editor':{...pin,dev:true}}})
  write('node_modules/example/package.json',{name:'example',version:pin.version})
  const manifest='node_modules/.package-lock.json'
  write(manifest,{packages:runtime})
  assert.equal(verifyRuntime(root),1)
  write(manifest,{packages:{}})
  assert.throws(()=>verifyRuntime(root))
  write(manifest,{packages:{'node_modules/example':{...pin,integrity:'changed'}}})
  assert.throws(()=>verifyRuntime(root))
  write(manifest,{packages:runtime})
  mkdirSync(join(root,'node_modules/editor'))
  assert.throws(()=>verifyRuntime(root),/Unexpected module/)
})

test('ships notices from the locked application including bundled components', () => {
  const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'))
  const text = appNotices(process.cwd(), packages)
  const production = Object.entries(packages).filter(([path, entry]) => path && !entry.dev)
  assert.equal(text.match(/^Package node_modules\//gm).length, production.length)
  for (const name of ['agent-host-protocol.txt', 'react-compiler-runtime.txt', 'saxes.txt',
    'LICENCE.md', 'README.md · License', 'ThirdPartyNotices.txt', 'dist/licenses/LICENSE_PDFJS',
    'lib-vendor/d3-scale/LICENSE', 'lib/webp_codec.LICENSE']) {
    assert.ok(text.includes('\n' + name + '\n'), name)
  }
  assert.ok(!text.includes(process.cwd()))
})

test('rejects missing, empty, mismatched and unreviewed package licenses', t => {
  const root = mkdtempSync(join(tmpdir(), 'composer-notices-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'node_modules/saxes')
  mkdirSync(join(dir, 'node_modules/other'), { recursive: true })
  writeFileSync(join(dir, 'node_modules/other/LICENSE'), 'unrelated')
  writeFileSync(join(dir, 'NOTICE'), 'supplemental')
  writeFileSync(join(dir, 'license.js'), 'unrelated')
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'saxes', version: '99.0.0' }))
  const record = { version: '99.0.0', license: 'ISC' }
  const collect = () => appNotices(root, { 'node_modules/saxes': record })
  assert.throws(collect, /missing license/)
  writeFileSync(join(dir, 'LICENSE'), ' ')
  assert.throws(collect, /Empty/)
  writeFileSync(join(dir, 'LICENSE'), 'example')
  assert.ok(!collect().includes('unrelated'))
  record.version = '6.0.0'
  assert.throws(collect, /installed dependency/)
  assert.throws(() => appNotices(root, { 'node_modules/..': record }), /Invalid package path/)
})
