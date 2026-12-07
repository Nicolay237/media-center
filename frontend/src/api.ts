export interface Config {
  timezone: string
  slot_minutes: number
  booking_horizon_days: number
  /** Сколько окон подряд можно занять одной заявкой */
  max_booking_slots: number
  first_date: string // YYYY-MM-DD
  last_date: string
}

export interface Slot {
  start: string // ISO с offset
  end: string
  available: boolean
}

export interface Day {
  date: string
  slots: Slot[]
  free_count: number
}

/** Заявка в медиастудию; start — дата и время съёмок (выбранное окно) */
export interface BookingRequest {
  start: string
  /** Сколько окон подряд занять, по умолчанию 1 */
  slots?: number
  name: string
  department: string
  position: string
  phone: string
  email?: string
  task: string
  description: string
  goal: string
  planned_duration?: string
  /** Время центра без пояса: «YYYY-MM-DDTHH:MM» */
  desired_delivery?: string
}

export interface Booking {
  id: number
  start: string
  end: string
  name: string
  status: string
}

export class ApiError extends Error {
  status: number
  fieldErrors = false
  /** Для 429 — через сколько секунд можно повторить */
  retryAfter = 0
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    })
  } catch {
    throw new ApiError(0, 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.')
  }
  if (!res.ok) {
    let message = 'Что-то пошло не так. Попробуйте ещё раз.'
    let fieldErrors = false
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') message = body.detail
      else if (Array.isArray(body.detail)) {
        // Называем поля, которые не понравились серверу
        const NAMES: Record<string, string> = {
          name: 'ФИО',
          department: 'подразделение',
          position: 'должность',
          phone: 'телефон',
          email: 'почту',
          task: 'задание',
          description: 'описание задания',
          goal: 'цель',
          planned_duration: 'хронометраж',
          desired_delivery: 'дату сдачи',
        }
        const fields = [
          ...new Set(
            body.detail
              .map((d: { loc?: unknown[] }) => NAMES[String(d.loc?.[d.loc.length - 1])])
              .filter(Boolean),
          ),
        ]
        message = fields.length ? `Проверьте ${fields.join(' и ')}.` : 'Проверьте правильность заполнения полей.'
        fieldErrors = true
      }
    } catch {
      /* тело не JSON */
    }
    const err = new ApiError(res.status, message)
    err.fieldErrors = fieldErrors
    err.retryAfter = Number(res.headers.get('Retry-After')) || 0
    throw err
  }
  return res.json() as Promise<T>
}

export const api = {
  config: () => request<Config>('/api/config'),
  availability: (from: string, to: string) =>
    request<{ timezone: string; days: Day[] }>(`/api/availability?from=${from}&to=${to}`).then(
      (r) => r.days,
    ),
  book: (body: BookingRequest) =>
    request<Booking>('/api/bookings', { method: 'POST', body: JSON.stringify(body) }),
}

// ---------- Админка ----------

export interface AdminBooking extends Booking {
  department: string | null
  position: string | null
  phone: string
  email: string | null
  task: string | null
  description: string | null
  goal: string | null
  planned_duration: string | null
  desired_delivery: string | null
  /** Заполняет лаборатория по итогам */
  final_duration: string | null
  work_time: string | null
  actual_delivery: string | null
  /** Комментарий из старой версии формы */
  comment: string | null
  created_at: string
}

export type LabFields = Partial<Pick<AdminBooking, 'final_duration' | 'work_time' | 'actual_delivery'>>

export type BookingStatus = 'pending' | 'confirmed' | 'cancelled'

export interface DaySchedule {
  enabled: boolean
  start: string // HH:MM[:SS]
  end: string
}

export interface Schedule {
  days: DaySchedule[] // 0 = понедельник
  slot_minutes: number
  booking_horizon_days: number
  min_lead_minutes: number
}

const TOKEN_KEY = 'mc-admin-token'

export const adminToken = {
  get(): string | null {
    try {
      return sessionStorage.getItem(TOKEN_KEY)
    } catch {
      return null
    }
  },
  set(token: string | null) {
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token)
      else sessionStorage.removeItem(TOKEN_KEY)
    } catch {
      /* приватный режим — живём без сохранения */
    }
  },
}

const authed = <T>(url: string, init?: RequestInit) =>
  request<T>(url, { ...init, headers: { Authorization: `Bearer ${adminToken.get() ?? ''}` } })

export const adminApi = {
  login: (password: string) =>
    request<{ token: string; expires_at: number }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  bookings: (from?: string, to?: string) => {
    const q = new URLSearchParams()
    if (from) q.set('from', from)
    if (to) q.set('to', to)
    return authed<AdminBooking[]>(`/api/admin/bookings?${q}`)
  },
  setStatus: (id: number, status: BookingStatus) =>
    authed<AdminBooking>(`/api/admin/bookings/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  /** Итоги работы: пустая строка очищает поле */
  saveLab: (id: number, fields: LabFields) =>
    authed<AdminBooking>(`/api/admin/bookings/${id}`, { method: 'PATCH', body: JSON.stringify(fields) }),
  schedule: () => authed<Schedule>('/api/admin/schedule'),
  saveSchedule: (s: Schedule) => authed<Schedule>('/api/admin/schedule', { method: 'PUT', body: JSON.stringify(s) }),
}
