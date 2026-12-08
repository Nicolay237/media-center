import { useEffect, useState, type CSSProperties } from 'react'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Center } from '@astryxdesign/core/Center'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Selector } from '@astryxdesign/core/Selector'
import { Spinner } from '@astryxdesign/core/Spinner'
import { Switch } from '@astryxdesign/core/Switch'
import { Text } from '@astryxdesign/core/Text'
import { useToast } from '@astryxdesign/core/Toast'
import { VStack } from '@astryxdesign/core/VStack'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Info, Plus, Save, Trash2 } from 'lucide-react'
import { adminApi, type Affected, type DaySchedule, type Schedule, type TimeRange } from '../api'
import { plural } from '../dates'
import { useCountUp } from '../hooks'
import { ThemedPortal } from '../components/ThemedPortal'
import { AffectedBanner } from './AffectedBanner'
import { ExceptionsCard } from './ExceptionsCard'

const DAY_NAMES = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']
const SLOT_OPTIONS = [15, 20, 30, 45, 60, 90, 120]
const LEAD_OPTIONS = [
  { v: 0, label: 'Не закрывать до начала' },
  { v: 30, label: 'За 30 минут до начала' },
  { v: 60, label: 'За 1 час до начала' },
  { v: 120, label: 'За 2 часа до начала' },
  { v: 180, label: 'За 3 часа до начала' },
  { v: 1440, label: 'За сутки до начала' },
]
const HORIZON_OPTIONS = [7, 14, 30, 60, 90]

const hhmm = (t: string) => t.slice(0, 5)
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const TIME_OPTIONS = Array.from(
  { length: 48 },
  (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
)
const timeOptions = (current: string) =>
  TIME_OPTIONS.includes(current) ? TIME_OPTIONS : [...TIME_OPTIONS, current].sort()

function slotsPerDay(d: DaySchedule, slot: number) {
  if (!d.enabled) return 0
  const end = toMin(d.end)
  let n = 0
  for (let t = toMin(d.start); t + slot <= end; t += slot) {
    if (!(d.breaks ?? []).some((b) => t < toMin(b.end) && toMin(b.start) < t + slot)) n++
  }
  return n
}

const normalize = (s: Schedule): Schedule => ({
  ...s,
  days: s.days.map((d) => ({
    ...d,
    start: hhmm(d.start),
    end: hhmm(d.end),
    breaks: (d.breaks ?? []).map((b) => ({ start: hhmm(b.start), end: hhmm(b.end) })),
  })),
})

const fmtMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/** Какие перерывы дня некорректны: вне часов работы, конец не позже начала или пересечение */
function brokenBreaks(d: DaySchedule): boolean[] {
  const bad = d.breaks.map(
    (b) => toMin(b.end) <= toMin(b.start) || toMin(b.start) < toMin(d.start) || toMin(b.end) > toMin(d.end),
  )
  d.breaks.forEach((a, i) =>
    d.breaks.forEach((b, j) => {
      if (i < j && toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end)) bad[i] = bad[j] = true
    }),
  )
  return bad
}

function newBreak(d: DaySchedule): TimeRange {
  const s = toMin(d.start)
  const e = toMin(d.end)
  let start = 13 * 60
  let end = 14 * 60
  if (start < s || end > e) {
    const mid = Math.round((s + e) / 2 / 30) * 30
    start = Math.max(s, mid - 30)
    end = Math.min(e, start + 60)
  }
  return { start: fmtMin(start), end: fmtMin(end) }
}

export function ScheduleView({ onError, onDirty }: { onError: (e: unknown) => void; onDirty?: (d: boolean) => void }) {
  const [saved, setSaved] = useState<Schedule | null>(null)
  const [draft, setDraft] = useState<Schedule | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [affected, setAffected] = useState<Affected[]>([])
  const toast = useToast()

  useEffect(() => {
    adminApi
      .schedule()
      .then((s) => {
        setSaved(normalize(s))
        setDraft(normalize(s))
      })
      .catch((e) => {
        onError(e)
        setError((e as Error).message)
      })
  }, [onError])

  const dirty = Boolean(draft && saved && JSON.stringify(draft) !== JSON.stringify(saved))
  useEffect(() => {
    onDirty?.(dirty)
    if (!dirty) return
    // Не даём случайно закрыть вкладку с несохранённым расписанием
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, onDirty])

  const weekly = draft ? draft.days.reduce((n, d) => n + slotsPerDay(d, draft.slot_minutes), 0) : 0
  const weeklyShown = useCountUp(weekly)

  if (!draft || !saved) {
    return error ? (
      <Banner status="error" title={error} />
    ) : (
      <Center minHeight={240}>
        <Spinner size="xl" aria-label="Загружаем расписание" />
      </Center>
    )
  }

  const invalidDays = draft.days.map((d) => d.enabled && toMin(d.end) <= toMin(d.start))
  const badBreaks = draft.days.map((d) => (d.enabled ? brokenBreaks(d) : d.breaks.map(() => false)))
  const invalid = invalidDays.some(Boolean) || badBreaks.some((r) => r.some(Boolean))

  const setDay = (i: number, patch: Partial<DaySchedule>) =>
    setDraft((s) => s && { ...s, days: s.days.map((d, j) => (j === i ? { ...d, ...patch } : d)) })

  const setBreak = (i: number, j: number, patch: Partial<TimeRange>) =>
    setDay(i, { breaks: draft.days[i].breaks.map((b, k) => (k === j ? { ...b, ...patch } : b)) })

  async function save() {
    if (!draft || invalid) return
    setSaving(true)
    setError(null)
    try {
      const res = await adminApi.saveSchedule(draft)
      const s = normalize(res.schedule)
      setAffected(res.affected)
      setSaved(s)
      setDraft(s)
      toast({ body: 'Расписание сохранено — клиенты уже видят новые окна', uniqueID: 'schedule-saved' })
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <VStack gap={5} className="schedule">
      <Card padding={5} elevation="low" className="panel">
        <VStack gap={4}>
          <HStack hAlign="between" vAlign="start" gap={4} wrap="wrap">
            <VStack gap={1}>
              <Heading level={2}>Рабочие часы</Heading>
              <Text color="secondary">Клиенты видят свободные окна только в эти часы</Text>
            </VStack>
            <VStack gap={0} hAlign="start" className="weekly">
              <span className="weekly__value" aria-hidden>
                {weeklyShown}
              </span>
              <Text type="supporting" color="secondary" aria-hidden>
                {plural(weekly, 'окно', 'окна', 'окон')} в неделю
              </Text>
              {/* Для скринридера — только итоговое число, без промежуточных значений анимации */}
              <span className="sr-only" aria-live="polite">
                {weekly} {plural(weekly, 'окно', 'окна', 'окон')} в неделю
              </span>
            </VStack>
          </HStack>

          <ul className="day-rows">
            {draft.days.map((d, i) => (
              <li
                key={i}
                className="day-row"
                data-enabled={d.enabled || undefined}
                style={{ '--i': i } as CSSProperties}
              >
                <Switch
                  label={DAY_NAMES[i]}
                  value={d.enabled}
                  onChange={(on) => setDay(i, { enabled: on })}
                  width={190}
                />
                {d.enabled ? (
                  <HStack gap={2} vAlign="center" wrap="wrap" className="day-row__times">
                    <HStack gap={2} vAlign="center">
                      <Selector
                        label={`${DAY_NAMES[i]}: начало`}
                        isLabelHidden
                        size="sm"
                        width={120}
                        options={timeOptions(d.start)}
                        value={d.start}
                        onChange={(v) => v && setDay(i, { start: v })}
                      />
                      <Text color="secondary" aria-hidden>
                        —
                      </Text>
                      <Selector
                        label={`${DAY_NAMES[i]}: конец`}
                        isLabelHidden
                        size="sm"
                        width={120}
                        options={timeOptions(d.end)}
                        value={d.end}
                        onChange={(v) => v && setDay(i, { end: v })}
                        status={invalidDays[i] ? { type: 'error' } : undefined}
                      />
                    </HStack>
                    <Text type="supporting" color={invalidDays[i] ? 'accent' : 'secondary'}>
                      {invalidDays[i]
                        ? 'конец раньше начала'
                        : `${slotsPerDay(d, draft.slot_minutes)} ${plural(slotsPerDay(d, draft.slot_minutes), 'окно', 'окна', 'окон')}`}
                    </Text>
                  </HStack>
                ) : (
                  <Text color="secondary">Выходной</Text>
                )}
                {d.enabled && (
                  <VStack gap={2} className="day-row__breaks" hAlign="start">
                    {d.breaks.map((b, j) => (
                      <HStack key={j} gap={2} vAlign="center" wrap="wrap" className="break-row">
                        <Text color="secondary" className="break-row__label">
                          Перерыв
                        </Text>
                        <Selector
                          label={`${DAY_NAMES[i]}, перерыв ${j + 1}: начало`}
                          isLabelHidden
                          size="sm"
                          width={110}
                          options={timeOptions(b.start)}
                          value={b.start}
                          onChange={(v) => v && setBreak(i, j, { start: v })}
                          status={badBreaks[i][j] ? { type: 'error' } : undefined}
                        />
                        <Text color="secondary" aria-hidden>
                          —
                        </Text>
                        <Selector
                          label={`${DAY_NAMES[i]}, перерыв ${j + 1}: конец`}
                          isLabelHidden
                          size="sm"
                          width={110}
                          options={timeOptions(b.end)}
                          value={b.end}
                          onChange={(v) => v && setBreak(i, j, { end: v })}
                          status={badBreaks[i][j] ? { type: 'error' } : undefined}
                        />
                        <IconButton
                          label={`${DAY_NAMES[i]}: удалить перерыв ${j + 1}`}
                          variant="ghost"
                          size="sm"
                          icon={<Icon icon={Trash2} />}
                          onClick={() => setDay(i, { breaks: d.breaks.filter((_, k) => k !== j) })}
                        />
                        {badBreaks[i][j] && (
                          <Text type="supporting" color="accent">
                            проверьте перерыв
                          </Text>
                        )}
                      </HStack>
                    ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      label="Перерыв"
                      icon={<Icon icon={Plus} />}
                      onClick={() => setDay(i, { breaks: [...d.breaks, newBreak(d)] })}
                    />
                  </VStack>
                )}
              </li>
            ))}
          </ul>
        </VStack>
      </Card>

      <Card padding={5} elevation="low" className="panel">
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={2}>Правила записи</Heading>
            <Text color="secondary">Длительность визита и ограничения</Text>
          </VStack>
          <Selector
            label="Длительность одного окна"
            options={SLOT_OPTIONS.map((m) => ({ value: String(m), label: `${m} минут` }))}
            value={String(draft.slot_minutes)}
            onChange={(v) => v && setDraft({ ...draft, slot_minutes: Number(v) })}
          />
          <Selector
            label="Запись открыта на"
            options={[...new Set([...HORIZON_OPTIONS, draft.booking_horizon_days])]
              .sort((a, b) => a - b)
              .map((n) => ({ value: String(n), label: `${n} ${plural(n, 'день', 'дня', 'дней')} вперёд` }))}
            value={String(draft.booking_horizon_days)}
            onChange={(v) => v && setDraft({ ...draft, booking_horizon_days: Number(v) })}
          />
          <Selector
            label="Закрывать запись"
            options={LEAD_OPTIONS.map((o) => ({ value: String(o.v), label: o.label }))}
            value={String(draft.min_lead_minutes)}
            onChange={(v) => v && setDraft({ ...draft, min_lead_minutes: Number(v) })}
          />
          <HStack gap={2} vAlign="start">
            <Icon icon={Info} size="sm" color="secondary" />
            <Text type="supporting" color="secondary">
              Уже созданные записи сохраняются при любых изменениях расписания. Если поменять длительность окна, старая
              запись продолжит занимать своё время, и соседние новые окна на это время не откроются.
            </Text>
          </HStack>
        </VStack>
      </Card>

      {error && <Banner status="error" title={error} />}
      <AffectedBanner affected={affected} onDismiss={() => setAffected([])} />

      <ExceptionsCard schedule={saved} onError={onError} onAffected={setAffected} />

      {/* Портал в <body>: у предков есть анимированный transform, а он делает их точкой
          отсчёта для position: fixed — и «спрятанная» плашка оставалась видна внизу страницы */}
      <ThemedPortal isInverted>
        <aside
          className="savebar"
          data-visible={dirty || undefined}
          data-error={(dirty && (invalid || error)) || undefined}
          inert={!dirty}
          aria-label="Несохранённые изменения"
        >
          <Text weight="medium" color="inherit">
            {invalid
              ? 'Проверьте часы работы и перерывы'
              : weekly === 0
                ? 'Все дни выключены — клиенты не смогут записаться'
                : error
                  ? `Не сохранилось: ${error}`
                  : 'Есть несохранённые изменения'}
          </Text>
          <HStack gap={2}>
            <Button
              variant="ghost"
              label="Сбросить"
              onClick={() => {
                setDraft(saved)
                setError(null)
              }}
            />
            <Button
              variant="primary"
              label="Сохранить"
              icon={<Icon icon={Save} />}
              isLoading={saving}
              isDisabled={invalid}
              onClick={save}
            />
          </HStack>
        </aside>
      </ThemedPortal>
    </VStack>
  )
}
