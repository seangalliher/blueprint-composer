import { afterEach, describe, expect, it, vi } from 'vitest'
import { addProcessWorkflow, parseProcessCatalogResponse, saveManagedProcess } from '../components/ProcessCatalogView'
import { initialProcessCatalog } from '../domain/process-catalog'
import { getSeedBlueprints } from '../domain/seeds'

const fixture = initialProcessCatalog(getSeedBlueprints())[0]
const workflowInput = {
  name: 'UI test draft',
  url: 'https://copilotstudio.preview.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222222',
  blueprintVersion: 1,
  lifecycle: 'unknown' as const,
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('process catalog response boundary', () => {
  it('accepts the direct catalog array, including an empty library', () => {
    expect(parseProcessCatalogResponse([fixture])).toEqual([fixture])
    expect(parseProcessCatalogResponse([])).toEqual([])
  })

  it.each([null, { processes: [fixture] }, { updated: false }, [{ ...fixture, outcome: { ...fixture.outcome, actualValue: 100 } }], [fixture, fixture]])('rejects malformed or ambiguous catalog responses', response => {
    expect(() => parseProcessCatalogResponse(response)).toThrow('invalid process catalog')
  })
})

describe('workflow registration', () => {
  it('adds only a user-linked workflow without mutating the saved process', () => {
    const process = addProcessWorkflow(fixture, { ...workflowInput, verification: 'browser-verified' } as typeof workflowInput)
    expect(process.workflows[0]).toMatchObject({ ...workflowInput, verification: 'user-linked' })
    expect(process.workflows[0].linkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(fixture.workflows).toEqual([])
    expect(process.version).toBe(fixture.version)
  })

  it.each(['https://example.com/workflow', `${workflowInput.url}?token=private`, `${workflowInput.url}#details`, workflowInput.url.replace('https://', 'https://user:password@')])('rejects a noncanonical workflow URL before any request', url => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(() => addProcessWorkflow(fixture, { ...workflowInput, url })).toThrow('canonical Copilot Studio workflow URL')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects duplicate workflow identities across the two Studio hosts', () => {
    const process = addProcessWorkflow(fixture, workflowInput)
    expect(() => addProcessWorkflow(process, { ...workflowInput, url: workflowInput.url.replace('.preview', '') })).toThrow('linked only once')
    expect(process.workflows).toHaveLength(1)
  })
})

describe('process save acknowledgements', () => {
  it('sends the whole validated record and adopts only the confirmed server version', async () => {
    const draft = { ...fixture, ownerRole: ' Process owner ' }
    const saved = { ...draft, ownerRole: 'Process owner', version: fixture.version + 1 }
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(saved), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await saveManagedProcess(draft, false)).toEqual(saved)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ ...draft, ownerRole: 'Process owner' })
    expect(draft.ownerRole).toBe(' Process owner ')
    expect(draft.version).toBe(fixture.version)
  })

  it('accepts a version-one create acknowledgement', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(fixture), { status: 201 })))
    expect(await saveManagedProcess(fixture, true)).toEqual(fixture)
  })

  it('retains all local edits and their base version when the server returns 409', async () => {
    const draft = addProcessWorkflow({ ...fixture, name: 'Unsaved name', outcome: { ...fixture.outcome, description: 'Unsaved intended outcome' } }, workflowInput)
    const before = structuredClone(draft)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Process version is stale. Reload before saving.' }), { status: 409 })))
    await expect(saveManagedProcess(draft, false)).rejects.toThrow('version is stale')
    expect(draft).toEqual(before)
  })

  it.each([{ updated: false }, { success: true }, fixture, { ...fixture, id: 'another-process', version: fixture.version + 1 }])('does not replace edits with a generic, stale, or wrong-record success response', async response => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(response), { status: 200 })))
    await expect(saveManagedProcess({ ...fixture, name: 'Local change' }, false)).rejects.toThrow('Your edits are retained')
  })

  it('validates all fields before attempting a save', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(saveManagedProcess({ ...fixture, ownerRole: '' }, false)).rejects.toThrow('ownerRole')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})