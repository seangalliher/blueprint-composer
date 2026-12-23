import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BRIDGE_PACKAGE, SUPPORTED_BRIDGE_VERSIONS } from './bridge.js'

export interface FakeBridgeOptions {
  name?: string
  version?: string
  /** Raw manifest text, for a manifest that cannot be read. */
  manifest?: string
}

/** Writes a stand-in for the bridge package: the files the locator checks, and no behavior. Returns the entry point. */
export function writeFakeBridgePackage(packageDirectory: string, options: FakeBridgeOptions = {}): string {
  mkdirSync(join(packageDirectory, 'server'), { recursive: true })
  const entry = join(packageDirectory, 'server', 'mcp.mjs')
  writeFileSync(entry, '// Stand-in for the bridge entry point.\n')
  writeFileSync(join(packageDirectory, 'package.json'), options.manifest ?? JSON.stringify({ name: options.name ?? BRIDGE_PACKAGE, version: options.version ?? SUPPORTED_BRIDGE_VERSIONS[0] }))
  return entry
}

/** The layout `npm ci` leaves behind: the package inside the install project's node_modules. */
export function writeFakeBridgeProject(projectDirectory: string, options?: FakeBridgeOptions): string {
  return writeFakeBridgePackage(join(projectDirectory, 'node_modules', ...BRIDGE_PACKAGE.split('/')), options)
}

/** An install project as the repository ships it, before anything is installed: a manifest and its lockfile. */
export function writeFakeInstallProject(projectDirectory: string): void {
  mkdirSync(projectDirectory, { recursive: true })
  writeFileSync(join(projectDirectory, 'package.json'), '{}')
  writeFileSync(join(projectDirectory, 'package-lock.json'), '{}')
}
