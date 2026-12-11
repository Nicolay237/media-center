import { useCallback, useRef, useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { VStack } from '@astryxdesign/core/VStack'
import { CalendarClock, ClipboardList, LogOut, Newspaper, Send } from 'lucide-react'
import { adminToken, ApiError } from '../api'
import { Backdrop, Brand, ThemeToggle } from '../components/Backdrop'
import { BookingsView } from './BookingsView'
import { Login } from './Login'
import { NewsView } from './NewsView'
import { ScheduleView } from './ScheduleView'
import { TelegramView } from './TelegramView'
import './admin.css'

type Tab = 'bookings' | 'schedule' | 'news' | 'telegram'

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

  function switchTab(next: string) {
    if (next === tab) return
    if (dirty.current && !confirm('Изменения расписания не сохранены. Уйти без сохранения?')) return
    dirty.current = false
    setTab(next as Tab)
  }

  return (
    <VStack className="shell">
      <Backdrop />
      <HStack as="header" className="topbar" hAlign="between" vAlign="center" gap={2}>
        <Brand suffix="админка" />
        <HStack gap={1} vAlign="center">
          <ThemeToggle />
          {token && (
            <>
              <Button
                label="Выйти"
                variant="ghost"
                icon={<Icon icon={LogOut} />}
                onClick={logout}
                className="hide-sm"
              />
              <IconButton
                label="Выйти"
                variant="ghost"
                icon={<Icon icon={LogOut} />}
                onClick={logout}
                className="show-sm"
              />
            </>
          )}
        </HStack>
      </HStack>

      <VStack as="main" className="main" gap={5}>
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
            <div className="admin-tabs">
              <SegmentedControl label="Разделы" value={tab} onChange={switchTab} size="lg">
                <SegmentedControlItem value="bookings" label="Записи" icon={<Icon icon={ClipboardList} />} />
                <SegmentedControlItem value="schedule" label="Расписание" icon={<Icon icon={CalendarClock} />} />
                <SegmentedControlItem value="news" label="Новости" icon={<Icon icon={Newspaper} />} />
                <SegmentedControlItem value="telegram" label="Telegram" icon={<Icon icon={Send} />} />
              </SegmentedControl>
            </div>
            <VStack key={tab} gap={5} className="admin-view">
              {tab === 'bookings' ? (
                <BookingsView onError={onError} />
              ) : tab === 'schedule' ? (
                <ScheduleView onError={onError} onDirty={onDirty} />
              ) : tab === 'news' ? (
                <NewsView onError={onError} />
              ) : (
                <TelegramView onError={onError} />
              )}
            </VStack>
          </>
        )}
      </VStack>
    </VStack>
  )
}
