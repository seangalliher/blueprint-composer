import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { LazyDecisionLab } from './components/LazyDecisionLab.tsx'

import { Portfolio } from './components/Portfolio'

const query = new URLSearchParams(location.search)
const portfolio = query.get('view') === 'portfolio' || query.get('org') === 'sample'
  || (query.get('view') === 'home' && query.has('welcome'))
  || (!query.has('view') && !query.has('processId') && !query.has('blueprintId'))
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {portfolio ? <Portfolio/> : <App renderDecisionLab={context => <LazyDecisionLab {...context} />} />}
  </StrictMode>,
)
