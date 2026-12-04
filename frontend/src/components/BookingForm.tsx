import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { BookingRequest } from '../api'

type Field = 'name' | 'phone' | 'email' | 'comment'
export type Contact = Record<Field, string>
export const EMPTY_CONTACT: Contact = { name: '', phone: '', email: '', comment: '' }

interface Props {
  values: Contact
  onChange: (v: Contact | ((v: Contact) => Contact)) => void
  summary: string
  submitting: boolean
  error: string | null
  onBack: () => void
  onSubmit: (data: Omit<BookingRequest, 'start'>) => void
}

const PHONE_RE = /^\+?[0-9\s\-()]{7,20}$/
const digitCount = (s: string) => s.replace(/\D/g, '').length
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validate(v: Record<Field, string>) {
  const e: Partial<Record<Field, string>> = {}
  if (!v.name.trim()) e.name = 'Как к вам обращаться?'
  else if (v.name.trim().length > 100) e.name = 'Не длиннее 100 символов'
  const phone = v.phone.trim()
  if (!PHONE_RE.test(phone) || digitCount(phone) < 7 || digitCount(phone) > 15) e.phone = 'Например, +7 999 123-45-67'
  if (v.email.trim() && !EMAIL_RE.test(v.email.trim())) e.email = 'Проверьте адрес почты'
  return e
}

const valueOf = (e: { target: EventTarget }) => (e.target as HTMLInputElement).value

export function BookingForm({ values, onChange: setValues, summary, submitting, error, onBack, onSubmit }: Props) {
  const [touched, setTouched] = useState(false)
  const errors = touched ? validate(values) : {}
  const formRef = useRef<HTMLFormElement>(null)

  // Фокус в первое поле: после клика по времени кнопка исчезает, и фокус иначе теряется
  useEffect(() => {
    const t = setTimeout(() => formRef.current?.querySelector<HTMLElement>('md-outlined-text-field')?.focus(), 350)
    return () => clearTimeout(t)
  }, [])

  const bind = (f: Field) => ({
    'data-field': f,
    value: values[f],
    error: Boolean(errors[f]),
    errorText: errors[f] ?? '',
    onInput: (e: { target: EventTarget }) => setValues((v) => ({ ...v, [f]: valueOf(e) })),
  })

  function submit(e: FormEvent | KeyboardEvent) {
    e.preventDefault()
    if (submitting) return
    setTouched(true)
    const bad = Object.keys(validate(values))
    if (bad.length) {
      formRef.current?.querySelector<HTMLElement>(`[data-field="${bad[0]}"]`)?.focus()
      return
    }
    onSubmit({
      name: values.name.trim(),
      phone: values.phone.trim(),
      email: values.email.trim() || undefined,
      comment: values.comment.trim() || undefined,
    })
  }

  return (
    <form
      className="form"
      onSubmit={submit}
      noValidate
      ref={formRef}
      onKeyDown={(e) => {
        // Поля M3 сами не отправляют форму по Enter; в комментарии Enter — перенос строки
        const field = (e.target as HTMLElement).closest('md-outlined-text-field') as HTMLElement & { type?: string }
        if (e.key === 'Enter' && field && field.type !== 'textarea') submit(e)
      }}
    >
      <header className="pane-head pane-head--row">
        <md-icon-button type="button" aria-label="Назад к выбору времени" onClick={onBack}>
          <md-icon aria-hidden>arrow_back</md-icon>
        </md-icon-button>
        <div>
          <p className="pane-head__eyebrow">Ваш визит</p>
          <h2 className="pane-head__title">{summary}</h2>
        </div>
      </header>

      <md-outlined-text-field label="Имя" autocomplete="name" required {...bind('name')}>
        <md-icon aria-hidden slot="leading-icon">person</md-icon>
      </md-outlined-text-field>
      <md-outlined-text-field
        label="Телефон"
        type="tel"
        autocomplete="tel"
        placeholder="+7 999 123-45-67"
        required
        {...bind('phone')}
      >
        <md-icon aria-hidden slot="leading-icon">call</md-icon>
      </md-outlined-text-field>
      <md-outlined-text-field
        label="Email"
        type="email"
        autocomplete="email"
        supportingText="Необязательно"
        {...bind('email')}
      >
        <md-icon aria-hidden slot="leading-icon">mail</md-icon>
      </md-outlined-text-field>
      <md-outlined-text-field
        label="Комментарий"
        type="textarea"
        rows={3}
        maxLength={500}
        supportingText="Необязательно"
        {...bind('comment')}
      />

      {error && (
        <div className="banner" role="alert">
          <md-icon aria-hidden>error</md-icon>
          <span>{error}</span>
        </div>
      )}

      <p className="consent">
        Нажимая «Записаться», вы соглашаетесь на обработку персональных данных для связи по записи.
      </p>

      <md-filled-button type="submit" className="submit" disabled={submitting}>
        {submitting ? (
          <md-circular-progress slot="icon" indeterminate />
        ) : (
          <md-icon aria-hidden slot="icon">event_available</md-icon>
        )}
        {submitting ? 'Записываем…' : 'Записаться'}
      </md-filled-button>
    </form>
  )
}
