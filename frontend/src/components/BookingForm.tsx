import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { BookingRequest } from '../api'

/** Поля заявки в медиастудию (по бланку). «Дата и время съёмок» — выбранное окно. */
type Field =
  | 'name'
  | 'department'
  | 'position'
  | 'phone'
  | 'email'
  | 'task'
  | 'description'
  | 'goal'
  | 'planned_duration'
  | 'desired_delivery'
export type Contact = Record<Field, string>
export const EMPTY_CONTACT: Contact = {
  name: '',
  department: '',
  position: '',
  phone: '',
  email: '',
  task: '',
  description: '',
  goal: '',
  planned_duration: '',
  desired_delivery: '',
}

interface Props {
  values: Contact
  onChange: (v: Contact | ((v: Contact) => Contact)) => void
  summary: string
  /** Начало съёмки во времени центра, «YYYY-MM-DDTHH:MM» — сдача не может быть раньше */
  shootLocal: string
  submitting: boolean
  error: string | null
  onBack: () => void
  onSubmit: (data: Omit<BookingRequest, 'start'>) => void
}

const PHONE_RE = /^\+?[0-9\s\-()]{7,20}$/
const digitCount = (s: string) => s.replace(/\D/g, '').length
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const REQUIRED: [Field, string][] = [
  ['name', 'Укажите ФИО'],
  ['department', 'Укажите подразделение'],
  ['position', 'Укажите должность'],
  ['task', 'Коротко: что нужно снять'],
  ['description', 'Опишите задание'],
  ['goal', 'Чем это полезно вузу?'],
]
const MAX: Partial<Record<Field, number>> = {
  name: 100,
  department: 200,
  position: 150,
  task: 200,
  description: 3000,
  goal: 2000,
  planned_duration: 100,
}

function validate(v: Contact, shootLocal: string) {
  const e: Partial<Record<Field, string>> = {}
  for (const [f, msg] of REQUIRED) if (!v[f].trim()) e[f] = msg
  for (const [f, max] of Object.entries(MAX) as [Field, number][]) {
    if (!e[f] && v[f].trim().length > max) e[f] = `Не длиннее ${max} символов`
  }
  const phone = v.phone.trim()
  if (!PHONE_RE.test(phone) || digitCount(phone) < 7 || digitCount(phone) > 15) e.phone = 'Например, +7 999 123-45-67'
  if (v.email.trim() && !EMAIL_RE.test(v.email.trim())) e.email = 'Проверьте адрес почты'
  if (v.desired_delivery && v.desired_delivery <= shootLocal) e.desired_delivery = 'Позже даты съёмок'
  return e
}

const valueOf = (e: { target: EventTarget }) => (e.target as HTMLInputElement).value

export function BookingForm({ values, onChange: setValues, summary, shootLocal, submitting, error, onBack, onSubmit }: Props) {
  const [touched, setTouched] = useState(false)
  const errors = touched ? validate(values, shootLocal) : {}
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
    const bad = Object.keys(validate(values, shootLocal))
    if (bad.length) {
      // Первое по порядку на экране поле с ошибкой
      const fields = [...(formRef.current?.querySelectorAll<HTMLElement>('[data-field]') ?? [])]
      fields.find((el) => bad.includes(el.dataset.field!))?.focus()
      return
    }
    const t = (f: Field) => values[f].trim()
    onSubmit({
      name: t('name'),
      department: t('department'),
      position: t('position'),
      phone: t('phone'),
      email: t('email') || undefined,
      task: t('task'),
      description: t('description'),
      goal: t('goal'),
      planned_duration: t('planned_duration') || undefined,
      desired_delivery: values.desired_delivery || undefined,
    })
  }

  return (
    <form
      className="form"
      onSubmit={submit}
      noValidate
      ref={formRef}
      onKeyDown={(e) => {
        // Поля M3 сами не отправляют форму по Enter; в многострочных полях Enter — перенос строки
        const field = (e.target as HTMLElement).closest('md-outlined-text-field') as HTMLElement & { type?: string }
        if (e.key === 'Enter' && field && field.type !== 'textarea') submit(e)
      }}
    >
      <header className="pane-head pane-head--row">
        <md-icon-button type="button" aria-label="Назад к выбору времени" onClick={onBack}>
          <md-icon aria-hidden>arrow_back</md-icon>
        </md-icon-button>
        <div>
          <p className="pane-head__eyebrow">Дата и время съёмок</p>
          <h2 className="pane-head__title">{summary}</h2>
        </div>
      </header>

      <h3 className="form__section">Сведения о заказчике</h3>
      <md-outlined-text-field label="ФИО" autocomplete="name" required {...bind('name')}>
        <md-icon aria-hidden slot="leading-icon">person</md-icon>
      </md-outlined-text-field>
      <md-outlined-text-field label="Подразделение" autocomplete="organization" required {...bind('department')}>
        <md-icon aria-hidden slot="leading-icon">apartment</md-icon>
      </md-outlined-text-field>
      <md-outlined-text-field label="Должность" autocomplete="organization-title" required {...bind('position')}>
        <md-icon aria-hidden slot="leading-icon">badge</md-icon>
      </md-outlined-text-field>
      <md-outlined-text-field
        label="Телефон"
        type="tel"
        autocomplete="tel"
        placeholder="+7 999 123-45-67"
        supportingText="Для связи по заявке"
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

      <h3 className="form__section">Заявка</h3>
      <md-outlined-text-field label="Задание" placeholder="Например, видеоролик ко дню открытых дверей" required {...bind('task')}>
        <md-icon aria-hidden slot="leading-icon">movie</md-icon>
      </md-outlined-text-field>
      <md-outlined-text-field label="Описание задания" type="textarea" rows={4} required {...bind('description')} />
      <md-outlined-text-field label="Цель (польза для вуза)" type="textarea" rows={3} required {...bind('goal')} />
      <md-outlined-text-field
        label="Планируемый хронометраж"
        placeholder="Например, 3 минуты"
        supportingText="Необязательно"
        {...bind('planned_duration')}
      >
        <md-icon aria-hidden slot="leading-icon">timer</md-icon>
      </md-outlined-text-field>
      <md-outlined-text-field
        label="Желаемая дата и время сдачи"
        type="datetime-local"
        min={shootLocal}
        supportingText="Необязательно"
        {...bind('desired_delivery')}
      />

      {error && (
        <div className="banner" role="alert">
          <md-icon aria-hidden>error</md-icon>
          <span>{error}</span>
        </div>
      )}

      <p className="consent">
        Нажимая «Отправить заявку», вы соглашаетесь на обработку персональных данных для связи по заявке.
      </p>

      <md-filled-button type="submit" className="submit" disabled={submitting}>
        {submitting ? (
          <md-circular-progress slot="icon" indeterminate />
        ) : (
          <md-icon aria-hidden slot="icon">send</md-icon>
        )}
        {submitting ? 'Отправляем…' : 'Отправить заявку'}
      </md-filled-button>
    </form>
  )
}
