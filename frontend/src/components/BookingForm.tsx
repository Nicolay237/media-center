import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { DateTimeInput } from '@astryxdesign/core/DateTimeInput'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Selector } from '@astryxdesign/core/Selector'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import {
  ArrowLeft,
  BriefcaseBusiness,
  Building2,
  Clapperboard,
  Clock,
  Mail,
  Phone,
  Send,
  Timer,
  User,
} from 'lucide-react'
import type { BookingRequest } from '../api'
import { isoDateTime } from '../dates'

import { type Contact } from '../contact'

type Field = keyof Contact

interface Props {
  values: Contact
  onChange: (v: Contact | ((v: Contact) => Contact)) => void
  dateLabel: string
  timeLabel: string
  /** Варианты длительности: value — число окон подряд */
  durations: { value: string; label: string }[]
  slots: number
  onSlotsChange: (n: number) => void
  /** Начало съёмки во времени центра, «YYYY-MM-DDTHH:MM» — сдача не может быть раньше */
  shootLocal: string
  submitting: boolean
  error: string | null
  onBack: () => void
  onSubmit: (data: Omit<BookingRequest, 'start' | 'slots'>) => void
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

export function BookingForm({
  values,
  onChange: setValues,
  dateLabel,
  timeLabel,
  durations,
  slots,
  onSlotsChange,
  shootLocal,
  submitting,
  error,
  onBack,
  onSubmit,
}: Props) {
  const [touched, setTouched] = useState(false)
  const errors = touched ? validate(values, shootLocal) : {}
  const formRef = useRef<HTMLFormElement>(null)

  // Фокус в первое поле: после клика по времени кнопка исчезает, и фокус иначе теряется
  useEffect(() => {
    const t = setTimeout(() => formRef.current?.querySelector<HTMLElement>('input')?.focus(), 350)
    return () => clearTimeout(t)
  }, [])

  const set = (f: Field) => (v: string) => setValues((prev) => ({ ...prev, [f]: v }))
  const status = (f: Field) => (errors[f] ? { type: 'error' as const, message: errors[f] } : undefined)
  const text = (f: Field) => ({
    value: values[f],
    onChange: set(f),
    status: status(f),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    if (submitting) return
    setTouched(true)
    if (Object.keys(validate(values, shootLocal)).length) {
      // Первое по порядку на экране поле с ошибкой
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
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
    <form className="form" onSubmit={submit} noValidate ref={formRef}>
      <VStack gap={5}>
        <HStack gap={2} vAlign="center" className="form__head">
          <IconButton
            label="Назад к выбору времени"
            variant="ghost"
            icon={<Icon icon={ArrowLeft} />}
            onClick={onBack}
          />
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              Дата и время съёмок
            </Text>
            <Heading level={2} className="form__when">
              <span className="form__date">{dateLabel}</span>
              <span className="form__time">{timeLabel}</span>
            </Heading>
          </VStack>
          <div className="form__duration">
            <Selector
              label="Длительность съёмки"
              startIcon={Clock}
              description={durations.length > 1 ? undefined : 'Следующее окно уже занято'}
              options={durations}
              value={String(slots)}
              onChange={(v) => v && onSlotsChange(Number(v))}
              isDisabled={durations.length < 2}
            />
          </div>
        </HStack>

        <Heading level={3}>Сведения о заказчике</Heading>
        <div className="form__grid">
          <TextInput label="ФИО" autoComplete="name" isRequired startIcon={User} {...text('name')} />
          <TextInput
            label="Подразделение"
            autoComplete="organization"
            isRequired
            startIcon={Building2}
            {...text('department')}
          />
          <TextInput
            label="Должность"
            autoComplete="organization-title"
            isRequired
            startIcon={BriefcaseBusiness}
            {...text('position')}
          />
          <TextInput
            label="Телефон"
            type="tel"
            autoComplete="tel"
            placeholder="+7 999 123-45-67"
            isRequired
            startIcon={Phone}
            {...text('phone')}
          />
          <TextInput label="Email" type="email" autoComplete="email" isOptional startIcon={Mail} {...text('email')} />
        </div>

        <Heading level={3}>Заявка</Heading>
        <TextInput
          label="Задание"
          placeholder="Например, видеоролик ко дню открытых дверей"
          isRequired
          startIcon={Clapperboard}
          {...text('task')}
        />
        <div className="form__grid">
          <TextArea label="Описание задания" rows={4} isRequired {...text('description')} />
          <TextArea label="Цель (польза для вуза)" rows={3} isRequired {...text('goal')} />
          <TextInput
            label="Планируемый хронометраж"
            placeholder="Например, 3 минуты"
            isOptional
            startIcon={Timer}
            {...text('planned_duration')}
          />
          <DateTimeInput
            label="Желаемая дата и время сдачи"
            isOptional
            hasClear
            hourFormat="24h"
            weekStartsOn="mon"
            min={isoDateTime(shootLocal)}
            placeholder="Дата"
            timePlaceholder="Время"
            value={isoDateTime(values.desired_delivery)}
            onChange={(v) => set('desired_delivery')(v ?? '')}
            status={status('desired_delivery')}
          />
        </div>

        {error && <Banner status="error" title={error} />}

        <div className="form__footer">
          <Text as="p" type="supporting" color="secondary">
            Нажимая «Отправить заявку», вы соглашаетесь на обработку персональных данных для связи по заявке.
          </Text>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            label={submitting ? 'Отправляем…' : 'Отправить заявку'}
            icon={<Icon icon={Send} />}
            isLoading={submitting}
          />
        </div>
      </VStack>
    </form>
  )
}
