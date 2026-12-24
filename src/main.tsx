import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './app/index.css'
import App from './App.tsx'
import { addStarterFeedsOnFirstInstall } from './features/feeds/starterFeeds'

const devSeed = import.meta.env.DEV && window.location.search.includes('seed=')

// Before the first render: it must be listening when the database is created.
if (!devSeed) {
  addStarterFeedsOnFirstInstall().catch((err: unknown) => console.error('Could not add the starter feeds', err))
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if (devSeed) {
  void import('./dev/devSeed').then((m) => m.runDevSeed())
}
