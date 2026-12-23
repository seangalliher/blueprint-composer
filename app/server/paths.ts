import { existsSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Finds the `app/` package directory whether running TypeScript source (`app/server/*.ts`)
 * or compiled JavaScript (`app/dist-server/*.js`).
 */
export function resolveAppDirectory(fromUrl: string = import.meta.url): string {
  let current = dirname(fileURLToPath(fromUrl))
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(join(current, 'package.json'))) return current
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return resolve(dirname(fileURLToPath(fromUrl)), '..')
}

export const APP_DIRECTORY = resolveAppDirectory()
export const REPO_ROOT = dirname(APP_DIRECTORY)
export const DEFAULT_DATA_DIRECTORY = `${join(REPO_ROOT, 'local-data')}${sep}`
export const DEFAULT_ENV_PATH = join(REPO_ROOT, '.env')
export const BRIDGE_INSTALL_DIRECTORY_PATH = `${join(REPO_ROOT, 'tools', 'studio-bridge')}${sep}`
export const STUDIO_CONTRACT_DIRECTORY = `${join(REPO_ROOT, 'local-data', 'studio-contract')}${sep}`
