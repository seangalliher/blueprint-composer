import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_DIRECTORY } from './paths.js'

/** The version in app/package.json, which is the one place the project version is kept. */
export const APP_VERSION: string = (JSON.parse(readFileSync(join(APP_DIRECTORY, 'package.json'), 'utf8')) as { version: string }).version
