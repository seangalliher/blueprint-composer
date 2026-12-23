import { deepStrictEqual, ok } from 'node:assert/strict'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// AD-0014. Review the Microsoft package and its terms again on a pin change.
const connector = '@microsoft/copilot-studio-mcp'
const version = '1.0.4'
const integrity =
  'sha512-tIPLXIft4Lru4WJXLe+mjNzYIatcIJfPGa6QCCXXhSFMOdnHv/KI2hSx/M1t0++tRgBCsyIFCRxayS5ybozRZg=='

export function verifyConnectorPackage(stage: string) {
  const tools = join(stage, 'tools')
  const bridge = join(tools, 'studio-bridge')
  for (const path of [tools, bridge]) ok(lstatSync(path).isDirectory(), 'Expected a regular tools directory')
  deepStrictEqual(readdirSync(tools), ['studio-bridge'])
  deepStrictEqual(readdirSync(bridge).sort(), ['package-lock.json', 'package.json'])
  for (const file of readdirSync(bridge))
    ok(lstatSync(join(bridge, file)).isFile(), 'Expected a regular manifest')
  const manifest = JSON.parse(readFileSync(join(bridge, 'package.json'), 'utf8'))
  const lock = JSON.parse(readFileSync(join(bridge, 'package-lock.json'), 'utf8'))
  deepStrictEqual(manifest.dependencies, { [connector]: version })
  deepStrictEqual(Object.keys(lock.packages).sort(), ['', 'node_modules/' + connector])
  const pin = lock.packages['node_modules/' + connector]
  ok(pin.version === version && pin.integrity === integrity, 'Review connector version and digest')
  for (const name of ['package.json', 'package-lock.json']) {
    const data = JSON.parse(readFileSync(join(stage, 'app', name), 'utf8'))
    ok(!JSON.stringify(data).toLowerCase().includes(connector), 'Connector in application dependencies')
  }
}

if (import.meta.main) verifyConnectorPackage(process.argv[2])
