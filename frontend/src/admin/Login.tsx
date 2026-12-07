import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Heading } from '@astryxdesign/core/Heading'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import { ArrowLeft, KeyRound, Lock, LockKeyhole, LogIn } from 'lucide-react'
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

  async function submit(e: FormEvent) {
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
    requestAnimationFrame(() => form.querySelector<HTMLElement>('input')?.focus())
  }

  return (
    <form className="login" onSubmit={submit} ref={formRef}>
      <Card padding={8} elevation="low" className="panel">
        <VStack gap={4} hAlign="center">
          <span className="login__badge" data-locked={locked || undefined} aria-hidden>
            <Icon icon={locked ? LockKeyhole : Lock} size="lg" />
          </span>
          <VStack gap={1} hAlign="center">
            <Heading level={1} justify="center">
              Вход в админку
            </Heading>
            <Text color="secondary" justify="center">
              Записи клиентов и настройки расписания
            </Text>
          </VStack>
          {notice && !error && !locked && <Banner status="info" title={notice} />}

          {locked ? (
            <VStack gap={2} hAlign="center" role="alert">
              <span className="lockout__timer" aria-hidden>
                {mmss(secondsLeft)}
              </span>
              <Text color="secondary" justify="center">
                Слишком много неверных попыток. Вход снова станет доступен, когда таймер дойдёт до нуля.
              </Text>
            </VStack>
          ) : (
            <TextInput
              label="Пароль"
              type="password"
              autoComplete="current-password"
              width="100%"
              startIcon={KeyRound}
              value={password}
              onChange={setPassword}
              status={error ? { type: 'error', message: error } : undefined}
            />
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            width="100%"
            label="Войти"
            icon={<Icon icon={LogIn} />}
            isLoading={busy}
            isDisabled={locked || !password}
          />
          <Button href="/" variant="ghost" label="На сайт" icon={<Icon icon={ArrowLeft} />} />
        </VStack>
      </Card>
    </form>
  )
}
