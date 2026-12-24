import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { expect as check } from '@playwright/test'
import react from '@vitejs/plugin-react'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { expect, it } from 'vitest'

it.skipIf(process.env.PBC_CATALOG_UI_TEST !== '1')('recovers a delayed Teams decision without replaying the test', async () => {
  const server = await createServer({
    configFile: false, envFile: false, root: fileURLToPath(new URL('../../', import.meta.url)),
    logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [react(), {
      name: 'approval-rehearsal',
      configureServer(vite) {
        vite.middlewares.use((req, res, next) => {
          if (req.url !== '/approval.html') return next()
          void vite.transformIndexHtml('/approval.html', `<!doctype html><html lang="en"><head><title>Approval</title></head>
            <body><main id="root"></main><script type="module">
              import {createElement} from 'react'
              import {createRoot} from 'react-dom/client'
              import {ApprovalRehearsal} from '/src/components/ApprovalRehearsal.tsx'
              createRoot(document.getElementById('root')).render(createElement(ApprovalRehearsal,{
                process:{id:'invoice',version:2,bpc:{bpcSequenceId:'75.50.020.000'}},
                validation:{plan:{blueprintVersion:1},environmentName:'Sandbox'},
                role:'Controller',account:'owner@example.org',manual:[],busy:()=>{}
              }))
            </script></body></html>`).then(html => {
              res.setHeader('Content-Type','text/html')
              res.end(html)
            }).catch(next)
        })
      },
    }],
  })
  await server.listen()
  const browser = await chromium.launch({channel:'msedge'})
  try {
    const page = await browser.newPage({viewport:{width:390,height:850}})
    const confirmations: unknown[] = []
    await page.route('**/api/**', async route => {
      const request = route.request()
      if(request.url().endsWith('/approval-preview')) {
        await route.fulfill({json:{verified:true,draft:{
          state:'linked', name:'Supplier invoice', live:'Draft', revision:'rev', source:1,
          key:'11111111-1111-4111-8111-111111111111',pending:confirmations.length===1,
          url:'https://copilotstudio.preview.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222222',
        }}})
      } else if(request.url().endsWith('/approval-test')){
        confirmations.push(request.postDataJSON().confirm)
        await route.fulfill({json:{disabled:true, result:confirmations.length===1?'waiting':'revision', matched:false}})
      } else await route.abort()
    })
    const button = (name:string) => page.getByRole('button',{name,exact:true})
    await page.goto(new URL('approval.html',server.resolvedUrls!.local[0]).href)
    await page.locator('summary').click()
    await button('Check approval routes (read-only)').click()
    await check(button('Run one Teams test')).toBeDisabled()
    await page.getByLabel(/Activate this revision/).check()
    await check(button('Run one Teams test')).toBeDisabled()
    await page.getByLabel(/Send one synthetic/).check()
    await button('Run one Teams test').click()
    await check(page.getByText(/Test requested at/)).toContainText('Supplier invoice review')
    await check(page.getByText(/existing run is still waiting/)).toBeVisible()
    await button('Refresh existing test (read-only)').click()
    await check(button('Run one Teams test')).toHaveCount(0)
    await check(page.getByText(/No card was sent/)).toHaveCount(0)
    await button('Check history and turn off').click()
    await check(page.getByRole('status')).toContainText('returned for revision')
    await check(page.getByRole('status')).toContainText('only new run')
    expect(confirmations).toEqual([{activateAndDisable:true,sendOneTestToSelf:true},'inspect-and-disable'])
  } finally {
    await browser.close()
    await server.close()
  }
},60000)
