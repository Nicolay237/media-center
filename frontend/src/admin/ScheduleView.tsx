import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { adminApi, type DaySchedule, type Schedule } from '../api'
import { plural } from '../dates'
import { useCountUp } from '../hooks'
import { Switch } from '../components/Switch'

const DAY_NAMES = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье']
const SLOT_OPTIONS = [15, 20, 30, 45, 60, 90, 120]
const LEAD_OPTIONS = [
  { v: 0, label: 'В любой момент' },
  { v: 30, label: 'За 30 минут' },
  { v: 60, label: 'За 1 час' },
  { v: 120, label: 'За 2 часа' },
  { v: 180, label: 'За 3 часа' },
  { v: 1440, label: 'За сутки' },
]
const HORIZON_OPTIONS = [7, 14, 30, 60, 90]

const hhmm = (t: string) => t.slice(0, 5)
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)

type InputEv = { target: EventTarget }
const val = (e: InputEv) => (e.target as HTMLInputElement).value
const TIME_RE = /^\d{2}:\d{2}$/

function slotsPerDay(d: DaySchedule, slot: number) {
  if (!d.enabled) return 0
  return Math.max(0, Math.floor((toMin(d.end) - toMin(d.start)) / slot))
}

export function ScheduleView({ onError, onDirty }: { onError: (e: unknown) => void; onDirty?: (d: boolean) => void }) {
  const [saved, setSaved] = useState<Schedule | null>(null)
  const [draft, setDraft] = useState<Schedule | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(0)

  useEffect(() => {
    adminApi
      .schedule()
      .then((s) => {
        const norm = { ...s, days: s.days.map((d) => ({ ...d, start: hhmm(d.start), end: hhmm(d.end) })) }
        setSaved(norm)
        setDraft(norm)
      })
      .catch((e) => {
        onError(e)
        setError((e as Error).message)
      })
  }, [onError])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(0), 2600)
    return () => clearTimeout(t)
  }, [toast])

  const dirtyNow = Boolean(draft && saved && JSON.stringify(draft) !== JSON.stringify(saved))
  useEffect(() => {
    onDirty?.(dirtyNow)
    if (!dirtyNow) return
    // Не даём случайно закрыть вкладку с несохранённым расписанием
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirtyNow, onDirty])

  const weekly = draft ? draft.days.reduce((n, d) => n + slotsPerDay(d, draft.slot_minutes), 0) : 0
  const weeklyShown = useCountUp(weekly)

  if (!draft || !saved) {
    return error ? (
      <div className="banner" role="alert">
        <md-icon aria-hidden>error</md-icon>
        <span>{error}</span>
      </div>
    ) : (
      <div className="card card--center">
        <md-circular-progress indeterminate />
      </div>
    )
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  // Уведомление «Сохранено» стоит на месте плашки — при новых изменениях убираем его сразу
  if (dirty && toast) setToast(0)
  const invalidDays = draft.days.map((d) => d.enabled && toMin(d.end) <= toMin(d.start))
  const invalid = invalidDays.some(Boolean)

  const setDay = (i: number, patch: Partial<DaySchedule>) =>
    setDraft((s) => s && { ...s, days: s.days.map((d, j) => (j === i ? { ...d, ...patch } : d)) })

  async function save() {
    if (!draft || invalid) return
    setSaving(true)
    setError(null)
    try {
      const s = await adminApi.saveSchedule(draft)
      const norm = { ...s, days: s.days.map((d) => ({ ...d, start: hhmm(d.start), end: hhmm(d.end) })) }
      setSaved(norm)
      setDraft(norm)
      setToast((n) => n + 1)
    } catch (e) {
      onError(e)
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const timeOptions = (current: string) =>
    (TIME_OPTIONS.includes(current) ? TIME_OPTIONS : [...TIME_OPTIONS, current].sort()).map((t) => (
      <md-select-option key={t} value={t} selected={t === current}>
        <div slot="headline">{t}</div>
      </md-select-option>
    ))

  return (
    <div className="schedule">
      <section className="card schedule__days">
        <header className="section-head">
          <div>
            <h2>Рабочие часы</h2>
            <p>Клиенты видят свободные окна только в эти часы</p>
          </div>
          <div className="weekly">
            <span className="weekly__value" aria-hidden>
              {weeklyShown}
            </span>
            <span className="weekly__label" aria-hidden>
              {plural(weekly, 'окно', 'окна', 'окон')} в неделю
            </span>
            {/* Для скринридера — только итоговое число, без промежуточных значений анимации */}
            <span className="sr-only" aria-live="polite">
              {weekly} {plural(weekly, 'окно', 'окна', 'окон')} в неделю
            </span>
          </div>
        </header>

        <ul className="day-rows">
          {draft.days.map((d, i) => (
            <li
              key={i}
              className="day-row"
              data-enabled={d.enabled || undefined}
              data-invalid={invalidDays[i] || undefined}
              style={{ '--i': i } as CSSProperties}
            >
              <label className="day-row__name">
                <Switch checked={d.enabled} label={DAY_NAMES[i]} onChange={(on) => setDay(i, { enabled: on })} />
                <span>{DAY_NAMES[i]}</span>
              </label>
              {d.enabled ? (
                <div className="day-row__times">
                  <md-outlined-select label="С" value={d.start} onInput={(e: InputEv) => TIME_RE.test(val(e)) && setDay(i, { start: val(e) })}>
                    {timeOptions(d.start)}
                  </md-outlined-select>
                  <span className="dash">—</span>
                  <md-outlined-select
                    label="До"
                    value={d.end}
                    error={invalidDays[i]}
                    onInput={(e: InputEv) => TIME_RE.test(val(e)) && setDay(i, { end: val(e) })}
                  >
                    {timeOptions(d.end)}
                  </md-outlined-select>
                  <span className="day-row__count">
                    {slotsPerDay(d, draft.slot_minutes)} {plural(slotsPerDay(d, draft.slot_minutes), 'окно', 'окна', 'окон')}
                  </span>
                </div>
              ) : (
                <span className="day-row__off">Выходной</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card schedule__rules">
        <header className="section-head">
          <div>
            <h2>Правила записи</h2>
            <p>Длительность визита и ограничения</p>
          </div>
        </header>
        <md-outlined-select
          label="Длительность одного окна"
          value={String(draft.slot_minutes)}
          onInput={(e: InputEv) => setDraft({ ...draft, slot_minutes: Number(val(e)) })}
        >
          {SLOT_OPTIONS.map((m) => (
            <md-select-option key={m} value={String(m)} selected={m === draft.slot_minutes}>
              <div slot="headline">{m} минут</div>
            </md-select-option>
          ))}
        </md-outlined-select>
        <md-outlined-select
          label="Запись открыта на"
          value={String(draft.booking_horizon_days)}
          onInput={(e: InputEv) => setDraft({ ...draft, booking_horizon_days: Number(val(e)) })}
        >
          {[...new Set([...HORIZON_OPTIONS, draft.booking_horizon_days])].sort((a, b) => a - b).map((n) => (
            <md-select-option key={n} value={String(n)} selected={n === draft.booking_horizon_days}>
              <div slot="headline">
                {n} {plural(n, 'день', 'дня', 'дней')} вперёд
              </div>
            </md-select-option>
          ))}
        </md-outlined-select>
        <md-outlined-select
          label="Закрывать запись"
          value={String(draft.min_lead_minutes)}
          onInput={(e: InputEv) => setDraft({ ...draft, min_lead_minutes: Number(val(e)) })}
        >
          {LEAD_OPTIONS.map((o) => (
            <md-select-option key={o.v} value={String(o.v)} selected={o.v === draft.min_lead_minutes}>
              <div slot="headline">{o.v ? `${o.label} до начала` : 'Не закрывать до начала'}</div>
            </md-select-option>
          ))}
        </md-outlined-select>
        <p className="hint">
          <md-icon aria-hidden>info</md-icon>
          Уже созданные записи сохраняются при любых изменениях расписания. Если поменять длительность окна,
          старая запись продолжит занимать своё время, и соседние новые окна на это время не откроются.
        </p>
      </section>

      {error && (
        <div className="banner" role="alert">
          <md-icon aria-hidden>error</md-icon>
          <span>{error}</span>
        </div>
      )}

      {/* Портал в <body>: у предков есть анимированный transform, а он делает их точкой
          отсчёта для position: fixed — и «спрятанная» плашка оставалась видна внизу страницы */}
      {createPortal(
        <>
          <div
            className="savebar"
            data-visible={dirty || undefined}
            data-error={(dirty && (invalid || error)) || undefined}
            inert={!dirty}
          >
            <span>
              {invalid
                ? 'Проверьте часы: конец раньше начала'
                : weekly === 0
                  ? 'Все дни выключены — клиенты не смогут записаться'
                  : error ? `Не сохранилось: ${error}` : 'Есть несохранённые изменения'}
            </span>
            <md-text-button
              onClick={() => {
                setDraft(saved)
                setError(null)
              }}
            >
              Сбросить
            </md-text-button>
            <md-filled-button onClick={save} disabled={saving || invalid}>
              {saving ? <md-circular-progress slot="icon" indeterminate /> : <md-icon aria-hidden slot="icon">save</md-icon>}
              Сохранить
            </md-filled-button>
          </div>

          {toast > 0 && (
            <div className="snackbar" key={toast} role="status">
              <md-icon aria-hidden>check_circle</md-icon>
              Расписание сохранено — клиенты уже видят новые окна
            </div>
          )}
        </>,
        document.body,
      )}
    </div>
  )
}
