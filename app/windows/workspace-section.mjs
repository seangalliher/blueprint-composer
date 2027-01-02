// Global tools are company-scoped actions when the explorer is open.
export async function openWorkspaceSection(page,name) {
  const tree=page.locator('.desk-tree')
  if(!await tree.count()){
    if(name==='Process map' && await page.locator('.home-utilities').count()){
      await page.getByRole('button',{name:'Review process portfolio',exact:true}).click()
      return
    }
    const scope=name==='Workflows'?page.getByRole('navigation',{name:'Workspace'}):page
    await scope.getByRole('button',{name,exact:true}).click()
    return
  }
  const workflow=name==='Workflows'
  const node=tree.locator(workflow?'[data-model-item="type:Workflows"]':'[data-model-item="processes"]')
  if(workflow && !await node.isVisible()){
    await tree.getByRole('button',{name:'Expand Workflows, apps and skills'}).click()
  }
  await node.click()
  const action=workflow?'Review workflows':name==='Company model'?'Full model':'Review process portfolio'
  await page.locator('.desk-overview').getByRole('button',{name:action,exact:true}).click()
}
