import { lazy, StrictMode, Suspense, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@astryxdesign/core/reset.css'
import '@astryxdesign/core/astryx.css'
import { Theme } from '@astryxdesign/core/theme'
import { InternationalizationProvider } from '@astryxdesign/core/i18n'
import ruRU from '@astryxdesign/core/locales/ru-RU.generated.js'
import { themes, defaultThemeSlug } from './astryx-themes'
import { useThemeMode } from './theme'
import './index.css'
import App from './App.tsx'

// Админка грузится отдельным чанком — клиентам сайта она не нужна
const AdminApp = lazy(() => import('./admin/AdminApp.tsx'))

function Root({ children }: { children: ReactNode }) {
  const mode = useThemeMode()
  return (
    <InternationalizationProvider locale="ru-RU" messages={{ 'ru-RU': ruRU }}>
      <Theme theme={themes[defaultThemeSlug]} mode={mode}>
        {children}
      </Theme>
    </InternationalizationProvider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root>
      {location.pathname.startsWith('/admin') ? (
        <Suspense>
          <AdminApp />
        </Suspense>
      ) : (
        <App />
      )}
    </Root>
  </StrictMode>,
)
