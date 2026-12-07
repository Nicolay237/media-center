import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@astryxdesign/core/Button'
import { DateTimeInput } from '@astryxdesign/core/DateTimeInput'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import { ClipboardCheck, Printer, Save } from 'lucide-react'
import { adminApi, type AdminBooking, type LabFields } from '../api'
import { dateIn, formatLocal, formatLongDate, formatTime, isoDateTime } from '../dates'

/** «2026-12-20T15:30:00» → «2026-12-20T15:30» для поля datetime-local */
const toInput = (v: string | null) => (v ? v.slice(0, 16) : '')

/** Дата и время съёмок: «Понедельник, 7 декабря 2026, 10:00–10:30» */
function shootText(b: AdminBooking, tz: string) {
  const day = dateIn(b.start, tz)
  return `${formatLongDate(day)} ${day.slice(0, 4)}, ${formatTime(b.start, tz)}–${formatTime(b.end, tz)}`
}

function createdText(iso: string, tz: string) {
  return formatLocal(`${dateIn(iso, tz)}T${formatTime(iso, tz)}`)
}

export function ApplicationDetails({
  b,
  tz,
  onSaved,
  onError,
}: {
  b: AdminBooking
  tz: string
  onSaved: (b: AdminBooking) => void
  onError: (e: unknown) => void
}) {
  const initial = {
    final_duration: b.final_duration ?? '',
    work_time: b.work_time ?? '',
    actual_delivery: toInput(b.actual_delivery),
  }
  const [lab, setLab] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  // Счётчик нажатий «Печать»: каждое нажатие — новая печать (бланк остаётся в DOM скрытым)
  const [printing, setPrinting] = useState(0)
  const dirty = JSON.stringify(lab) !== JSON.stringify(initial)

  async function save() {
    setSaving(true)
    setMessage(null)
    try {
      const changed: LabFields = {}
      for (const k of Object.keys(lab) as (keyof typeof lab)[]) if (lab[k] !== initial[k]) changed[k] = lab[k]
      onSaved(await adminApi.saveLab(b.id, changed))
      setMessage({ ok: true, text: 'Итоги сохранены' })
    } catch (e) {
      onError(e)
      setMessage({ ok: false, text: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  // Печать: бланк рисуется в <body> (на экране скрыт, при печати виден только он)
  useEffect(() => {
    if (!printing) return
    const t = setTimeout(() => window.print(), 50)
    return () => clearTimeout(t)
  }, [printing])

  const rows: [string, string | null][] = [
    ['Описание задания', b.description],
    ['Цель (польза для вуза)', b.goal],
    ['Дата и время съёмок', shootText(b, tz)],
    ['Планируемый хронометраж', b.planned_duration],
    ['Желаемая дата и время сдачи', formatLocal(b.desired_delivery)],
    ['Дата подачи заявки', createdText(b.created_at, tz)],
  ]

  const setField = (k: keyof typeof lab) => (v: string | undefined) => setLab((l) => ({ ...l, [k]: v ?? '' }))

  return (
    <VStack gap={5} className="application">
      <MetadataList>
        {rows.map(([k, v]) => (
          <MetadataListItem key={k} label={k}>
            {v ? <Text textWrap="pretty">{v}</Text> : <Text color="secondary">—</Text>}
          </MetadataListItem>
        ))}
      </MetadataList>

      <VStack as="section" gap={4} className="lab" aria-label="Итоги работы">
        <HStack gap={2} vAlign="center">
          <Icon icon={ClipboardCheck} color="accent" />
          <Heading level={3}>Заполняется по итогам</Heading>
        </HStack>
        <HStack gap={3} wrap="wrap" vAlign="start" className="lab__fields">
          <TextInput
            label="Итоговый хронометраж"
            placeholder="Например, 3:20"
            value={lab.final_duration}
            onChange={setField('final_duration')}
          />
          <TextInput
            label="Рабочее время"
            placeholder="Например, 6 часов"
            value={lab.work_time}
            onChange={setField('work_time')}
          />
          <DateTimeInput
            label="Фактическая дата и время сдачи"
            hasClear
            hourFormat="24h"
            weekStartsOn="mon"
            placeholder="Дата"
            timePlaceholder="Время"
            value={isoDateTime(lab.actual_delivery)}
            onChange={setField('actual_delivery')}
          />
        </HStack>
        <HStack gap={2} vAlign="center" hAlign="end" wrap="wrap">
          {message && (
            <Text role="status" color={message.ok ? 'accent' : 'secondary'} weight="medium">
              {message.text}
            </Text>
          )}
          <Button variant="ghost" label="Печать заявки" icon={<Icon icon={Printer} />} onClick={() => setPrinting((n) => n + 1)} />
          <Button
            label="Сохранить итоги"
            icon={<Icon icon={Save} />}
            isLoading={saving}
            isDisabled={!dirty}
            onClick={save}
          />
        </HStack>
      </VStack>

      {printing > 0 && createPortal(<PrintSheet b={b} tz={tz} />, document.body)}
    </VStack>
  )
}

/** Бланк «Заявка в медиастудию» для печати и подписей — повторяет бумажную форму */
function PrintSheet({ b, tz }: { b: AdminBooking; tz: string }) {
  const rows: [string, string | null][] = [
    ['Задание', b.task],
    ['Описание задания', b.description],
    ['Цель (польза для вуза)', b.goal],
    ['Дата и время съёмок', shootText(b, tz)],
    ['Планируемый хронометраж', b.planned_duration],
    ['Итоговый хронометраж', b.final_duration],
    ['Рабочее время (заполняется по итогам)', b.work_time],
    ['Желаемая дата и время сдачи', formatLocal(b.desired_delivery)],
    ['Фактическая дата и время сдачи', formatLocal(b.actual_delivery)],
  ]
  return (
    <div className="print-sheet">
      <h1>Заявка в медиастудию</h1>
      <h2>Сведения о заказчике</h2>
      <p>
        ФИО: <u>{b.name}</u>
      </p>
      <p>
        Подразделение: <u>{b.department}</u>
      </p>
      <p>
        Должность: <u>{b.position}</u>
      </p>
      <p>
        Телефон: <u>{b.phone}</u>
        {b.email && (
          <>
            {'   '}Email: <u>{b.email}</u>
          </>
        )}
      </p>
      <h2>Заявка № {b.id}</h2>
      <table>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <th>{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="print-sheet__sign">Дата подачи заявки: {createdText(b.created_at, tz)}</p>
      <p className="print-sheet__sign">Подпись заявителя: ______________________________________________</p>
      <p className="print-sheet__sign">Подпись работника лаборатории: __________________________________</p>
    </div>
  )
}
