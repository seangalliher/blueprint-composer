import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ensureEnvFile, runSetupBootstrap } from './setup-cli'

describe('first-run setup bootstrap (#81)', () => {
  it('creates .env from .env.example once and never overwrites an existing .env', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pbc-setup-cli-'))
    try {
      writeFileSync(join(dir, '.env.example'), 'PORT=4174\n# COPILOT_STUDIO_TRANSPORT=mcp\n', 'utf8')

      const created = ensureEnvFile(dir)
      expect(created.action).toBe('created')
      expect(readFileSync(join(dir, '.env'), 'utf8')).toContain('PORT=4174')

      // Modify .env and verify a second run preserves custom user settings verbatim.
      writeFileSync(join(dir, '.env'), 'PORT=4199\nCOPILOT_STUDIO_TRANSPORT=browser\n', 'utf8')
      const preserved = ensureEnvFile(dir)
      expect(preserved.action).toBe('preserved')
      expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('PORT=4199\nCOPILOT_STUDIO_TRANSPORT=browser\n')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('passes offline setup check on a fresh clone even before the optional MCP bridge is installed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pbc-setup-bootstrap-'))
    try {
      writeFileSync(join(dir, '.env.example'), 'PORT=4174\n# COPILOT_STUDIO_TRANSPORT=mcp\n', 'utf8')
      const result = await runSetupBootstrap(dir, {
        env: {},
        checkPortAvailable: async () => true,
        checkBridge: () => ({ state: 'missing' }),
        probeHost: async () => ({ status: 'no-host', directories: [], hosts: [], ignored: [] }),
      })
      expect(result.env.action).toBe('created')
      expect(result.report.ok).toBe(true)
      expect(result.report.checks.find(c => c.id === 'studio-bridge')?.status).toBe('warn')
      expect(result.nextSteps.some(step => step.includes('studio:install'))).toBe(true)
      expect(result.nextSteps.some(step => step.includes('npm run dev --prefix app'))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
