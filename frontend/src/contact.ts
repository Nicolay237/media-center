// Данные формы заявки — отдельно от самой формы, чтобы форму можно было грузить лениво

/** Поля заявки в медиастудию (по бланку). «Дата и время съёмок» — выбранное окно. */
export type Field =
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
