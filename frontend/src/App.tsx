import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Center } from '@astryxdesign/core/Center'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Spinner } from '@astryxdesign/core/Spinner'
import { Step, Stepper } from '@astryxdesign/core/Stepper'
import { VStack } from '@astryxdesign/core/VStack'
import { LogIn, RefreshCw } from 'lucide-react'
import { api, ApiError, type Booking, type BookingRequest, type Config, type Day } from './api'
import { Backdrop, Brand, ThemeToggle } from './components/Backdrop'
import { daysInMonth, formatDuration, formatLongDate, formatTime, localInput, parseYmd, ymd } from './dates'
import { Calendar } from './components/Calendar'
import { NewsFeed } from './components/NewsFeed'
import { SlotList } from './components/SlotList'
import { EMPTY_CONTACT, type Contact } from './contact'

// Форма с выбором даты сдачи заметно тяжелее календаря — грузим её, когда выбрано время
const BookingForm = lazy(() => import('./components/BookingForm').then((m) => ({ default: m.BookingForm })))
const loadForm = () => import('./components/BookingForm')
import { Success } from './components/Success'

type Phase = 'pick' | 'form' | 'done'

const STEPS = ['Дата', 'Время', 'Заявка']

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
  const [step, setStep] = useState<Phase>('pick')
  // Сколько окон подряд занимает съёмка
  const [slotCount, setSlotCount] = useState(1)

  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [booking, setBooking] = useState<Booking | null>(null)
  // Данные формы живут здесь, чтобы не терялись при «Назад» и при смене времени
  const [contact, setContact] = useState<Contact>(EMPTY_CONTACT)
  const [nothingFree, setNothingFree] = useState(false)

  const paneRef = useRef<HTMLElement>(null)
  const noticeRef = useRef<HTMLElement>(null)
  const sending = useRef(false)
  const autoPicked = useRef(false)

  // Уведомление может оказаться за экраном (на телефоне форма ниже) — показываем его
  useEffect(() => {
    if (!notice) return
    noticeRef.current?.scrollIntoView({
      behavior: scrollBehavior(),
      block: 'center',
    })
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
    loadForm()
    setDate(d)
    setSlot(null)
    setStep('pick')
    setNotice(null)
    if (window.matchMedia('(max-width: 839px)').matches) {
      requestAnimationFrame(() =>
        paneRef.current?.scrollIntoView({
          behavior: scrollBehavior(),
          block: 'start',
        }),
      )
    }
  }, [])

  const selectSlot = (s: string) => {
    setSlot(s)
    setSlotCount(1)
    setSubmitError(null)
    setStep('form')
    // Календарь исчезает, форма встаёт на его место — показываем её начало
    requestAnimationFrame(() =>
      paneRef.current?.scrollIntoView({
        behavior: scrollBehavior(),
        block: 'start',
      }),
    )
  }

  async function submit(data: Omit<BookingRequest, 'start' | 'slots'>) {
    // Повторный Enter во время отправки иначе получил бы 409 и сбросил экран успеха
    if (!slot || sending.current) return
    sending.current = true
    setSubmitting(true)
    setSubmitError(null)
    try {
      setBooking(await api.book({ start: slot, slots: slotCount, ...data }))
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
        <Card maxWidth={560} padding={6} elevation="low" className="panel">
          <VStack gap={4} hAlign="start">
            <Banner status="error" title={fatal} />
            <Button label="Обновить" icon={<Icon icon={RefreshCw} />} onClick={() => location.reload()} />
          </VStack>
        </Card>
      </Shell>
    )
  }

  if (!config) {
    return (
      <Shell>
        <Center minHeight={320}>
          <Spinner size="xl" aria-label="Загружаем расписание" />
        </Center>
      </Shell>
    )
  }

  const tz = config.timezone
  // Свободные окна подряд от выбранного — из них собираются варианты длительности
  const daySlots = date ? (days[date]?.slots ?? []) : []
  const run: string[] = []
  for (let i = daySlots.findIndex((s) => s.start === slot); i >= 0 && i < daySlots.length; i++) {
    const s = daySlots[i]
    if (!s.available || (run.length && daySlots[i - 1].end !== s.start)) break
    run.push(s.end)
    if (run.length >= config.max_booking_slots) break
  }
  const durations = run.map((_, i) => ({
    value: String(i + 1),
    label: formatDuration((i + 1) * config.slot_minutes),
  }))
  const count = Math.min(slotCount, Math.max(run.length, 1))
  const endIso = run[count - 1]
  const range = (from: string, to?: string) =>
    to ? `${formatTime(from, tz)}–${formatTime(to, tz)}` : formatTime(from, tz)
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
        <Card maxWidth={560} padding={8} elevation="low" className="panel panel--center">
          <Success
            booking={booking}
            summary={`${formatLongDate(date ?? booking.start.slice(0, 10))}, ${range(booking.start, booking.end)}`}
            onDone={restart}
          />
        </Card>
      </Shell>
    )
  }

  return (
    <Shell>
      <NewsFeed />
      <Stepper activeStep={activeStep} label="Шаги записи" density="compact">
        {STEPS.map((label, i) => (
          <Step key={label} step={i} label={label} />
        ))}
      </Stepper>

      {notice && (
        <VStack ref={noticeRef}>
          <Banner status="info" title={notice} isDismissable dismissLabel="Закрыть" onDismiss={() => setNotice(null)} />
        </VStack>
      )}

      {step === 'form' && slot ? (
        // На шаге заявки календарь не нужен — вся карточка отдана форме
        <Card padding={0} elevation="low" className="panel">
          <section className="pane pane--form" ref={paneRef} key="form">
            <Suspense
              fallback={
                <Center minHeight={320}>
                  <Spinner size="lg" aria-label="Открываем форму" />
                </Center>
              }
            >
              <BookingForm
                values={contact}
                onChange={setContact}
                dateLabel={date ? formatLongDate(date) : ''}
                timeLabel={slot ? range(slot, endIso) : ''}
                durations={durations}
                slots={count}
                onSlotsChange={setSlotCount}
                shootLocal={localInput(slot, tz)}
                submitting={submitting}
                error={submitError}
                onBack={() => setStep('pick')}
                onSubmit={submit}
              />
            </Suspense>
          </section>
        </Card>
      ) : (
        <Card padding={0} elevation="low" className="panel split">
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
          <section className="pane" ref={paneRef} key={date ?? 'none'}>
            <SlotList
              day={date ? (days[date] ?? null) : null}
              timezone={tz}
              selected={slot}
              nothingFree={nothingFree}
              onSelect={selectSlot}
            />
          </section>
        </Card>
      )}
    </Shell>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <VStack className="shell">
      <Backdrop />
      <HStack as="header" className="topbar" hAlign="between" vAlign="center" gap={2}>
        <Brand />
        <HStack gap={2} vAlign="center">
          <ThemeToggle />
          <Button href="/admin" label="Войти" icon={<Icon icon={LogIn} />} />
        </HStack>
      </HStack>
      <VStack as="main" className="main" gap={5}>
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
      </VStack>
    </VStack>
  )
}
