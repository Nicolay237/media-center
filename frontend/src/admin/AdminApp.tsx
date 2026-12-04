import { useCallback, useRef, useState } from 'react'
import { adminToken, ApiError } from '../api'
import { Backdrop, Brand, ThemeToggle } from '../components/Backdrop'
import { BookingsView } from './BookingsView'
import { Login } from './Login'
import { ScheduleView } from './ScheduleView'
import './admin.css'
// Выпадающие списки нужны только в админке — грузим их вместе с её чанком
import '@material/web/select/outlined-select.js'
import '@material/web/select/select-option.js'

type Tab = 'bookings' | 'schedule'

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'bookings', label: 'Записи', icon: 'event_note' },
  { id: 'schedule', label: 'Расписание', icon: 'schedule' },
]

export default function AdminApp() {
  const [token, setToken] = useState(adminToken.get())
  const [tab, setTab] = useState<Tab>('bookings')
  const [expired, setExpired] = useState(false)
  const dirty = useRef(false)

  const logout = useCallback(() => {
    if (dirty.current && !confirm('Изменения расписания не сохранены. Всё равно выйти?')) return
    dirty.current = false
    adminToken.set(null)
    setToken(null)
  }, [])

  /** Любой 401 из админских запросов — выходим на экран входа */
  const onError = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) {
      dirty.current = false
      adminToken.set(null)
      setToken(null)
      setExpired(true)
    }
  }, [])

  const onDirty = useCallback((d: boolean) => {
    dirty.current = d
  }, [])

  function switchTab(next: Tab) {
    if (next === tab) return
    if (dirty.current && !confirm('Изменения расписания не сохранены. Уйти без сохранения?')) return
    dirty.current = false
    setTab(next)
  }

  return (
    <div className="shell">
      <Backdrop />
      <header className="topbar topbar--admin">
        <Brand suffix="админка" />
        <div className="topbar__actions">
          <ThemeToggle />
          {token && (
            <>
              <md-text-button onClick={logout} className="hide-sm">
                <md-icon aria-hidden slot="icon">logout</md-icon>
                Выйти
              </md-text-button>
              <md-icon-button onClick={logout} aria-label="Выйти" className="show-sm">
                <md-icon aria-hidden>logout</md-icon>
              </md-icon-button>
            </>
          )}
        </div>
      </header>

      <main className="main">
        {!token ? (
          <Login
            notice={expired ? 'Сессия истекла — войдите снова' : null}
            onLogin={(t) => {
              adminToken.set(t)
              setToken(t)
              setExpired(false)
            }}
          />
        ) : (
          <>
            <nav className="segmented" aria-label="Разделы">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-current={tab === t.id ? 'page' : undefined}
                  data-active={tab === t.id || undefined}
                  onClick={() => switchTab(t.id)}
                >
                  <md-icon aria-hidden>{t.icon}</md-icon>
                  {t.label}
                </button>
              ))}
              <span className="segmented__thumb" data-index={TABS.findIndex((t) => t.id === tab)} aria-hidden />
            </nav>
            <div key={tab} className="admin-view">
              {tab === 'bookings' ? <BookingsView onError={onError} /> : <ScheduleView onError={onError} onDirty={onDirty} />}
            </div>
          </>
        )}
      </main>
    </div>
  )
}
