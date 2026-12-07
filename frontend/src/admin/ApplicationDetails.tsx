import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { adminApi, type AdminBooking, type LabFields } from '../api'
import { dateIn, formatLocal, formatLongDate, formatTime } from '../dates'

type InputEv = { target: EventTarget }
const val = (e: InputEv) => (e.target as HTMLInputElement).value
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

  return (
    <div className="application">
      <dl className="application__grid">
        {rows.map(([k, v]) => (
          <div key={k} className="application__row">
            <dt>{k}</dt>
            <dd>{v || <span className="muted">—</span>}</dd>
          </div>
        ))}
      </dl>

      <section className="lab" aria-label="Итоги работы">
        <h3 className="lab__title">
          <md-icon aria-hidden>task_alt</md-icon>
          Заполняется по итогам
        </h3>
        <div className="lab__fields">
          <md-outlined-text-field
            label="Итоговый хронометраж"
            placeholder="Например, 3:20"
            value={lab.final_duration}
            onInput={(e: InputEv) => setLab((l) => ({ ...l, final_duration: val(e) }))}
          />
          <md-outlined-text-field
            label="Рабочее время"
            placeholder="Например, 6 часов"
            value={lab.work_time}
            onInput={(e: InputEv) => setLab((l) => ({ ...l, work_time: val(e) }))}
          />
          <md-outlined-text-field
            label="Фактическая дата и время сдачи"
            type="datetime-local"
            value={lab.actual_delivery}
            onInput={(e: InputEv) => setLab((l) => ({ ...l, actual_delivery: val(e) }))}
          />
        </div>
        <div className="lab__actions">
          {message && (
            <span className="lab__message" data-ok={message.ok || undefined} role="status">
              {message.text}
            </span>
          )}
          <md-text-button onClick={() => setPrinting((n) => n + 1)}>
            <md-icon aria-hidden slot="icon">print</md-icon>
            Печать заявки
          </md-text-button>
          <md-filled-tonal-button onClick={save} disabled={!dirty || saving}>
            <md-icon aria-hidden slot="icon">save</md-icon>
            Сохранить итоги
          </md-filled-tonal-button>
        </div>
      </section>

      {printing > 0 && createPortal(<PrintSheet b={b} tz={tz} />, document.body)}
    </div>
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
