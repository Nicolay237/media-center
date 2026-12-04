import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { styles as typescaleStyles } from '@material/web/typography/md-typescale-styles.js'
import './material'
import './index.css'
import { applyTheme } from './theme'
import App from './App.tsx'

// Админка грузится отдельным чанком — клиентам сайта она не нужна
const AdminApp = lazy(() => import('./admin/AdminApp.tsx'))

applyTheme()
if (typescaleStyles.styleSheet) document.adoptedStyleSheets.push(typescaleStyles.styleSheet)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {location.pathname.startsWith('/admin') ? (
      <Suspense>
        <AdminApp />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
