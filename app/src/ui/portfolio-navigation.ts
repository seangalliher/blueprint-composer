import { House, Network, Activity, Bot, BookOpen, CircleHelp, ClipboardList, LayoutGrid, Library, Settings, Workflow } from 'lucide-react'

// Keep route keys stable for existing links and saved workspaces.
export const portfolioMenu = [
  { page:'Home', icon:House, group:'workspace' },
  { page:'Portfolio', icon:LayoutGrid, group:'workspace' },
  { page:'Company model', icon:Network, group:'workspace' },
  { page:'Processes', icon:ClipboardList, group:'workspace' },
  { page:'Business Process Catalog', icon:BookOpen, group:'design' },
  { page:'Blueprint library', icon:Library, group:'design' },
  { page:'Workflows', icon:Workflow, group:'automation' },
  { page:'Agents', icon:Bot, group:'automation' },
  { page:'Insights', icon:Activity, group:'automation' },
  { page:'Settings', icon:Settings, group:'utilities' },
  { page:'Help & tours', icon:CircleHelp, group:'utilities' },
] as const

export type PortfolioPage = typeof portfolioMenu[number]['page'] | 'Connections' | 'Diagnostics'
export const menuLabel = (page: PortfolioPage) => page === 'Business Process Catalog' ? 'Process catalog' : page
