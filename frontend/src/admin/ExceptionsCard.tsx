import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Selector } from '@astryxdesign/core/Selector'
import { Switch } from '@astryxdesign/core/Switch'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import { VStack } from '@astryxdesign/core/VStack'
import { Plus, Trash2 } from 'lucide-react'
import { adminApi, api, type Affected, type Schedule, type ScheduleException, type TimeRange } from '../api'
import { addDays, daysInMonth, formatLongDate, monthGen, monthName, parseYmd, weekdayMon, ymd } from '../dates'

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const NOTE_MAX = 200
const TITLE_MAX = 150
const BODY_MAX = 3000

const hhmm = (t: string) => t.slice(0, 5)
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const fmtMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const monthIndex = (y: number, m: number) => y * 12 + m

interface Draft {
  closed: boolean
  blocks: TimeRange[]
  note: string
  announce: boolean
  /** null — текст подставляется автоматически */
  title: string | null
  body: string | null
}

const emptyDraft = (): Draft => ({ closed: false, blocks: [], note: '', announce: false, title: null, body: null })

const fromException = (e: ScheduleException | undefined): Draft =>
  e
    ? {
        closed: e.closed,
        blocks: e.blocks.map((b) => ({ start: hhmm(b.start), end: hhmm(b.end) })),
        note: e.note ?? '',
        announce: false,
        title: null,
        body: null,
      }
    : emptyDraft()

function autoTitle(date: string, d: Draft) {
  const { m, d: day } = parseYmd(date)
  const when = `${day} ${monthGen(m)}`
  if (d.closed) return `${when} медиа-центр не работает`
  if (!d.blocks.length) return `${when} часы работы медиа-центра изменены`
  const parts = d.blocks.map((b) => `с ${b.start} до ${b.end}`)
  return `${when} медиа-центр закрыт ${parts.join(' и ')}`
}

function autoBody(d: Draft) {
  const note = d.note.trim().replace(/[.!?…]+$/, '')
  const reason = note ? ` Причина: ${note}.` : ''
  return `${d.closed ? 'Запись на этот день недоступна.' : 'Запись на эти часы недоступна.'}${reason}`
}

export function ExceptionsCard({
  schedule,
  onError,
  onAffected,
}: {
  schedule: Schedule
  onError: (e: unknown) => void
  onAffected: (a: Affected[]) => void
}) {
  const toast = useToast()
  const [today, setToday] = useState<string | null>(null)
  const [view, setView] = useState({ year: 0, month: 0 })
  const [dir, setDir] = useState<1 | -1>(1)
  const [items, setItems] = useState<Record<string, ScheduleException>>({})
  const [loading, setLoading] = useState(false)
  const [reload, setReload] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = useRef(false)

  const horizon = schedule.booking_horizon_days || 60

  useEffect(() => {
    api
      .config()
      .then((c) => {
        const { y, m } = parseYmd(c.first_date)
        setToday(c.first_date)
        setView({ year: y, month: m })
      })
      .catch(() => {
        const n = new Date()
        setToday(ymd(n.getFullYear(), n.getMonth(), n.getDate()))
        setView({ year: n.getFullYear(), month: n.getMonth() })
      })
  }, [])

  const last = today ? addDays(today, horizon) : null

  useEffect(() => {
    if (!today || !last) return
    const from = ymd(view.year, view.month, 1)
    const to = ymd(view.year, view.month, daysInMonth(view.year, view.month))
    const lo = from < today ? today : from
    const hi = to > last ? last : to
    if (lo > hi) return
    let cancelled = false
    setLoading(true)
    adminApi
      .exceptions(lo, hi)
      .then((list) => {
        if (cancelled) return
        setItems((prev) => {
          const next = { ...prev }
          for (let d = lo; d <= hi; d = addDays(d, 1)) delete next[d]
          for (const e of list) next[e.date] = e
          return next
        })
      })
      .catch((e) => {
        if (cancelled) return
        onError(e)
        setError((e as Error).message)
      })
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [today, last, view, reload, onError])

  // Часы работы выбранного дня недели
  const dayHours = useMemo(() => {
    if (!selected) return null
    const { y, m, d } = parseYmd(selected)
    const sd = schedule.days[weekdayMon(y, m, d)]
    return sd?.enabled ? { start: hhmm(sd.start), end: hhmm(sd.end) } : null
  }, [selected, schedule])

  const stepOptions = useMemo(() => {
    if (!dayHours) return []
    const step = schedule.slot_minutes
    const out: string[] = []
    for (let t = toMin(dayHours.start); t <= toMin(dayHours.end); t += step) out.push(fmtMin(t))
    return out
  }, [dayHours, schedule.slot_minutes])
  const optionsFor = (v: string) => (stepOptions.includes(v) ? stepOptions : [...stepOptions, v].sort())

  // Пока черновик не правили, он следует за загруженными данными (месяц мог дозагрузиться после выбора дня)
  useEffect(() => {
    if (selected && !dirty.current) setDraft(fromException(items[selected]))
  }, [items, selected])

  if (!today || !last) return null

  const first = parseYmd(today)
  const lastP = parseYmd(last)
  const cur = monthIndex(view.year, view.month)
  const shift = (delta: number) => {
    const idx = cur + delta
    setDir(delta > 0 ? 1 : -1)
    setView({ year: Math.floor(idx / 12), month: idx % 12 })
  }
  const total = daysInMonth(view.year, view.month)
  const offset = weekdayMon(view.year, view.month, 1)
  const cells: (number | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: total }, (_, i) => i + 1),
  ]

  const existing = selected ? items[selected] : undefined
  const patch = (p: Partial<Draft>) => {
    dirty.current = true
    setDraft((d) => ({ ...d, ...p }))
  }

  function open(date: string) {
    dirty.current = false
    setSelected(date)
    setDraft(fromException(items[date]))
    setError(null)
  }

  function setClosed(on: boolean) {
    // Закрытие дня целиком — повод сообщить в новостях
    dirty.current = true
    setDraft((d) => ({ ...d, closed: on, announce: on ? true : d.announce }))
  }

  const badBlocks = draft.blocks.map(
    (b) => toMin(b.end) <= toMin(b.start) || (dayHours !== null && (b.start < dayHours.start || b.end > dayHours.end)),
  )
  draft.blocks.forEach((a, i) =>
    draft.blocks.forEach((b, j) => {
      if (i < j && toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end)) badBlocks[i] = badBlocks[j] = true
    }),
  )
  const title = selected ? (draft.title ?? autoTitle(selected, draft)) : ''
  const body = draft.body ?? autoBody(draft)
  const empty = !draft.closed && !draft.blocks.length && !draft.note.trim()
  const invalid = badBlocks.some(Boolean) || empty || (draft.announce && !title.trim())

  const setBlock = (j: number, p: Partial<TimeRange>) =>
    patch({ blocks: draft.blocks.map((b, k) => (k === j ? { ...b, ...p } : b)) })

  function addBlock() {
    if (!dayHours) return
    const step = schedule.slot_minutes
    const s = toMin(dayHours.start)
    const e = toMin(dayHours.end)
    const lastEnd = draft.blocks.reduce((mx, b) => Math.max(mx, toMin(b.end)), s)
    const start = Math.min(lastEnd, Math.max(s, e - step))
    patch({ blocks: [...draft.blocks, { start: fmtMin(start), end: fmtMin(Math.min(e, start + step)) }] })
  }

  async function save() {
    if (!selected || invalid) return
    setSaving(true)
    setError(null)
    try {
      const res = await adminApi.saveException(selected, {
        closed: draft.closed,
        blocks: draft.closed ? [] : draft.blocks,
        note: draft.note.trim() || null,
        announce: draft.announce ? { title: title.trim(), body: body.trim(), visible_until: selected } : null,
      })
      onAffected(res.affected)
      dirty.current = false
      setDraft(fromException(res.exception))
      setReload((n) => n + 1)
      toast({
        body: res.news ? 'Сохранено, новость опубликована' : 'Особый день сохранён — клиенты уже видят изменения',
        uniqueID: 'exception-saved',
      })
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!selected) return
    setSaving(true)
    setError(null)
    try {
      await adminApi.deleteException(selected)
      onAffected([])
      dirty.current = false
      setDraft(emptyDraft())
      setReload((n) => n + 1)
      toast({ body: 'Вернули обычное расписание', uniqueID: 'exception-removed' })
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card padding={5} elevation="low" className="panel">
      <VStack gap={4}>
        <VStack gap={1}>
          <Heading level={2}>Особые дни</Heading>
          <Text color="secondary">
            Закройте конкретную дату целиком или на несколько часов — постоянное расписание не изменится
          </Text>
        </VStack>

        <div className="exceptions">
          <section className="calendar" aria-label="Выбор особого дня">
            <HStack hAlign="between" vAlign="center" gap={2}>
              <h3 className="calendar__title" aria-live="polite" key={`${view.year}-${view.month}`} data-dir={dir}>
                {monthName(view.month)} <span className="calendar__year">{view.year}</span>
              </h3>
              <HStack gap={1}>
                <IconButton
                  label="Предыдущий месяц"
                  variant="ghost"
                  icon={<Icon icon="chevronLeft" />}
                  isDisabled={cur <= monthIndex(first.y, first.m)}
                  onClick={() => shift(-1)}
                />
                <IconButton
                  label="Следующий месяц"
                  variant="ghost"
                  icon={<Icon icon="chevronRight" />}
                  isDisabled={cur >= monthIndex(lastP.y, lastP.m)}
                  onClick={() => shift(1)}
                />
              </HStack>
            </HStack>

            <ol
              className="calendar__grid"
              aria-label={`${monthName(view.month)} ${view.year}`}
              key={`${view.year}-${view.month}`}
              data-dir={dir}
              data-loading={loading || undefined}
            >
              {WEEKDAYS.map((w, i) => (
                <li key={w} className="calendar__weekday" data-weekend={i >= 5 || undefined} aria-hidden>
                  {w}
                </li>
              ))}
              {cells.map((d, i) => {
                if (d === null) return <li key={`e${i}`} aria-hidden />
                const key = ymd(view.year, view.month, d)
                const info = items[key]
                const inRange = key >= today && key <= last
                const isSelected = selected === key
                const partial = Boolean(info && !info.closed && info.blocks.length)
                return (
                  <li key={key}>
                    <button
                      type="button"
                      className="day"
                      disabled={!inRange || loading}
                      aria-pressed={isSelected}
                      aria-label={`${formatLongDate(key)}${
                        info?.closed ? ', не работаем' : partial ? ', закрыты часы' : ''
                      }${info?.note ? `: ${info.note}` : ''}`}
                      title={info?.note ?? undefined}
                      data-selected={isSelected || undefined}
                      data-today={key === today || undefined}
                      data-free={inRange || undefined}
                      data-closed={info?.closed || undefined}
                      style={{ '--i': i } as CSSProperties}
                      onClick={() => open(key)}
                    >
                      {d}
                      {partial && <span className="day__dot day__dot--blocked" aria-hidden />}
                    </button>
                  </li>
                )
              })}
            </ol>

            <HStack gap={4} vAlign="center" wrap="wrap">
              <HStack gap={2} vAlign="center">
                <span className="legend-swatch" aria-hidden />
                <Text type="supporting" color="secondary">
                  закрыт весь день
                </Text>
              </HStack>
              <HStack gap={2} vAlign="center">
                <span className="legend-dot legend-dot--blocked" aria-hidden />
                <Text type="supporting" color="secondary">
                  закрыты часы
                </Text>
              </HStack>
            </HStack>
          </section>

          <section className="exceptions__editor" aria-label="Редактор особого дня">
            {!selected ? (
              <Text color="secondary">Выберите дату в календаре, чтобы закрыть её или отдельные часы.</Text>
            ) : (
              <VStack gap={4} key={selected} className="exceptions__form">
                <Heading level={3}>{formatLongDate(selected)}</Heading>

                <Switch label="Не работаем весь день" value={draft.closed} onChange={setClosed} />

                {!draft.closed &&
                  (dayHours ? (
                    <VStack gap={2} hAlign="start">
                      {draft.blocks.map((b, j) => (
                        <HStack key={j} gap={2} vAlign="center" wrap="wrap" className="break-row">
                          <Text color="secondary" className="break-row__label">
                            Закрыто
                          </Text>
                          <Selector
                            label={`Закрытые часы ${j + 1}: начало`}
                            isLabelHidden
                            size="sm"
                            width={110}
                            options={optionsFor(b.start)}
                            value={b.start}
                            onChange={(v) => v && setBlock(j, { start: v })}
                            status={badBlocks[j] ? { type: 'error' } : undefined}
                          />
                          <Text color="secondary" aria-hidden>
                            —
                          </Text>
                          <Selector
                            label={`Закрытые часы ${j + 1}: конец`}
                            isLabelHidden
                            size="sm"
                            width={110}
                            options={optionsFor(b.end)}
                            value={b.end}
                            onChange={(v) => v && setBlock(j, { end: v })}
                            status={badBlocks[j] ? { type: 'error' } : undefined}
                          />
                          <IconButton
                            label={`Удалить закрытые часы ${j + 1}`}
                            variant="ghost"
                            size="sm"
                            icon={<Icon icon={Trash2} />}
                            onClick={() => patch({ blocks: draft.blocks.filter((_, k) => k !== j) })}
                          />
                        </HStack>
                      ))}
                      {badBlocks.some(Boolean) && (
                        <Text type="supporting" color="accent">
                          Часы должны быть внутри рабочего времени {dayHours.start}–{dayHours.end} и не пересекаться
                        </Text>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        label="Закрыть часы"
                        icon={<Icon icon={Plus} />}
                        onClick={addBlock}
                      />
                    </VStack>
                  ) : (
                    <Text type="supporting" color="secondary">
                      В этот день недели по расписанию выходной — закрывать часы не нужно.
                    </Text>
                  ))}

                <TextInput
                  label="Причина (видна в календаре записи)"
                  isOptional
                  value={draft.note}
                  onChange={(v) => patch({ note: v.slice(0, NOTE_MAX) })}
                />

                <Switch label="Сообщить в новостях" value={draft.announce} onChange={(on) => patch({ announce: on })} />
                {draft.announce && (
                  <VStack gap={3}>
                    <TextInput
                      label="Заголовок новости"
                      value={title}
                      onChange={(v) => patch({ title: v.slice(0, TITLE_MAX) })}
                    />
                    <TextArea
                      label="Текст новости"
                      rows={3}
                      value={body}
                      onChange={(v) => patch({ body: v.slice(0, BODY_MAX) })}
                    />
                    <Text type="supporting" color="secondary">
                      Новость будет показана до {formatLongDate(selected).toLowerCase()}.
                    </Text>
                  </VStack>
                )}

                {error && (
                  <Text color="accent" role="alert">
                    {error}
                  </Text>
                )}

                <HStack gap={2} wrap="wrap">
                  <Button variant="primary" label="Сохранить" isLoading={saving} isDisabled={invalid} onClick={save} />
                  {existing && (
                    <Button variant="ghost" label="Вернуть обычное расписание" isDisabled={saving} onClick={remove} />
                  )}
                </HStack>
              </VStack>
            )}
          </section>
        </div>
      </VStack>
    </Card>
  )
}
