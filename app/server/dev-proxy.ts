import { existsSync, readFileSync } from 'node:fs'
import { parse } from 'dotenv'
import { apiPort } from './api-port.js'

// Never populate Vite's environment with API credentials from the repository root.
export function devApiTarget(file: URL, override: string | undefined) {
  const port = override ?? (existsSync(file) ? parse(readFileSync(file)).PORT : undefined)
  return 'http://127.0.0.1:' + apiPort(port)
}
