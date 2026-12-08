import type { ISODateTimeString } from '@astryxdesign/core/DateTimeInput'

/** Работа с датами вида YYYY-MM-DD без часовых поясов (это «календарные» даты центра). */

export const pad = (n: number) => String(n).padStart(2, '0')

export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`

export function parseYmd(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return { y, m: m - 1, d }
}

export const daysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate()

/** День недели, где 0 = понедельник */
export const weekdayMon = (y: number, m: number, d: number) => (new Date(y, m, d).getDay() + 6) % 7

const MONTHS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
]
export const monthName = (m: number) => MONTHS[m]
const MONTHS_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
]

/** «января», «февраля»… */
export const monthGen = (m: number) => MONTHS_GEN[m]

export function formatLongDate(s: string) {
  const { y, m, d } = parseYmd(s)
  const text = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(y, m, d),
  )
  return text[0].toUpperCase() + text.slice(1)
}

/** Время слота в часовом поясе центра, а не браузера */
export function formatTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone }).format(
    new Date(iso),
  )
}

/** «30 мин», «1 ч», «1 ч 30 мин» */
export function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return [h && `${h} ч`, m && `${m} мин`].filter(Boolean).join(' ')
}

export function hourIn(iso: string, timeZone: string) {
  return Number(
    new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(
      new Date(iso),
    ),
  )
}

export function addDays(s: string, n: number) {
  const { y, m, d } = parseYmd(s)
  const dt = new Date(Date.UTC(y, m, d + n))
  return ymd(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate())
}

/** Календарная дата (YYYY-MM-DD) момента iso в часовом поясе центра */
export function dateIn(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso))
}

/** Момент времени в часовом поясе центра в формате datetime-local: «YYYY-MM-DDTHH:MM» */
export function localInput(iso: string, timeZone: string) {
  return `${dateIn(iso, timeZone)}T${formatTime(iso, timeZone)}`
}

/** «2026-12-20T15:30[:00]» (время центра, без пояса) → «20 декабря 2026, 15:30» */
export function formatLocal(value: string | null | undefined) {
  if (!value) return ''
  const [d, t = ''] = value.split('T')
  const { y, m, d: day } = parseYmd(d)
  return `${day} ${MONTHS_GEN[m]} ${y}${t ? `, ${t.slice(0, 5)}` : ''}`
}

export function plural(n: number, one: string, few: string, many: string) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

/** «YYYY-MM-DDTHH:MM» для DateTimeInput; пустая строка — нет значения */
export const isoDateTime = (v: string) => (v ? (v.slice(0, 16) as ISODateTimeString) : undefined)
