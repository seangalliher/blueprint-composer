import { chromium, type Browser, type Frame, type Route } from 'playwright-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { studioReviewOutputSchema, type StudioDraftPlan } from '../src/domain/studio-draft.js'
import { agentModelCatalog, supersededCatalogVersions } from '../src/domain/agent-models.js'
import { BrowserStudioAuthor, fitCanvasToView, formatStudioDraftInstructions, insertTokenButton, nativeStudioModelLabel, probeStudioDraftAccess, readStudioTokens, renameAgentNode, sameStudioModelLabel, selectStudioDraftModel, StudioDraftTarget, studioModelOptionIndex, validateStudioDraftPlan, verifyStudioBindings, verifyStudioDraftAgent, verifyStudioDraftGraph, verifyStudioDraftInstructions } from './studio-author.js'

const origin = 'https://copilotstudio.preview.microsoft.com'
const environment = '11111111-1111-1111-1111-111111111111'
const workflow = (id: string) => `${origin}/environments/${environment}/flows/${id.repeat(8)}-${id.repeat(4)}-${id.repeat(4)}-${id.repeat(4)}-${id.repeat(12)}`
const configuration = { workflowUrl: workflow('2'), browserEndpoint: 'http://127.0.0.1:9223' }
const listing = `${origin}/environments/${environment}/workflows`
const plan = (): StudioDraftPlan => ({
  kind: 'tool-free-review-draft', name: 'PBC Equipment request v3',
  processId: 'process-equipment', processVersion: 2, blueprintId: 'employee-equipment-request', blueprintVersion: 3,
  inputName: 'Case details', agents: [{ sourceNodeId: 'review', name: '1. Equipment review', instructions: 'Prepare review material only. No actions.', outputSchema: structuredClone(studioReviewOutputSchema), model: { id: 'claude-opus-5', label: 'Claude Opus 5', selection: 'selected', catalogVersion: agentModelCatalog.version } }],
  unconfiguredNodeIds: ['approval', 'fulfilment'], publish: false, execute: false,
})

describe('native browser review references', () => {
  it.each([2, 4])('requires the immediately preceding role and fields for %i agents', count => {
    const draft = plan()
    draft.agents = Array.from({ length: count }, (_, i) => ({
      ...draft.agents[0]!, sourceNodeId: 'review-' + i, name: (i + 1) + '. Review ' + i,
    }))
    const nodes = draft.agents.map((a, i) => ({ type: 'action' as const, id: 'Review_' + i, name: a.name })).reverse()
    const start = "triggerBody()?['text']"
    verifyStudioBindings(draft, 0, nodes, [start])
    expect(() => verifyStudioBindings(draft, 0, nodes, [start, start])).toThrow()
    for (let i = 1; i < count; i++) {
      const previous = 'Review_' + (i - 1)
      const fields = ['reviewBrief', 'missingFacts', 'requiresHumanReview', 'executionState']
      const refs = [start, ...fields.map(f => `outputs('${previous}')?['body/${f}']`)]
      verifyStudioBindings(draft, i, nodes, refs)
      for (const wrong of [
        refs.slice(1), refs.slice(0, -1), [...refs, start], refs.with(0, "triggerBody()?['other']"),
        refs.with(1, refs[2]!), refs.with(3, refs[4]!),
        refs.with(1, refs[1]!.replace(previous, previous + '0')),
        refs.with(2, refs[2]!.replace(previous, 'Review_' + i)),
        refs.with(4, refs[4]! + ' extra'),
      ]) expect(() => verifyStudioBindings(draft, i, nodes, wrong)).toThrow()
      expect(() => verifyStudioBindings(draft, i, [...nodes, ...nodes], refs)).toThrow()
    }
  })
})

describe('Studio draft plan safety', () => {
  it('accepts the bounded review plan and retains unconfigured nodes', () => {
    const value = plan()
    expect(() => validateStudioDraftPlan(value)).not.toThrow()
    expect(value.unconfiguredNodeIds).toEqual(['approval', 'fulfilment'])
  })

  it.each(['publish', 'execute'] as const)('rejects %s authorization', key => {
    const value = plan()
    Object.assign(value, { [key]: true })
    expect(() => validateStudioDraftPlan(value)).toThrow('unpublished, unexecuted')
  })

  it('rejects absent, extra, duplicate, or unnamed review roles', () => {
    for (const count of [0, 5]) {
      const value = plan()
      value.agents = Array.from({ length: count }, () => value.agents[0]!)
      expect(() => validateStudioDraftPlan(value)).toThrow()
    }
    const duplicate = plan()
    duplicate.agents.push({ ...duplicate.agents[0]!, name: '2. Equipment review' })
    expect(() => validateStudioDraftPlan(duplicate)).toThrow('source IDs')
    const unnamed = plan()
    unnamed.agents[0]!.name = 'Agent'
    expect(() => validateStudioDraftPlan(unnamed)).toThrow('role names')
  })

  it('requires the pinned version in a bounded name', () => {
    for (const name of ['Existing workflow', 'PBC Equipment request v2', 'PBC Equipment\nrequest v3', `PBC ${'x'.repeat(121)} v3`]) {
      expect(() => validateStudioDraftPlan({ ...plan(), name })).toThrow('name')
    }
    expect(() => validateStudioDraftPlan({ ...plan(), name: 'PBC Equipment request v3 a1b2c3d4' })).not.toThrow()
  })

  it('does not coerce missing source identifiers to strings', () => {
    for (const field of ['processId', 'blueprintId']) {
      const value = plan()
      Object.assign(value, { [field]: undefined })
      expect(() => validateStudioDraftPlan(value)).toThrow('identity')
    }
    const value = plan()
    Object.assign(value.agents[0]!, { sourceNodeId: undefined })
    expect(() => validateStudioDraftPlan(value)).toThrow('source IDs')
  })

  it('rejects relaxed output constants, extra properties, and source overlap', () => {
    const changed = plan()
    Object.assign(changed.agents[0]!.outputSchema.properties.requiresHumanReview, { const: false })
    expect(() => validateStudioDraftPlan(changed)).toThrow('output schema')
    const extra = plan()
    Object.assign(extra.agents[0]!.outputSchema.properties, { approved: { type: 'boolean' } })
    expect(() => validateStudioDraftPlan(extra)).toThrow('output schema')
    expect(() => validateStudioDraftPlan({ ...plan(), unconfiguredNodeIds: ['review'] })).toThrow('unconfigured')
  })

  it('requires an exact known model and never automatically selects an experimental model', () => {
    for (const model of [undefined, { ...plan().agents[0]!.model, id: 'unknown' }, { ...plan().agents[0]!.model, label: 'GPT-5 Chat' }, { ...plan().agents[0]!.model, catalogVersion: 'obsolete' }]) {
      const value = plan()
      Object.assign(value.agents[0]!, { model })
      expect(() => validateStudioDraftPlan(value)).toThrow('catalog model')
    }
    const experimental = plan()
    experimental.agents[0]!.model = { id: 'mistral-medium-3.5', label: 'Mistral Medium 3.5', selection: 'recommended', catalogVersion: agentModelCatalog.version }
    expect(() => validateStudioDraftPlan(experimental)).toThrow('experimental')
    experimental.agents[0]!.model.selection = 'selected'
    expect(() => validateStudioDraftPlan(experimental)).not.toThrow()
  })
})

describe('Studio draft plan catalog lifecycle', () => {
  afterEach(() => { vi.useRealTimers() })
  const pinned = (id: string, label: string, catalogVersion: string = agentModelCatalog.version, selection: 'recommended' | 'selected' = 'selected') => {
    const value = plan()
    value.agents[0]!.model = { id, label, selection, catalogVersion }
    return value
  }
  const superseded = supersededCatalogVersions[0]!

  it('refuses a retired model in a new plan but accepts it when verifying a draft that already exists', () => {
    const retired = pinned('gpt-5.5-chat', 'GPT-5.5 Chat')
    expect(() => validateStudioDraftPlan(retired)).toThrow('retired')
    expect(() => validateStudioDraftPlan(retired, { readback: false })).toThrow('no substitute')
    expect(() => validateStudioDraftPlan(retired, { readback: true })).not.toThrow()
  })

  it('accepts a retiring model in a new plan only until its retirement date', () => {
    const retiring = pinned('gpt-5-chat', 'GPT-5 Chat')
    vi.setSystemTime(new Date('2026-11-11T23:59:59Z'))
    expect(() => validateStudioDraftPlan(retiring)).not.toThrow()
    vi.setSystemTime(new Date('2026-11-12T00:00:00Z'))
    expect(() => validateStudioDraftPlan(retiring)).toThrow('retired')
    expect(() => validateStudioDraftPlan(retiring, { readback: true })).not.toThrow()
  })

  it('accepts a superseded catalog version only for readback of drafts created under it', () => {
    for (const value of [pinned('gpt-5-chat', 'GPT-5 Chat', superseded, 'recommended'), pinned('claude-opus-5', 'Claude Opus 5', superseded), pinned('gpt-5.5-chat', 'GPT-5.5 Chat', superseded)]) {
      expect(() => validateStudioDraftPlan(value)).toThrow('catalog model')
      expect(() => validateStudioDraftPlan(value, { readback: false })).toThrow('catalog model')
      expect(() => validateStudioDraftPlan(value, { readback: true })).not.toThrow()
    }
  })

  it.each([false, true])('still requires an exact catalog identity and a known version in readback mode %s', readback => {
    const unusable = [
      pinned('claude-opus-5', 'Claude Opus 5', 'obsolete'), pinned('claude-opus-5', 'Claude Opus 5', ''),
      pinned('unknown', 'Claude Opus 5'), pinned('unknown', 'Claude Opus 5', superseded),
      pinned('claude-opus-5', 'GPT-5 Chat'), pinned('claude-opus-5', 'GPT-5 Chat', superseded),
      Object.assign(plan(), { agents: [{ ...plan().agents[0]!, model: undefined }] }),
    ]
    for (const value of unusable) expect(() => validateStudioDraftPlan(value, { readback })).toThrow('catalog model')
  })

  it.each([false, true])('never accepts an automatically recommended experimental model in readback mode %s', readback => {
    const versions = readback ? [agentModelCatalog.version, superseded] : [agentModelCatalog.version]
    for (const version of versions) expect(() => validateStudioDraftPlan(pinned('mistral-medium-3.5', 'Mistral Medium 3.5', version, 'recommended'), { readback })).toThrow('experimental')
  })
})

describe('retained draft verification wiring', () => {
  const legacy = () => {
    const value = plan()
    value.agents[0]!.model = { id: 'gpt-5.5-chat', label: 'GPT-5.5 Chat', selection: 'selected', catalogVersion: supersededCatalogVersions[0]! }
    return value
  }
  const context = () => ({ signal: new AbortController().signal, onStage: vi.fn(), beforeCreate: vi.fn(), onCreated: vi.fn() })

  it.skipIf(process.env.PBC_STUDIO_MODEL_UI_TEST !== '1')('reopens synthetic two- and four-agent drafts through the retained browser adapter', async () => {
    const browser = await chromium.launch({ channel: 'msedge', headless: true })
    const session = await browser.newContext({ offline: true, serviceWorkers: 'block' })
    const page = await session.newPage()
    const connect = vi.spyOn(chromium, 'connectOverCDP').mockResolvedValue({
      isConnected: () => true, contexts: () => [session], close: async () => {},
    } as unknown as Browser)
    const saved = workflow('4')
    let html = '<p>Generator</p>'
    const unexpected: string[] = []
    try {
      await session.route('**/*', route => {
        const url = route.request().url()
        if (url === configuration.workflowUrl || url === saved) return route.fulfill({ contentType: 'text/html', body: html })
        unexpected.push(url)
        return route.abort()
      })
      await page.goto(configuration.workflowUrl)
      const draft = plan()
      const instructions = 'Check receipts.\nSOURCE_BLUEPRINT_JSON:\n{"sample":true}\nEND_SOURCE_BLUEPRINT_JSON.'
      const roles = Array.from({ length: 4 }, (_, i) => ({
        ...draft.agents[0]!, sourceNodeId: 'review-' + i, name: (i + 1) + '. Review ' + i, instructions,
        model: i % 2 ? { ...draft.agents[0]!.model!, id: 'gpt-5-chat', label: 'GPT-5 Chat' } : draft.agents[0]!.model!,
      }))
      async function inspect(count: number, issue = '') {
        draft.agents = roles.slice(0, count)
        const outputs = [['Review Brief','reviewBrief'],['Missing Facts','missingFacts'],
          ['Requires Human Review','requiresHumanReview'],['Execution State','executionState']]
        const panels = draft.agents.map((agent,i) => {
          const fault = i === count - 1 ? issue : ''
          const chips = [['Start','Case details',"triggerBody()?['text']"]]
          if (i) for (const [label,field] of outputs) {
            const key = fault === 'field' && field === 'reviewBrief' ? 'missingFacts' : field
            chips.push([roles[i-1]!.name,label!,`outputs('Review_${i-1}')?['body/${key}']`])
          }
          return `<button>${fault === 'role' ? roles[0]!.name : agent.name}</button>
            <button role="tab">Configure</button>
            <div role="textbox" aria-label="Agent instructions" style="white-space:pre-wrap">${instructions}${chips.map(([from,label,reference]) =>
              `\n${from} / ${label} = \n<button title="${reference}">${label}</button>`).join('')}</div>
            <textarea aria-label="JSON Schema">${JSON.stringify(agent.outputSchema)}</textarea>
            <button role="combobox" aria-label="Prompt model">${fault === 'model' ? roles[0]!.model.label : agent.model.label}</button>
            <button role="combobox" aria-label="Agent">New agent for this workflow</button>
            <button role="switch" aria-checked="false">Web search</button>
            <button role="switch" aria-checked="false">Request human assistance</button>
            ${fault === 'file' ? '<input type="file" hidden>' : ''}`
        })
        panels.unshift('<button>Trigger type: Manual.</button><input aria-label="Text label" value="Case details">')
        const nodes = ['Start',...draft.agents.map(a=>a.name)]
        html = `<nav aria-label="Workflow actions"><button>${draft.name}</button><button disabled>Save</button><span role="status">Draft</span></nav>
          <main role="application" aria-label="Workflow canvas">
          ${nodes.map((name,i)=>`<button role="group" data-id="${i?'Review_'+(i-1):'start'}" aria-label="${i?'Action':'Trigger'} node: ${name}" onclick="openPanel(${i})">${name}</button>
          ${i?`<div role="group" aria-label="Edge from ${i===1?'start':'Review_'+(i-2)} to Review_${i-1}">→</div>`:''}`).join('')}
          </main><section id="config" hidden aria-label="Node configuration panel"></section>
          <script>
          function openPanel(i){
            const p=document.querySelector('#config')
            p.innerHTML='<button onclick="this.parentElement.hidden=true">Close node panel</button>'+(${JSON.stringify(panels)})[i]
            p.hidden=false
            const input=p.querySelector('input[type=file]')
            if(input){const files=new DataTransfer();files.items.add(new File(['sample'],'example.txt'));input.files=files.files}
          }
          </script>`
        const callbacks = context()
        try { return await new BrowserStudioAuthor(configuration).verifySaved(draft, saved, callbacks) }
        finally {
          expect(callbacks.beforeCreate).not.toHaveBeenCalled()
          expect(callbacks.onCreated).not.toHaveBeenCalled()
        }
      }
      for (const count of [2,4]) {
        await expect(inspect(count)).resolves.toMatchObject({ verified:true, sourceNodeIds:roles.slice(0,count).map(a=>a.sourceNodeId) })
      }
      await expect(inspect(2,'role')).rejects.toThrow('exact planned role')
      await expect(inspect(2,'file')).rejects.toThrow('tool-free')
      await expect(inspect(4,'field')).rejects.toThrow('preceding native agent and field')
      await expect(inspect(4,'model')).rejects.toThrow('model differs')
      expect(unexpected).toEqual([])
    } finally {
      connect.mockRestore()
      await browser.close()
    }
  }, 45000)

  it('verifies an existing draft pinned to a superseded catalog and a retired model, but never creates one from it', async () => {
    const close = vi.fn(async () => {})
    const connect = vi.spyOn(chromium, 'connectOverCDP').mockResolvedValue({ isConnected: () => true, contexts: () => [], close } as unknown as Browser)
    try {
      await expect(new BrowserStudioAuthor(configuration).verifySaved(legacy(), workflow('4'), context())).rejects.toThrow('signed-in browser context')
      expect(connect).toHaveBeenCalledTimes(1)
      connect.mockClear()
      await expect(new BrowserStudioAuthor(configuration).create(legacy(), context())).rejects.toThrow('catalog model')
      const retired = legacy()
      retired.agents[0]!.model!.catalogVersion = agentModelCatalog.version
      await expect(new BrowserStudioAuthor(configuration).create(retired, context())).rejects.toThrow('retired')
      expect(connect).not.toHaveBeenCalled()
    } finally { connect.mockRestore() }
  })
})

describe('exact native model option selection', () => {
  const options = [
    { text: 'GPT-5 Chat\nGreat for most tasks', disabled: false },
    { text: 'Claude Opus 5 (default)\nPerform deep reasoning and structured problem solving', disabled: false },
    { text: 'Claude Fable 5\nExperimental\nPerform deep reasoning and structured problem solving', disabled: false },
  ]
  it('matches the exact model label while allowing the observed default annotation', () => {
    expect(studioModelOptionIndex('GPT-5 Chat', options)).toBe(0)
    expect(studioModelOptionIndex('Claude Opus 5', options)).toBe(1)
    expect(studioModelOptionIndex('Claude Fable 5', options)).toBe(2)
  })
  it('rejects absent, disabled, duplicated, and substring model choices without default fallback', () => {
    for (const label of ['GPT-5', 'Claude Opus', 'unknown']) expect(() => studioModelOptionIndex(label, options)).toThrow('unavailable')
    expect(() => studioModelOptionIndex('Claude Opus 5', [{ ...options[1]!, disabled: true }])).toThrow('disabled')
    expect(() => studioModelOptionIndex('Claude Opus 5', [...options, options[1]!])).toThrow('ambiguous')
  })

  it('treats a hyphen and a space as the same spelling of one model but never a different model', () => {
    expect(sameStudioModelLabel('GPT 6 Luna (default)', 'GPT-6 Luna')).toBe(true)
    expect(sameStudioModelLabel('GPT-6.1 Sol\nGreat for most tasks', 'gpt 6.1 sol')).toBe(true)
    expect(sameStudioModelLabel('Claude Opus 5.5', 'Claude Opus 5')).toBe(false)
    expect(sameStudioModelLabel('GPT 6 Sol', 'GPT-6 Luna')).toBe(false)
    expect(sameStudioModelLabel('', '')).toBe(false)
    const spelled = [{ text: 'GPT 6 Luna\nFast', disabled: false }, { text: 'GPT 6 Sol\nDeep', disabled: false }]
    expect(studioModelOptionIndex('GPT-6 Luna', spelled)).toBe(0)
    expect(() => studioModelOptionIndex('GPT-6 Luna', [...spelled, { text: 'GPT-6 Luna', disabled: false }])).toThrow('ambiguous')
    expect(() => studioModelOptionIndex('GPT-6', spelled)).toThrow('unavailable')
  })

  it.skipIf(process.env.PBC_STUDIO_MODEL_UI_TEST !== '1')('uses the owned picker listbox and verifies the actual selection in an isolated browser', async () => {
    const browser = await chromium.launch({ channel: 'msedge', headless: true })
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(2000)
      const requests: string[] = []
      await page.route('**/*', route => { requests.push(route.request().url()); return route.abort() })
      for (const mode of ['enabled', 'default-label', 'disabled', 'missing', 'duplicate', 'ambiguous-listbox', 'disabled-picker'] as const) {
        const requested = mode === 'default-label' ? 'Claude Opus 5' : 'GPT-5 Chat'
        await page.setContent(`<section role="region" aria-label="Node configuration panel"><button role="combobox" aria-label="Prompt model" ${mode === 'ambiguous-listbox' ? '' : 'aria-controls="model-options"'} aria-expanded="false" ${mode === 'disabled-picker' ? 'disabled' : ''}>Initial model</button></section><div role="listbox" id="unrelated-options"><button role="option">GPT-5 Chat</button></div><div role="listbox" id="model-options" hidden>${mode === 'missing' ? '' : `<button role="option" ${mode === 'disabled' ? 'aria-disabled="true" disabled' : ''}><div>GPT-5 Chat</div><div>Great for most tasks</div></button>`}<button role="option"><div>Claude Opus 5 (default)</div><div>Perform deep reasoning and structured problem solving</div></button>${mode === 'duplicate' ? '<button role="option">GPT-5 Chat</button>' : ''}</div>`)
        await page.evaluate(() => {
          const picker = document.querySelector<HTMLElement>('[role="combobox"]')!
          const listbox = document.getElementById('model-options')!
          picker.addEventListener('click', () => { listbox.hidden = false; picker.setAttribute('aria-expanded', 'true') })
          listbox.addEventListener('click', event => {
            const option = (event.target as HTMLElement).closest<HTMLElement>('[role="option"]')
            if (!option || option.getAttribute('aria-disabled') === 'true') return
            picker.innerText = option.innerText
            picker.setAttribute('aria-expanded', 'false')
            listbox.hidden = true
          })
        })
        const panel = page.getByRole('region', { name: 'Node configuration panel', exact: true })
        const select = selectStudioDraftModel(page, panel, requested, operation => operation())
        if (mode === 'enabled' || mode === 'default-label') {
          await expect(select).resolves.toBeUndefined()
          expect(nativeStudioModelLabel(await panel.getByRole('combobox').innerText())).toBe(requested)
          expect(await page.locator('#unrelated-options').innerText()).toBe('GPT-5 Chat')
        } else {
          await expect(select).rejects.toThrow('Studio draft refused')
          expect(await panel.getByRole('combobox').innerText()).toBe('Initial model')
        }
      }
      // The picker can render a moment after the Configure tab opens, so the choice waits for it instead of refusing at once.
      await page.setContent('<section role="region" aria-label="Node configuration panel" id="panel"></section><div role="listbox" id="model-options" hidden><button role="option">GPT-5 Chat</button></div>')
      await page.evaluate(() => setTimeout(() => {
        document.getElementById('panel')!.innerHTML = '<button role="combobox" aria-label="Prompt model" aria-controls="model-options" aria-expanded="false">Initial model</button>'
        const picker = document.querySelector<HTMLElement>('[role="combobox"]')!
        const listbox = document.getElementById('model-options')!
        picker.addEventListener('click', () => { listbox.hidden = false })
        listbox.addEventListener('click', event => { picker.innerText = (event.target as HTMLElement).innerText; listbox.hidden = true })
      }, 400))
      const lateTarget = page.getByRole('region', { name: 'Node configuration panel', exact: true })
      await expect(selectStudioDraftModel(page, lateTarget, 'GPT-5 Chat', operation => operation())).resolves.toBeUndefined()
      expect(await lateTarget.getByRole('combobox').innerText()).toBe('GPT-5 Chat')
      expect(requests).toEqual([])
    } finally { await browser.close() }
  }, 30000)
})

describe('current Studio editor controls', () => {
  it.skipIf(process.env.PBC_STUDIO_MODEL_UI_TEST !== '1')('drives the controls the editor shows today and the older ones in an isolated browser', async () => {
    const browser = await chromium.launch({ channel: 'msedge', headless: true })
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(2000)
      const requests: string[] = []
      await page.route('**/*', route => { requests.push(route.request().url()); return route.abort() })
      const step = <Result>(operation: () => Promise<Result>) => operation()
      const counter = (name: string) => page.evaluate(key => (globalThis as unknown as Record<string, number | undefined>)[key] ?? 0, name)
      // setContent keeps the same window, so each scenario starts from zero counts.
      const reset = () => page.evaluate(() => { for (const key of ['fits', 'titleClicks', 'entered']) delete (globalThis as unknown as Record<string, unknown>)[key] })

      // The canvas toolbar has no "Fit to view" button now. When exactly one exists it is used, and an ambiguous pair is left alone.
      await page.setContent('<div role="toolbar" aria-label="Canvas"><button aria-label="Zoom out">-</button><button aria-label="Tidy up and organize nodes">T</button></div>')
      await expect(fitCanvasToView(page, step)).resolves.toBeUndefined()
      await reset()
      await page.setContent('<button aria-label="Fit to view" onclick="globalThis.fits = (globalThis.fits ?? 0) + 1">Fit</button>')
      await fitCanvasToView(page, step)
      expect(await counter('fits')).toBe(1)
      await reset()
      await page.setContent('<button aria-label="Fit to view" onclick="globalThis.fits = (globalThis.fits ?? 0) + 1">Fit</button><button aria-label="Fit to view">Fit</button>')
      await fitCanvasToView(page, step)
      expect(await counter('fits')).toBe(0)

      // A new Agent node opens with its name already editable, so the name is not clicked first.
      const nameField = '<input id="name" aria-label="Node name" onkeydown="if (event.key === \'Enter\') globalThis.entered = 1">'
      const agentButton = (extra: string) => `<button onclick="globalThis.titleClicks = (globalThis.titleClicks ?? 0) + 1; ${extra}">Agent</button>`
      const panel = page.getByRole('region', { name: 'Node configuration panel', exact: true })
      await reset()
      await page.setContent(`<section role="region" aria-label="Node configuration panel">${agentButton('')}${nameField}</section>`)
      await renameAgentNode(panel, '1. Equipment review', step)
      expect(await page.locator('#name').inputValue()).toBe('1. Equipment review')
      expect([await counter('titleClicks'), await counter('entered')]).toEqual([0, 1])

      // An older editor shows only the title until it is clicked.
      await reset()
      await page.setContent(`<section role="region" aria-label="Node configuration panel">${agentButton("document.getElementById('name').hidden = false")}${nameField.replace('<input ', '<input hidden ')}</section>`)
      await renameAgentNode(panel, '2. Equipment review', step)
      expect(await page.locator('#name').inputValue()).toBe('2. Equipment review')
      expect([await counter('titleClicks'), await counter('entered')]).toEqual([1, 1])

      // Inserted tokens are tags inside the editor, and the toolbar button was renamed from "Insert dynamic content".
      const editor = (button: string) => `<section role="region" aria-label="Node configuration panel"><div role="textbox" aria-label="Agent instructions" contenteditable="true">Review only.<span contenteditable="false"><button title="triggerBody()?['text']">Case details</button></span><span contenteditable="false"><button title="outputs('Review')?['body/reviewBrief']">Review Brief</button></span></div>${button}</section>`
      await page.setContent(editor('<button>Insert token</button>'))
      const instructions = panel.getByRole('textbox', { name: 'Agent instructions', exact: true })
      expect(await readStudioTokens(instructions, step)).toEqual({ tokens: ['Case details', 'Review Brief'], references: ["triggerBody()?['text']", "outputs('Review')?['body/reviewBrief']"] })
      expect(await insertTokenButton(panel).innerText()).toBe('Insert token')
      await page.setContent(editor('<button>Insert dynamic content</button>'))
      expect(await insertTokenButton(panel).innerText()).toBe('Insert dynamic content')
      expect(requests).toEqual([])
    } finally { await browser.close() }
  }, 30000)
})

describe('Studio draft target identity', () => {
  it('requires the exact list before a single new creation and pins the resulting URL', () => {
    const target = new StudioDraftTarget(configuration, [workflow('3')])
    expect(() => target.claim(workflow('4'))).toThrow()
    target.beginCreation(listing)
    expect(target.claim(`${workflow('4')}?creationMechanism=WorkflowsNew`)).toBe(workflow('4'))
    expect(() => target.assertOwned(workflow('4'))).not.toThrow()
    expect(() => target.assertOwned(workflow('5'))).toThrow()
    expect(() => target.assertListing(listing)).toThrow()
    expect(() => target.claim(workflow('5'))).toThrow()
    expect(() => target.beginCreation(listing)).toThrow()
  })

  it.each([workflow('2'), workflow('3'), workflow('3').toUpperCase()])('protects generator and preexisting identity %s', value => {
    const target = new StudioDraftTarget(configuration, [workflow('3')])
    target.beginCreation(listing)
    expect(() => target.claim(value)).toThrow()
  })

  it.each([
    workflow('4').replace(environment, '99999999-9999-9999-9999-999999999999'),
    workflow('4').replace(origin, 'https://example.com'),
    `${workflow('4')}?clone=true`, `${workflow('4')}#designer`,
    workflow('4').replace('https://', 'https://someone@'),
  ])('rejects foreign or ambiguous targets %s', value => {
    const target = new StudioDraftTarget(configuration, [])
    target.beginCreation(listing)
    expect(() => target.claim(value)).toThrow()
  })

  it('never retries New workflow after an attempted creation', () => {
    const target = new StudioDraftTarget(configuration, [])
    target.beginCreation(listing)
    expect(() => target.beginCreation(listing)).toThrow('only once')
    expect(() => target.exclude(workflow('3'))).toThrow()
  })

  it('allows flows/new only after this author starts creation, and never after claiming an ID', () => {
    const target = new StudioDraftTarget(configuration, [])
    const newUrl = `${origin}/environments/${environment}/flows/new`
    expect(() => target.assertAuthoring(newUrl)).toThrow()
    target.beginCreation(listing)
    expect(() => target.assertAuthoring(newUrl)).not.toThrow()
    expect(() => target.assertAuthoring(`${newUrl}?creationMechanism=WorkflowsNew`)).not.toThrow()
    expect(() => target.assertAuthoring(`${newUrl}?clone=true`)).toThrow()
    target.claim(workflow('4'))
    expect(() => target.assertAuthoring(newUrl)).toThrow()
    expect(() => target.assertAuthoring(workflow('4'))).not.toThrow()
  })

  it('refuses non-loopback CDP configuration', () => {
    expect(() => new StudioDraftTarget({ ...configuration, browserEndpoint: 'http://example.com:9223' }, [])).toThrow('loopback')
  })
})

describe('read-only pre-creation access probe', () => {
  const readable = { inventoryReadable: true, newWorkflowCount: 1, newWorkflowVisible: true, newWorkflowEnabled: true }

  it('attributes fresh scoped evidence only after readable inventory and an enabled unique New workflow control', async () => {
    const target = new StudioDraftTarget(configuration, [])
    const read = vi.fn(async () => readable)
    const proof = await probeStudioDraftAccess(target, new AbortController().signal, () => listing, read)
    expect(read).toHaveBeenCalledTimes(1)
    expect(proof).toMatchObject({ listingUrl: listing, authentication: { state: 'verified', permission: 'authentication', targetScope: { origin, environmentId: environment, tenantId: null } }, authorization: { state: 'verified', permission: 'create-review-draft' } })
    expect(Date.parse(proof.authorization.validUntil!) - Date.parse(proof.authorization.observedAt!)).toBe(30_000)
    expect(() => target.claim(workflow('4'))).toThrow()
  })

  it.each([
    { inventoryReadable: false }, { newWorkflowCount: 0 }, { newWorkflowCount: 2 }, { newWorkflowVisible: false }, { newWorkflowEnabled: false },
  ])('refuses failed or ambiguous access before any creation: %j', async changed => {
    const target = new StudioDraftTarget(configuration, [])
    await expect(probeStudioDraftAccess(target, new AbortController().signal, () => listing, async () => ({ ...readable, ...changed }))).rejects.toThrow('Studio draft refused:')
    expect(() => target.claim(workflow('4'))).toThrow()
  })

  it.each([`${listing}?environment=other`, workflow('2'), listing.replace(environment, '99999999-9999-9999-9999-999999999999'), 'https://login.example.test/'])('does not probe a foreign or ambiguous page: %s', async url => {
    const read = vi.fn(async () => readable)
    await expect(probeStudioDraftAccess(new StudioDraftTarget(configuration, []), new AbortController().signal, () => url, read)).rejects.toThrow('authorized workflow list')
    expect(read).not.toHaveBeenCalled()
  })

  it('rejects identity changes and cancellation during a read-only probe', async () => {
    let url = listing
    await expect(probeStudioDraftAccess(new StudioDraftTarget(configuration, []), new AbortController().signal, () => url, async () => {
      url = 'https://login.example.test/'
      return readable
    })).rejects.toThrow('authorized workflow list')
    const controller = new AbortController()
    const checked = probeStudioDraftAccess(new StudioDraftTarget(configuration, []), controller.signal, () => listing, () => new Promise(() => {}))
    controller.abort(new Error('Offline probe cancelled'))
    await expect(checked).rejects.toThrow('Offline probe cancelled')
  })

  it('bounds the read-only access probe to fifteen seconds without beginning creation', async () => {
    const deadline = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
    const target = new StudioDraftTarget(configuration, [])
    try {
      const checked = probeStudioDraftAccess(target, new AbortController().signal, () => listing, () => new Promise(() => {}))
      deadline.abort()
      await expect(checked).rejects.toThrow('read-only target access check exceeded its deadline')
      expect(timeout).toHaveBeenCalledWith(15_000)
      expect(() => target.claim(workflow('4'))).toThrow()
    } finally { timeout.mockRestore() }
  })
})

describe('author access-gate wiring with callback-only browser fixtures', () => {
  it.each(['ready', 'disabled', 'redirect', 'worker-refusal', 'cleanup-failure', 'legacy-experience'] as const)('checks access before New workflow and releases only its own navigation guard: %s', async mode => {
    let url = 'about:blank'
    let navigationGuard: ((route: Route) => Promise<void>) | undefined
    let onNavigation: ((frame: Frame) => void) | undefined
    const frame = {} as Frame
    const order: string[] = []
    const abort = vi.fn(async () => {})
    const continueNavigation = vi.fn(async () => {})
    const click = vi.fn(async () => { order.push('new-workflow'); throw new Error('Stop at fixture creation boundary') })
    const button = { count: async () => 1, isVisible: async () => true, isEnabled: async () => mode !== 'disabled', click }
    const workflowList = {
      getByText: () => ({ waitFor: async () => {} }),
      getByTestId: () => ({ count: async () => 0 }),
      getByRole: (role: string) => role === 'button' ? button : role === 'searchbox' ? { inputValue: async () => '' } : { count: async () => mode === 'legacy-experience' ? 1 : 0, isChecked: async () => false },
    }
    const page = {
      url: () => url, isClosed: () => false, mainFrame: () => frame,
      setDefaultTimeout: vi.fn(), setDefaultNavigationTimeout: vi.fn(),
      on: (_event: string, handler: (frame: Frame) => void) => { onNavigation = handler }, off: vi.fn(),
      route: vi.fn(async (_pattern: string, handler: (route: Route) => Promise<void>) => { navigationGuard = handler }), unroute: vi.fn(async () => {}),
      waitForResponse: async () => ({ ok: () => true, json: async () => ({ value: [] }) }),
      goto: async (targetUrl: string) => {
        const requestedUrl = mode === 'redirect' ? 'https://login.example.test/' : targetUrl
        await navigationGuard!({ request: () => ({ isNavigationRequest: () => true, frame: () => frame, url: () => requestedUrl }), abort, continue: continueNavigation } as unknown as Route)
        if (abort.mock.calls.length) throw new Error('Fixture navigation refused')
        url = requestedUrl
        onNavigation?.(frame)
      },
      getByRole: () => workflowList,
    }
    const browserContext = { pages: () => [{ url: () => configuration.workflowUrl }], newPage: async () => page }
    const disconnect = vi.fn(async () => { if (mode === 'cleanup-failure') throw new Error('Fixture teardown race') })
    const connect = vi.spyOn(chromium, 'connectOverCDP').mockResolvedValue({ isConnected: () => true, contexts: () => [browserContext], close: disconnect } as unknown as Browser)
    const beforeCreate = vi.fn(() => {
      order.push('access-proof')
      if (mode === 'worker-refusal') throw new Error('Fixture worker refused creation')
    })
    const onCreated = vi.fn()
    const suppliedPlan = plan()
    suppliedPlan.agents[0]!.instructions = 'Review only.\n\nSOURCE_BLUEPRINT_JSON:\n\n{"fixture":true}\n\nEND_SOURCE_BLUEPRINT_JSON.'
    try {
      await expect(new BrowserStudioAuthor(configuration).create(suppliedPlan, { signal: new AbortController().signal, onStage: vi.fn(), beforeCreate, onCreated })).rejects.toThrow('Studio draft authoring stopped')
      expect(beforeCreate).toHaveBeenCalledTimes(mode === 'ready' || mode === 'worker-refusal' || mode === 'cleanup-failure' ? 1 : 0)
      expect(click).toHaveBeenCalledTimes(mode === 'ready' || mode === 'cleanup-failure' ? 1 : 0)
      expect(order).toEqual(mode === 'ready' || mode === 'cleanup-failure' ? ['access-proof', 'new-workflow'] : mode === 'worker-refusal' ? ['access-proof'] : [])
      expect(abort).toHaveBeenCalledTimes(mode === 'redirect' ? 1 : 0)
      expect(continueNavigation).toHaveBeenCalledTimes(mode === 'redirect' ? 0 : 1)
      expect(onCreated).not.toHaveBeenCalled()
      expect(page.unroute).toHaveBeenCalledWith('**/*', navigationGuard)
      expect(disconnect).toHaveBeenCalledTimes(1)
    } finally { connect.mockRestore() }
  })
})

describe('Studio draft role verification', () => {
  const nodes = [{ id: 'start', name: 'Start', type: 'trigger' as const }, { id: 'review', name: '1. Equipment review', type: 'action' as const }]
  const edges = ['Edge from start to review']

  it('verifies exact role labels and the one-way manual review sequence', () => {
    expect(() => verifyStudioDraftGraph(nodes, edges, ['1. Equipment review'])).not.toThrow()
  })

  it('allows reordered canvas elements but keeps each role bound to its original ID after saving', () => {
    const names = ['1. Equipment review','2. Finance review']
    const original = [...nodes, { id: 'finance', name: names[1]!, type: 'action' as const }]
    const swapped = [nodes[0]!, { ...nodes[1]!, id: 'finance' }, { ...original[2]!, id: 'review' }]
    expect(() => verifyStudioDraftGraph([...original].reverse(), [...edges, 'Edge from review to finance'], names, original)).not.toThrow()
    expect(() => verifyStudioDraftGraph(swapped, ['Edge from start to finance', 'Edge from finance to review'], names, original)).toThrow('identities changed')
  })

  it('rejects substring roles, duplicate identities, wrong types, and extra nodes', () => {
    expect(() => verifyStudioDraftGraph(nodes, edges, ['Equipment review'])).toThrow('identity')
    expect(() => verifyStudioDraftGraph([nodes[0]!, { ...nodes[1]!, id: 'start' }], edges, ['1. Equipment review'])).toThrow('duplicate')
    expect(() => verifyStudioDraftGraph([{ ...nodes[0]!, type: 'action' }, nodes[1]!], edges, ['1. Equipment review'])).toThrow('identity')
    expect(() => verifyStudioDraftGraph([...nodes, { id: 'write', name: 'Write', type: 'action' }], edges, ['1. Equipment review'])).toThrow('nodes')
  })

  it('rejects branches, missing links, reverse links, and cycles', () => {
    for (const value of [[], ['Edge from review to start'], [...edges, 'Edge from review to start'], [...edges, ...edges]]) {
      expect(() => verifyStudioDraftGraph(nodes, value, ['1. Equipment review'])).toThrow('linear review')
    }
  })
})

describe('Studio persisted agent verification', () => {
  const expected = { name: '1. Equipment review', modelLabel: 'Claude Opus 5', instructions: 'Review only.\nStart / Case details = Case details', tokens: ['Case details'], references: ["triggerBody()?['text']"] }
  const actual = () => ({ ...expected, tokens: [...expected.tokens], references: [...expected.references], inline: true, schema: structuredClone(studioReviewOutputSchema), webSearch: false, humanAssistance: false, toolCount: 0, attachmentCount: 0 })

  it('requires exact name, text, native tokens, schema and tool-free settings', () => {
    expect(() => verifyStudioDraftAgent(actual(), expected)).not.toThrow()
    expect(() => verifyStudioDraftAgent({ ...actual(), name: 'Equipment review' }, expected)).toThrow('role')
    expect(() => verifyStudioDraftAgent({ ...actual(), instructions: `${expected.instructions} altered` }, expected)).toThrow('instructions')
    expect(() => verifyStudioDraftAgent({ ...actual(), tokens: [] }, expected)).toThrow('tokens')
    expect(() => verifyStudioDraftAgent({ ...actual(), schema: {} }, expected)).toThrow('schema')
    expect(() => verifyStudioDraftAgent({ ...actual(), modelLabel: 'GPT-5 Chat' }, expected)).toThrow('model')
    expect(() => verifyStudioDraftAgent({ ...actual(), modelLabel: '' }, expected)).toThrow('model')
    expect(() => verifyStudioDraftAgent({ ...actual(), modelLabel: 'Claude Opus 5 (default)\nPerform deep reasoning and structured problem solving' }, expected)).not.toThrow()
  })

  it("accepts Studio's spelling of the planned model but not a different model", () => {
    const planned = { ...expected, modelLabel: 'GPT-6 Luna' }
    expect(() => verifyStudioDraftAgent({ ...actual(), modelLabel: 'GPT 6 Luna' }, planned)).not.toThrow()
    expect(() => verifyStudioDraftAgent({ ...actual(), modelLabel: 'GPT 6 Sol' }, planned)).toThrow('model')
  })

  it('normalizes Designer caret suffixes in both the captured expectation and reopened readback', () => {
    const withCaret = { ...actual(), instructions: `${expected.instructions}\n\u200b\u200c` }
    expect(() => verifyStudioDraftAgent(withCaret, withCaret)).not.toThrow()
    expect(() => verifyStudioDraftAgent(actual(), withCaret)).not.toThrow()
    expect(() => verifyStudioDraftAgent({ ...actual(), instructions: 'Different instructions\u200b\u200c' }, withCaret)).toThrow('instructions')
  })

  it('rejects an existing-agent binding, different source expression, or missing expression', () => {
    expect(() => verifyStudioDraftAgent({ ...actual(), inline: false }, expected)).toThrow('identity')
    expect(() => verifyStudioDraftAgent({ ...actual(), references: ["outputs('Other_agent')"] }, expected)).toThrow('source expressions')
    expect(() => verifyStudioDraftAgent({ ...actual(), references: [''] }, expected)).toThrow('source expressions')
  })

  it.each([{ webSearch: true }, { humanAssistance: true }, { toolCount: 1 }, { attachmentCount: 1 }])('rejects non-tool-free settings %j', changed => {
    expect(() => verifyStudioDraftAgent({ ...actual(), ...changed }, expected)).toThrow('tool-free')
  })
})

describe('Studio literal source presentation', () => {
  const source = { process: { id: 'equipment', outcome: 'Review completeness' }, blueprint: { id: 'equipment-v1', version: 1 } }
  const instructions = `Review only. Never execute.\n\nSOURCE_BLUEPRINT_JSON:\n\n${JSON.stringify(source)}\n\nEND_SOURCE_BLUEPRINT_JSON.`
  const bindings = [{ from: 'Start', label: 'Case details' }]

  it('pretty-prints only JSON while retaining the exact source and review prose', () => {
    const formatted = formatStudioDraftInstructions(instructions)
    expect(formatted).toContain(JSON.stringify(source, null, 2))
    expect(() => verifyStudioDraftInstructions(formatted, instructions, [])).not.toThrow()
    expect(() => verifyStudioDraftInstructions(`${formatted}\u200b\u200c`, instructions, [])).not.toThrow()
    expect(() => verifyStudioDraftInstructions(`${formatted}\nStart / Case details = \nCase details\n\u200b\u200c`, instructions, bindings)).not.toThrow()
  })

  it('allows paragraph layout changes but rejects corrupted JSON, changed source, or changed prose', () => {
    const formatted = formatStudioDraftInstructions(instructions)
    expect(() => verifyStudioDraftInstructions(formatted.replaceAll('\n\n', '\n\n\n\n\n'), instructions, [])).not.toThrow()
    expect(() => verifyStudioDraftInstructions(formatted.replace('"version": 1', '"version": 2'), instructions, [])).toThrow('pinned blueprint')
    expect(() => verifyStudioDraftInstructions(formatted.replace('Review only.', 'Execute now.'), instructions, [])).toThrow('review instructions')
    expect(() => verifyStudioDraftInstructions(formatted.replace('"process": {', '"process": '), instructions, [])).toThrow()
    expect(() => verifyStudioDraftInstructions(`${formatted}\nUnplanned instruction`, instructions, [])).toThrow('unexpected text')
  })

  it('accepts a native list marker without accepting a different predecessor role or output', () => {
    const formatted = formatStudioDraftInstructions(instructions)
    const previous = [{ from: '1. Trace affected commitments', label: 'Review Brief' }]
    const numbered = `${formatted}\n1. Trace affected commitments / Review Brief = \nReview Brief`
    const rendered = `${formatted}\nTrace affected commitments / Review Brief = \nReview Brief`
    expect(() => verifyStudioDraftInstructions(numbered, instructions, previous)).not.toThrow()
    expect(() => verifyStudioDraftInstructions(rendered, instructions, previous)).not.toThrow()
    expect(() => verifyStudioDraftInstructions(rendered.replace('Trace affected commitments', 'Different role'), instructions, previous)).toThrow('unexpected text')
    expect(() => verifyStudioDraftInstructions(rendered.replaceAll('Review Brief', 'Execution State'), instructions, previous)).toThrow('unexpected text')
  })

  it('requires explicit source delimiters and bounds the literal presentation', () => {
    expect(() => formatStudioDraftInstructions('No pinned source')).toThrow('delimiters')
    expect(() => formatStudioDraftInstructions(instructions.replace('Review only.', 'x'.repeat(70000)))).toThrow('limit')
  })
})