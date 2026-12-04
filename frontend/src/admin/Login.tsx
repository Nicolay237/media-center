import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { adminApi, ApiError } from '../api'

const LOCK_KEY = 'mc-login-locked-until'

function readLock(): number {
  try {
    return Number(sessionStorage.getItem(LOCK_KEY)) || 0
  } catch {
    return 0
  }
}

function writeLock(until: number) {
  try {
    if (until) sessionStorage.setItem(LOCK_KEY, String(until))
    else sessionStorage.removeItem(LOCK_KEY)
  } catch {
    /* сервер всё равно не пустит — это только для отсчёта */
  }
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`

export function Login({ onLogin, notice }: { onLogin: (token: string) => void; notice?: string | null }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const [lockedUntil, setLockedUntil] = useState(readLock)
  const [now, setNow] = useState(Date.now)

  const secondsLeft = Math.max(0, Math.ceil((lockedUntil - now) / 1000))
  const locked = secondsLeft > 0

  // Тикаем раз в секунду, пока идёт блокировка
  useEffect(() => {
    if (!lockedUntil) return
    const t = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= lockedUntil) {
        setLockedUntil(0)
        writeLock(0)
        setError(null)
      }
    }, 1000)
    return () => clearInterval(t)
  }, [lockedUntil])

  async function submit(e: FormEvent | KeyboardEvent) {
    e.preventDefault()
    if (!password || locked || busy) return
    setBusy(true)
    setError(null)
    try {
      const r = await adminApi.login(password)
      onLogin(r.token)
    } catch (err) {
      if (err instanceof ApiError && err.status === 429 && err.retryAfter) {
        const until = Date.now() + err.retryAfter * 1000
        setLockedUntil(until)
        setNow(Date.now())
        writeLock(until)
        setPassword('')
      }
      setError((err as Error).message)
      shake()
    } finally {
      setBusy(false)
    }
  }

  // Трясём карточку без пересоздания формы — фокус остаётся в поле пароля
  function shake() {
    const form = formRef.current
    if (!form || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    form.animate(
      [0, -10, 10, -10, 10, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 450, easing: 'ease-out' },
    )
    requestAnimationFrame(() => form.querySelector<HTMLElement>('md-outlined-text-field')?.focus())
  }

  return (
    <form className="card login" onSubmit={submit} ref={formRef}>
      <div className="login__badge" data-locked={locked || undefined} aria-hidden>
        <md-icon aria-hidden>{locked ? 'lock_clock' : 'lock'}</md-icon>
      </div>
      <h1 className="login__title">Вход в админку</h1>
      <p className="login__text">Записи клиентов и настройки расписания</p>
      {notice && !error && !locked && (
        <div className="banner banner--floating banner--flush" role="status">
          <md-icon aria-hidden>schedule</md-icon>
          <span>{notice}</span>
        </div>
      )}

      {locked ? (
        <div className="lockout" role="alert">
          <span className="lockout__timer" aria-hidden>
            {mmss(secondsLeft)}
          </span>
          <span>Слишком много неверных попыток. Вход снова станет доступен, когда таймер дойдёт до нуля.</span>
        </div>
      ) : (
        <md-outlined-text-field
          label="Пароль"
          type="password"
          autocomplete="current-password"
          value={password}
          error={Boolean(error)}
          errorText={error ?? ''}
          onInput={(e: { target: EventTarget }) => setPassword((e.target as HTMLInputElement).value)}
          onKeyDown={(e: KeyboardEvent) => e.key === 'Enter' && submit(e)}
        >
          <md-icon aria-hidden slot="leading-icon">key</md-icon>
        </md-outlined-text-field>
      )}

      <md-filled-button type="submit" className="submit" disabled={busy || locked || !password}>
        {busy ? <md-circular-progress slot="icon" indeterminate /> : <md-icon aria-hidden slot="icon">login</md-icon>}
        Войти
      </md-filled-button>
      <md-text-button href="/">
        <md-icon aria-hidden slot="icon">arrow_back</md-icon>
        На сайт
      </md-text-button>
    </form>
  )
}
