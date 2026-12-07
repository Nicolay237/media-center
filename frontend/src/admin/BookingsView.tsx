import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { adminApi, api, type AdminBooking, type BookingStatus } from '../api'
import { ApplicationDetails } from './ApplicationDetails'
import { addDays, dateIn, formatLongDate, formatTime, plural } from '../dates'
import { useCountUp } from '../hooks'
import { Switch } from '../components/Switch'

type Filter = 'upcoming' | 'today' | 'week' | 'past'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'upcoming', label: 'Предстоящие' },
  { id: 'today', label: 'Сегодня' },
  { id: 'week', label: '7 дней' },
  { id: 'past', label: 'Прошедшие' },
]

const STATUS_LABEL: Record<string, string> = {
  confirmed: 'Подтверждена',
  pending: 'Ожидает',
  cancelled: 'Отменена',
}

const PAST_DAYS = 30

export function BookingsView({ onError }: { onError: (e: unknown) => void }) {
  const [tz, setTz] = useState<string | null>(null)
  const [today, setToday] = useState<string | null>(null)
  const [items, setItems] = useState<AdminBooking[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<Filter>('upcoming')
  const [showCancelled, setShowCancelled] = useState(false)
  // Ошибка действия над записью (например, «время уже занято» при возврате) — всплывашкой внизу,
  // чтобы её было видно в длинном списке
  const [actionError, setActionError] = useState<{ text: string; n: number } | null>(null)

  useEffect(() => {
    if (!actionError) return
    const t = setTimeout(() => setActionError(null), 4500)
    return () => clearTimeout(t)
  }, [actionError])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const cfg = await api.config()
      setTz(cfg.timezone)
      setToday(cfg.first_date)
      setItems(await adminApi.bookings(addDays(cfg.first_date, -PAST_DAYS)))
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [onError])

  useEffect(() => {
    load()
  }, [load])

  async function setStatus(b: AdminBooking, status: BookingStatus) {
    setActionError(null)
    try {
      const updated = await adminApi.setStatus(b.id, status)
      setItems((list) => list?.map((x) => (x.id === b.id ? updated : x)) ?? null)
    } catch (e) {
      onError(e)
      setActionError({ text: (e as Error).message, n: Date.now() })
    }
  }

  const withDate = useMemo(
    () => (items && tz ? items.map((b) => ({ ...b, day: dateIn(b.start, tz) })) : []),
    [items, tz],
  )

  const active = withDate.filter((b) => b.status !== 'cancelled')
  const stats = today
    ? {
        today: active.filter((b) => b.day === today).length,
        week: active.filter((b) => b.day >= today && b.day <= addDays(today, 6)).length,
        upcoming: active.filter((b) => b.day >= today).length,
      }
    : { today: 0, week: 0, upcoming: 0 }

  const visible = today
    ? withDate.filter((b) => {
        if (!showCancelled && b.status === 'cancelled') return false
        if (filter === 'today') return b.day === today
        if (filter === 'week') return b.day >= today && b.day <= addDays(today, 6)
        if (filter === 'past') return b.day < today
        return b.day >= today
      })
    : []
  const groups = new Map<string, typeof visible>()
  for (const b of visible) groups.set(b.day, [...(groups.get(b.day) ?? []), b])
  // Прошедшие: свежие дни сверху, но внутри дня время по порядку
  const groupList = [...groups.entries()]
  if (filter === 'past') groupList.reverse()

  return (
    <>
      <section className="stats">
        <Stat label="Сегодня" value={stats.today} icon="today" />
        <Stat label="За 7 дней" value={stats.week} icon="date_range" />
        <Stat label="Предстоящих" value={stats.upcoming} icon="event_upcoming" />
      </section>

      <div className="toolbar">
        <div className="chips" role="group" aria-label="Период">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              className="chip"
              data-selected={filter === f.id || undefined}
              onClick={() => setFilter(f.id)}
            >
              {filter === f.id && <md-icon aria-hidden>check</md-icon>}
              {f.label}
            </button>
          ))}
        </div>
        <label className="switch-label">
          <Switch checked={showCancelled} label="Показывать отменённые" onChange={setShowCancelled} />
          Отменённые
        </label>
        <md-icon-button aria-label="Обновить" onClick={load} data-spinning={loading || undefined} className="refresh">
          <md-icon aria-hidden>refresh</md-icon>
        </md-icon-button>
      </div>

      {error && (
        <div className="banner" role="alert">
          <md-icon aria-hidden>error</md-icon>
          <span>{error}</span>
        </div>
      )}

      {items === null ? (
        <div className="card card--center">
          <md-circular-progress indeterminate />
        </div>
      ) : groups.size === 0 ? (
        <div className="card empty empty--admin">
          <div className="empty__shape" aria-hidden>
            <md-icon aria-hidden>event_busy</md-icon>
          </div>
          <p className="empty__title">Записей нет</p>
          <p className="empty__text">
            {filter === 'past' ? `За последние ${PAST_DAYS} дней пусто.` : 'Как только кто-то запишется, запись появится здесь.'}
          </p>
        </div>
      ) : (
        <div className="day-groups" key={`${filter}-${showCancelled}`}>
          {groupList.map(([day, list], gi) => (
            <section key={day} className="day-group" style={{ '--i': gi } as CSSProperties}>
              <h2 className="day-group__title">
                {day === today ? `Сегодня, ${formatLongDate(day).toLowerCase()}` : formatLongDate(day)}
                <span className="day-group__count">
                  {list.length} {plural(list.length, 'запись', 'записи', 'записей')}
                </span>
              </h2>
              <ul className="booking-list">
                {list.map((b, i) => (
                  <BookingRow
                    key={b.id}
                    b={b}
                    tz={tz!}
                    index={i}
                    onStatus={setStatus}
                    onSaved={(u) => setItems((list) => list?.map((x) => (x.id === u.id ? u : x)) ?? null)}
                    onError={onError}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {actionError &&
        createPortal(
          <div className="snackbar snackbar--error" key={actionError.n} role="alert">
            <md-icon aria-hidden>error</md-icon>
            {actionError.text}
          </div>,
          document.body,
        )}
    </>
  )
}

function Stat({ label, value, icon }: { label: string; value: number; icon: string }) {
  const shown = useCountUp(value)
  return (
    <div className="stat">
      <span className="stat__icon" aria-hidden>
        <md-icon aria-hidden>{icon}</md-icon>
      </span>
      <span className="stat__value">{shown}</span>
      <span className="stat__label">{label}</span>
    </div>
  )
}

function BookingRow({
  b,
  tz,
  index,
  onStatus,
  onSaved,
  onError,
}: {
  b: AdminBooking
  tz: string
  index: number
  onStatus: (b: AdminBooking, s: BookingStatus) => Promise<void>
  onSaved: (b: AdminBooking) => void
  onError: (e: unknown) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const cancelled = b.status === 'cancelled'
  const delivered = Boolean(b.actual_delivery)
  const who = [b.position, b.department].filter(Boolean).join(' · ')

  async function change(s: BookingStatus) {
    setBusy(true)
    await onStatus(b, s)
    setBusy(false)
    setConfirming(false)
  }

  return (
    <li className="booking" data-status={b.status} data-open={open || undefined} style={{ '--i': index } as CSSProperties}>
      <div className="booking__time">
        <span className="booking__start">{formatTime(b.start, tz)}</span>
        <span className="booking__end">до {formatTime(b.end, tz)}</span>
      </div>
      <div className="booking__body">
        <div className="booking__name">
          {b.name}
          <span className="status" data-status={b.status}>
            {STATUS_LABEL[b.status] ?? b.status}
          </span>
          {delivered && !cancelled && (
            <span className="status" data-status="delivered">
              Сдано
            </span>
          )}
        </div>
        {who && <div className="booking__who">{who}</div>}
        {b.task && (
          <div className="booking__task">
            <md-icon aria-hidden>movie</md-icon>
            {b.task}
          </div>
        )}
        <div className="booking__contacts">
          <a href={`tel:${b.phone.replace(/[^\d+]/g, '')}`}>
            <md-icon aria-hidden>call</md-icon>
            {b.phone}
          </a>
          {b.email && (
            <a href={`mailto:${b.email}`}>
              <md-icon aria-hidden>mail</md-icon>
              {b.email}
            </a>
          )}
        </div>
        {b.comment && <p className="booking__comment">{b.comment}</p>}
        <md-text-button className="booking__toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <md-icon aria-hidden slot="icon">{open ? 'expand_less' : 'expand_more'}</md-icon>
          {open ? 'Свернуть' : 'Заявка и итоги'}
        </md-text-button>
      </div>
      <div className="booking__actions">
        {cancelled ? (
          <md-text-button disabled={busy} onClick={() => change('confirmed')}>
            <md-icon aria-hidden slot="icon">undo</md-icon>
            Вернуть
          </md-text-button>
        ) : confirming ? (
          <div className="confirm">
            <md-text-button onClick={() => setConfirming(false)}>Не отменять</md-text-button>
            <md-filled-button className="danger" disabled={busy} onClick={() => change('cancelled')}>
              Отменить запись
            </md-filled-button>
          </div>
        ) : (
          <md-icon-button aria-label="Отменить запись" onClick={() => setConfirming(true)}>
            <md-icon aria-hidden>event_busy</md-icon>
          </md-icon-button>
        )}
      </div>
      {open && <ApplicationDetails b={b} tz={tz} onSaved={onSaved} onError={onError} />}
    </li>
  )
}
