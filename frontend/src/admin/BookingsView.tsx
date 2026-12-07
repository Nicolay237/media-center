import { useCallback, useEffect, useMemo, useState, type ComponentType, type CSSProperties, type SVGProps } from 'react'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Center } from '@astryxdesign/core/Center'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Spinner } from '@astryxdesign/core/Spinner'
import { Switch } from '@astryxdesign/core/Switch'
import { Text } from '@astryxdesign/core/Text'
import { useToast } from '@astryxdesign/core/Toast'
import { VStack } from '@astryxdesign/core/VStack'
import {
  CalendarDays,
  CalendarRange,
  CalendarX2,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Mail,
  Phone,
  RefreshCw,
  Undo2,
} from 'lucide-react'
import { adminApi, api, type AdminBooking, type BookingStatus } from '../api'
import { ApplicationDetails } from './ApplicationDetails'
import { addDays, dateIn, formatLongDate, formatTime, plural } from '../dates'
import { useCountUp } from '../hooks'

type Filter = 'upcoming' | 'today' | 'week' | 'past'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'upcoming', label: 'Будущие' },
  { id: 'today', label: 'Сегодня' },
  { id: 'week', label: '7 дней' },
  { id: 'past', label: 'Архив' },
]

const STATUS: Record<string, { label: string; variant: 'success' | 'warning' | 'neutral' }> = {
  confirmed: { label: 'Подтверждена', variant: 'success' },
  pending: { label: 'Ожидает', variant: 'warning' },
  cancelled: { label: 'Отменена', variant: 'neutral' },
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
  // Ошибка действия над записью (например, «время уже занято» при возврате) — всплывашкой,
  // чтобы её было видно в длинном списке
  const toast = useToast()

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
    try {
      const updated = await adminApi.setStatus(b.id, status)
      setItems((list) => list?.map((x) => (x.id === b.id ? updated : x)) ?? null)
    } catch (e) {
      onError(e)
      toast({ body: (e as Error).message, type: 'error' })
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
      <ul className="stats">
        <Stat label="Сегодня" value={stats.today} icon={CalendarDays} />
        <Stat label="За 7 дней" value={stats.week} icon={CalendarRange} />
        <Stat label="Предстоящих" value={stats.upcoming} icon={CalendarClock} />
      </ul>

      <HStack gap={3} vAlign="center" wrap="wrap" className="toolbar">
        <SegmentedControl label="Период" value={filter} onChange={(v) => setFilter(v as Filter)} layout="fill" size="sm">
          {FILTERS.map((f) => (
            <SegmentedControlItem key={f.id} value={f.id} label={f.label} />
          ))}
        </SegmentedControl>
        <HStack gap={2} vAlign="center" className="toolbar__end">
          <Switch label="Отменённые" value={showCancelled} onChange={setShowCancelled} />
          <IconButton
            label="Обновить"
            tooltip="Обновить"
            variant="ghost"
            icon={<Icon icon={RefreshCw} />}
            isLoading={loading}
            onClick={load}
          />
        </HStack>
      </HStack>

      {error && <Banner status="error" title={error} />}

      {items === null ? (
        <Center minHeight={240}>
          <Spinner size="xl" aria-label="Загружаем записи" />
        </Center>
      ) : groups.size === 0 ? (
        <Card padding={8} elevation="low" className="panel">
          <EmptyState
            icon={<Icon icon={CalendarX2} size="lg" />}
            title="Записей нет"
            description={
              filter === 'past' ? `За последние ${PAST_DAYS} дней пусто.` : 'Как только кто-то запишется, запись появится здесь.'
            }
          />
        </Card>
      ) : (
        <VStack gap={6} key={`${filter}-${showCancelled}`}>
          {groupList.map(([day, list], gi) => (
            <VStack as="section" gap={3} key={day} className="day-group" style={{ '--i': gi } as CSSProperties}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Heading level={2}>
                  {day === today ? `Сегодня, ${formatLongDate(day).toLowerCase()}` : formatLongDate(day)}
                </Heading>
                <Badge label={`${list.length} ${plural(list.length, 'запись', 'записи', 'записей')}`} />
              </HStack>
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
            </VStack>
          ))}
        </VStack>
      )}
    </>
  )
}

function Stat({ label, value, icon }: { label: string; value: number; icon: ComponentType<SVGProps<SVGSVGElement>> }) {
  const shown = useCountUp(value)
  return (
    <li className="stat">
      <span className="stat__icon" aria-hidden>
        <Icon icon={icon} />
      </span>
      <span className="stat__value">{shown}</span>
      <Text type="supporting" color="secondary">
        {label}
      </Text>
    </li>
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
  const status = STATUS[b.status] ?? { label: b.status, variant: 'neutral' as const }

  async function change(s: BookingStatus) {
    setBusy(true)
    await onStatus(b, s)
    setBusy(false)
    setConfirming(false)
  }

  return (
    <li className="booking" data-status={b.status} data-open={open || undefined} style={{ '--i': index } as CSSProperties}>
      <VStack gap={0.5} className="booking__time">
        <span className="booking__start">{formatTime(b.start, tz)}</span>
        <Text type="supporting" color="secondary">
          до {formatTime(b.end, tz)}
        </Text>
      </VStack>
      <VStack gap={1.5} hAlign="start" className="booking__body">
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Text weight="semibold" size="lg">
            {b.name}
          </Text>
          <Badge label={status.label} variant={status.variant} />
          {delivered && !cancelled && <Badge label="Сдано" variant="info" />}
        </HStack>
        {who && (
          <Text type="supporting" color="secondary">
            {who}
          </Text>
        )}
        {b.task && (
          <HStack gap={1.5} vAlign="center">
            <Icon icon={Clapperboard} size="sm" color="accent" />
            <Text weight="medium">{b.task}</Text>
          </HStack>
        )}
        <HStack gap={3} wrap="wrap" className="booking__contacts">
          <a href={`tel:${b.phone.replace(/[^\d+]/g, '')}`}>
            <Icon icon={Phone} size="sm" />
            {b.phone}
          </a>
          {b.email && (
            <a href={`mailto:${b.email}`}>
              <Icon icon={Mail} size="sm" />
              {b.email}
            </a>
          )}
        </HStack>
        {b.comment && (
          <Text as="p" color="secondary">
            {b.comment}
          </Text>
        )}
        <Button
          variant="ghost"
          size="sm"
          label={open ? 'Свернуть' : 'Заявка и итоги'}
          icon={<Icon icon={open ? ChevronUp : ChevronDown} />}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        />
      </VStack>
      <HStack gap={2} vAlign="start" hAlign="end" className="booking__actions">
        {cancelled ? (
          <Button
            variant="ghost"
            label="Вернуть"
            icon={<Icon icon={Undo2} />}
            isLoading={busy}
            onClick={() => change('confirmed')}
          />
        ) : confirming ? (
          <>
            <Button variant="ghost" label="Не отменять" onClick={() => setConfirming(false)} />
            <Button variant="destructive" label="Отменить запись" isLoading={busy} onClick={() => change('cancelled')} />
          </>
        ) : (
          <IconButton
            label="Отменить запись"
            tooltip="Отменить запись"
            variant="ghost"
            icon={<Icon icon={CalendarX2} />}
            onClick={() => setConfirming(true)}
          />
        )}
      </HStack>
      {open && <ApplicationDetails b={b} tz={tz} onSaved={onSaved} onError={onError} />}
    </li>
  )
}
