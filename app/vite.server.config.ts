import { builtinModules } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  dependencies?: Record<string, string>
}

const externalPackages = Object.keys(pkg.dependencies ?? {})
const nodeBuiltins = new Set([
  ...builtinModules,
  ...builtinModules.map(name => `node:${name}`),
  'node:sqlite',
])

function isExternal(id: string): boolean {
  if (nodeBuiltins.has(id) || id.startsWith('node:')) return true
  return externalPackages.some(name => id === name || id.startsWith(`${name}/`))
}

export default defineConfig({
  build: {
    ssr: true,
    target: 'node24',
    outDir: 'dist-server',
    emptyOutDir: true,
    sourcemap: false,
    minify: false,
    rolldownOptions: {
      input: {
        index: resolve(import.meta.dirname, 'server/index.ts'),
        'agent-host/probe-cli': resolve(import.meta.dirname, 'server/agent-host/probe-cli.ts'),
      },
      external: isExternal,
      output: {
        format: 'es',
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
      },
    },
  },
})
