import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { api, ApiError, type Booking, type BookingRequest, type Config, type Day } from './api'
import { Backdrop, Brand, ThemeToggle } from './components/Backdrop'
import { daysInMonth, formatLongDate, formatTime, localInput, parseYmd, ymd } from './dates'
import { Calendar } from './components/Calendar'
import { SlotList } from './components/SlotList'
import { BookingForm, EMPTY_CONTACT, type Contact } from './components/BookingForm'
import { Success } from './components/Success'

type Step = 'pick' | 'form' | 'done'

const STEPS: { id: Step | 'time'; label: string }[] = [
  { id: 'pick', label: 'Дата' },
  { id: 'time', label: 'Время' },
  { id: 'form', label: 'Заявка' },
]

const monthIndex = (y: number, m: number) => y * 12 + m
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const scrollBehavior = (): ScrollBehavior => (reducedMotion() ? 'auto' : 'smooth')

export default function App() {
  const [config, setConfig] = useState<Config | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)

  const [view, setView] = useState({ year: 0, month: 0 })
  const [dir, setDir] = useState<1 | -1>(1) // направление листания месяцев — для анимации
  const [days, setDays] = useState<Record<string, Day>>({})
  const [loadingMonth, setLoadingMonth] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const [date, setDate] = useState<string | null>(null)
  const [slot, setSlot] = useState<string | null>(null)
  const [step, setStep] = useState<Step>('pick')

  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [booking, setBooking] = useState<Booking | null>(null)
  // Данные формы живут здесь, чтобы не терялись при «Назад» и при смене времени
  const [contact, setContact] = useState<Contact>(EMPTY_CONTACT)
  const [nothingFree, setNothingFree] = useState(false)

  const paneRef = useRef<HTMLDivElement>(null)
  const noticeRef = useRef<HTMLDivElement>(null)
  const sending = useRef(false)
  const autoPicked = useRef(false)

  // Уведомление может оказаться за экраном (на телефоне форма ниже) — показываем его
  useEffect(() => {
    if (!notice) return
    noticeRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' })
    noticeRef.current?.focus({ preventScroll: true })
  }, [notice])

  useEffect(() => {
    api
      .config()
      .then((c) => {
        setConfig(c)
        const { y, m } = parseYmd(c.first_date)
        setView({ year: y, month: m })
      })
      .catch((e: Error) => setFatal(e.message))
  }, [])

  // Загружаем свободные окна видимого месяца
  useEffect(() => {
    if (!config) return
    const from = ymd(view.year, view.month, 1)
    const to = ymd(view.year, view.month, daysInMonth(view.year, view.month))
    const lo = from < config.first_date ? config.first_date : from
    const hi = to > config.last_date ? config.last_date : to
    if (lo > hi) return
    let cancelled = false
    setLoadingMonth(true)
    api
      .availability(lo, hi)
      .then((list) => {
        if (cancelled) return
        setDays((prev) => {
          const next = { ...prev }
          for (const d of list) next[d.date] = d
          return next
        })
        // При первом открытии сразу показываем ближайший день со свободным временем,
        // а если в этом месяце всё занято — листаем дальше
        if (!autoPicked.current) {
          const first = list.find((d) => d.free_count > 0)
          if (first) {
            autoPicked.current = true
            setDate(first.date)
          } else if (hi < config.last_date) {
            const next = monthIndex(view.year, view.month) + 1
            setDir(1)
            setView({ year: Math.floor(next / 12), month: next % 12 })
          } else {
            autoPicked.current = true
            setNothingFree(true)
          }
        }
      })
      .catch((e: Error) => !cancelled && setNotice(e.message))
      .finally(() => !cancelled && setLoadingMonth(false))
    return () => {
      cancelled = true
    }
  }, [config, view, reloadKey])

  const selectDate = useCallback((d: string) => {
    setDate(d)
    setSlot(null)
    setStep('pick')
    setNotice(null)
    if (window.matchMedia('(max-width: 839px)').matches) {
      requestAnimationFrame(() => paneRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }))
    }
  }, [])

  const selectSlot = (s: string) => {
    setSlot(s)
    setSubmitError(null)
    setStep('form')
  }

  async function submit(data: Omit<BookingRequest, 'start'>) {
    // Повторный Enter во время отправки иначе получил бы 409 и сбросил экран успеха
    if (!slot || sending.current) return
    sending.current = true
    setSubmitting(true)
    setSubmitError(null)
    try {
      setBooking(await api.book({ start: slot, ...data }))
      setStep('done')
      setContact(EMPTY_CONTACT)
      setReloadKey((k) => k + 1)
      window.scrollTo({ top: 0, behavior: scrollBehavior() })
    } catch (e) {
      if (e instanceof ApiError && (e.status === 409 || e.status === 422) && !e.fieldErrors) {
        // Время заняли или оно устарело — возвращаем к выбору и обновляем сетку
        setNotice(e.message)
        setSlot(null)
        setStep('pick')
        setReloadKey((k) => k + 1)
      } else {
        setSubmitError((e as Error).message)
      }
    } finally {
      sending.current = false
      setSubmitting(false)
    }
  }

  function restart() {
    setBooking(null)
    setSlot(null)
    setStep('pick')
  }

  if (fatal) {
    return (
      <Shell>
        <div className="card card--center">
          <div className="banner" role="alert">
            <md-icon aria-hidden>cloud_off</md-icon>
            <span>{fatal}</span>
          </div>
          <md-filled-tonal-button onClick={() => location.reload()}>Обновить</md-filled-tonal-button>
        </div>
      </Shell>
    )
  }

  if (!config) {
    return (
      <Shell>
        <div className="card card--center">
          <md-circular-progress indeterminate />
        </div>
      </Shell>
    )
  }

  const tz = config.timezone
  const summary = date && slot ? `${formatLongDate(date)}, ${formatTime(slot, tz)}` : ''
  const first = parseYmd(config.first_date)
  const last = parseYmd(config.last_date)
  const cur = monthIndex(view.year, view.month)
  const shift = (delta: number) => {
    const idx = cur + delta
    setDir(delta > 0 ? 1 : -1)
    setView({ year: Math.floor(idx / 12), month: idx % 12 })
  }
  const activeStep = step === 'form' ? 2 : date ? 1 : 0

  if (step === 'done' && booking) {
    return (
      <Shell>
        <div className="card card--center">
          <Success booking={booking} summary={summary} onDone={restart} />
        </div>
      </Shell>
    )
  }

  return (
    <Shell>
      <ol className="stepper" aria-label="Шаги записи">
        {STEPS.map((s, i) => (
          <li
            key={s.id}
            data-state={i < activeStep ? 'done' : i === activeStep ? 'active' : 'todo'}
            aria-current={i === activeStep ? 'step' : undefined}
          >
            <span className="stepper__num">{i < activeStep ? <md-icon aria-hidden>check</md-icon> : i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>

      {notice && (
        <div className="banner banner--floating" role="alert" ref={noticeRef} tabIndex={-1}>
          <md-icon aria-hidden>info</md-icon>
          <span>{notice}</span>
          <md-icon-button aria-label="Закрыть" onClick={() => setNotice(null)}>
            <md-icon aria-hidden>close</md-icon>
          </md-icon-button>
        </div>
      )}

      <div className="card card--split">
        <Calendar
          year={view.year}
          month={view.month}
          direction={dir}
          days={days}
          loading={loadingMonth}
          selected={date}
          today={config.first_date}
          canPrev={cur > monthIndex(first.y, first.m)}
          canNext={cur < monthIndex(last.y, last.m)}
          onPrev={() => shift(-1)}
          onNext={() => shift(1)}
          onSelect={selectDate}
        />
        <div className="pane" ref={paneRef} key={step === 'form' ? 'form' : date ?? 'none'}>
          {step === 'form' && slot ? (
            <BookingForm
              values={contact}
              onChange={setContact}
              summary={summary}
              shootLocal={localInput(slot, tz)}
              submitting={submitting}
              error={submitError}
              onBack={() => setStep('pick')}
              onSubmit={submit}
            />
          ) : (
            <SlotList
              day={date ? days[date] ?? null : null}
              timezone={tz}
              selected={slot}
              nothingFree={nothingFree}
              onSelect={selectSlot}
            />
          )}
        </div>
      </div>

    </Shell>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="shell">
      <Backdrop />
      <header className="topbar">
        <Brand />
        <div className="topbar__actions">
          <ThemeToggle />
          <md-filled-tonal-button href="/admin" className="login-btn">
            <md-icon aria-hidden slot="icon">login</md-icon>
            Войти
          </md-filled-tonal-button>
        </div>
      </header>
      <main className="main">
        <h1 className="hero" aria-label="Запишитесь на удобное время">
          <span className="hero__word" style={{ '--i': 0 } as CSSProperties} aria-hidden>
            Запишитесь
          </span>{' '}
          <span className="hero__accent" aria-hidden>
            {['на', 'удобное', 'время'].map((w, i) => (
              <Fragment key={w}>
                {i > 0 && ' '}
                <span className="hero__word" style={{ '--i': i + 1 } as CSSProperties}>
                  {w}
                </span>
              </Fragment>
            ))}
          </span>
        </h1>
        {children}
      </main>
    </div>
  )
}
