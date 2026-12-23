import { readFileSync, mkdtempSync, mkdirSync, cpSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { verifyConnectorPackage } from './verify-connector-package'

test('Windows payload keeps the reviewed connector separate from Composer', () => {
  const stage = mkdtempSync(join(tmpdir(), 'connector-stage-'))
  try {
    const bridge = join(stage, 'tools', 'studio-bridge')
    mkdirSync(bridge, { recursive: true })
    mkdirSync(join(stage, 'app'))
    for (const name of ['package.json', 'package-lock.json']) {
      cpSync(join('../tools/studio-bridge', name), join(bridge, name))
      cpSync(name, join(stage, 'app', name))
    }
    verifyConnectorPackage(stage)
    mkdirSync(join(bridge, 'node_modules'))
    expect(() => verifyConnectorPackage(stage)).toThrow()
    rmSync(join(bridge, 'node_modules'), { recursive: true })
    writeFileSync(
      join(stage, 'app', 'package-lock.json'),
      JSON.stringify({ packages: { 'node_modules/@microsoft/copilot-studio-mcp': {} } }),
    )
    expect(() => verifyConnectorPackage(stage)).toThrow(/application dependencies/)
    cpSync('package-lock.json', join(stage, 'app', 'package-lock.json'))
    const lock = join(bridge, 'package-lock.json')
    const pin = JSON.parse(readFileSync(lock, 'utf8'))
    pin.packages['node_modules/@microsoft/copilot-studio-mcp'].integrity = 'changed'
    writeFileSync(lock, JSON.stringify(pin))
    expect(() => verifyConnectorPackage(stage)).toThrow(/digest/)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
})
