/**
 * Development runner for `npm run dev:api`: starts the API and restarts it when a source file it loads changes.
 * It replaces Node's `--watch-path`, which also restarts on read-only file access when the volume updates last-access
 * times and so drops the in-memory Copilot Studio sign-in (#86). `tsx watch` is not an option on Windows (#75).
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { SourceChangeTracker } from './dev-watch.js'
import { APP_DIRECTORY } from './paths.js'

const WATCHED_ROOTS = [join(APP_DIRECTORY, 'server'), join(APP_DIRECTORY, 'src', 'domain')]
const DEBOUNCE_MS = 200
const STOP_TIMEOUT_MS = 5_000

const watchers: FSWatcher[] = []
let child: ChildProcess | undefined
let timer: NodeJS.Timeout | undefined
let restarting = false
let restartQueued = false
let closing = false

function log(message: string): void {
  process.stdout.write(`${message}\n`)
}

function start(): void {
  const started = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { cwd: APP_DIRECTORY, stdio: 'inherit' })
  child = started
  started.once('error', error => log(`Could not start the API: ${error.message}`))
  started.once('exit', (code, signal) => {
    if (child === started) child = undefined
    if (!closing && !restarting) log(`The API stopped (${signal ?? `exit code ${code}`}). Waiting for a source change to start it again.`)
  })
}

function stop(): Promise<void> {
  const current = child
  if (!current || current.exitCode !== null || current.signalCode !== null) return Promise.resolve()
  return new Promise(resolve => {
    const force = setTimeout(() => current.kill('SIGKILL'), STOP_TIMEOUT_MS)
    current.once('exit', () => {
      clearTimeout(force)
      resolve()
    })
    current.kill()
  })
}

async function restart(): Promise<void> {
  if (restarting) {
    restartQueued = true
    return
  }
  restarting = true
  try {
    log("Restarting 'server/index.ts' after a source change")
    await stop()
    if (!closing) start()
  } finally {
    restarting = false
  }
  if (restartQueued && !closing) {
    restartQueued = false
    schedule()
  }
}

function schedule(): void {
  if (closing) return
  clearTimeout(timer)
  timer = setTimeout(() => void restart(), DEBOUNCE_MS)
}

function watchRoot(root: string): void {
  const tracker = new SourceChangeTracker(root)
  tracker.seed()
  const watcher = watch(root, { recursive: true }, (_event, filename) => {
    if (filename ? tracker.hasChanged(filename) : tracker.reconcile()) schedule()
  })
  watcher.on('error', error => log(`Watching ${root} failed: ${error.message}`))
  watchers.push(watcher)
}

function shutdown(): void {
  if (closing) return
  closing = true
  clearTimeout(timer)
  for (const watcher of watchers) watcher.close()
  void stop().then(() => process.exit(0))
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.on(signal, shutdown)
process.on('exit', () => {
  if (child && child.exitCode === null) child.kill()
})

for (const root of WATCHED_ROOTS) watchRoot(root)
start()
