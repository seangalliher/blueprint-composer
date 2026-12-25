import assert from 'node:assert/strict'
import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import { join } from 'node:path'

const json=path=>JSON.parse(readFileSync(path,'utf8'))

// npm ci verifies tarball integrity. Also verify what actually ships, including
// nested dependencies, against the production half of the reviewed app lock.
export function verifyRuntime(root) {
  const lock=json(join(root,'package-lock.json')).packages
  const installed=json(join(root,'node_modules','.package-lock.json')).packages
  const expected=Object.keys(lock).filter(path=>path && !lock[path].dev).sort()
  assert.ok(expected.length)
  assert.deepEqual(Object.keys(installed).sort(),expected)
  const modules=new Set()
  function scan(folder) {
    for (const entry of readdirSync(join(root,folder),{withFileTypes:true})) {
      const path=folder+'/'+entry.name
      assert.ok(entry.isFile() || entry.isDirectory(),'Unexpected link or special file in '+path)
      if (path==='node_modules/.package-lock.json') continue
      if (/(^|\/)node_modules(?:\/@[^/]+)?$/.test(folder)) {
        assert.ok(entry.isDirectory(),'Unexpected file '+path)
        if (!entry.name.startsWith('@')) {
          assert.ok(Object.hasOwn(installed,path),'Unexpected module '+path)
          modules.add(path)
        }
      }
      if (entry.isDirectory()) scan(path)
    }
  }
  assert.ok(lstatSync(join(root,'node_modules')).isDirectory())
  scan('node_modules')
  assert.deepEqual([...modules].sort(),expected)
  for (const path of expected) {
    const pin=lock[path]
    assert.match(pin.integrity,/^sha512-[A-Za-z0-9+/]+=*$/)
    assert.equal(installed[path].integrity,pin.integrity)
    assert.equal(installed[path].version,pin.version)
    assert.ok(!pin.link && !pin.hasInstallScript && !pin.inBundle)
    const pkg=json(join(root,path,'package.json'))
    assert.ok(path.endsWith('node_modules/'+pkg.name))
    assert.notEqual(pkg.name.toLowerCase(),'@microsoft/copilot-studio-mcp')
    assert.equal(pkg.version,pin.version)
  }
  return expected.length
}

if (import.meta.main) console.log('Verified offline packages',verifyRuntime(process.cwd()))
