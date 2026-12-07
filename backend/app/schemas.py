import re
from datetime import UTC, date, datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, Field, field_validator


# Сколько окон подряд можно занять одной заявкой
MAX_BOOKING_SLOTS = 8


class ConfigOut(BaseModel):
    timezone: str
    slot_minutes: int
    booking_horizon_days: int
    max_booking_slots: int
    first_date: date
    last_date: date


class SlotOut(BaseModel):
    start: datetime
    end: datetime
    available: bool


class DayOut(BaseModel):
    date: date
    slots: list[SlotOut]
    free_count: int


class AvailabilityOut(BaseModel):
    timezone: str
    days: list[DayOut]


CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
PHONE_RE = re.compile(r"^\+?[0-9\s\-()]{7,20}$", re.ASCII)


TEXT_FIELDS = ("name", "department", "position", "phone", "task", "description", "goal", "planned_duration")


class BookingCreate(BaseModel):
    """Заявка в медиастудию. Дата и время съёмок — выбранный слот (start)."""

    start: AwareDatetime
    # Сколько окон подряд занять (длительность съёмки = slots × длина слота)
    slots: int = Field(default=1, ge=1, le=MAX_BOOKING_SLOTS)
    # Сведения о заказчике
    name: str = Field(min_length=1, max_length=100)
    department: str = Field(min_length=1, max_length=200)
    position: str = Field(min_length=1, max_length=150)
    phone: str = Field(max_length=20)
    email: EmailStr | None = None
    # Заявка
    task: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=3000)
    goal: str = Field(min_length=1, max_length=2000)
    planned_duration: str | None = Field(default=None, max_length=100)
    # Время центра, без часового пояса: «2026-12-20T15:00»
    desired_delivery: datetime | None = None

    @field_validator(*TEXT_FIELDS, mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("start")
    @classmethod
    def sane_year(cls, v: datetime):
        # Защита от переполнения при переводе в часовой пояс центра
        if not 2000 <= v.year <= 2100:
            raise ValueError("Некорректная дата")
        return v

    @field_validator("name", "department", "position", "task", "planned_duration")
    @classmethod
    def no_control_chars(cls, v):
        if v is not None and CONTROL_CHARS.search(v):
            raise ValueError("Недопустимые символы")
        return v

    @field_validator("description", "goal")
    @classmethod
    def no_control_chars_multiline(cls, v):
        # В многострочных полях переносы строк и табы допустимы (CONTROL_CHARS их не включает)
        if v is not None and CONTROL_CHARS.search(v):
            raise ValueError("Недопустимые символы")
        return v

    @field_validator("desired_delivery")
    @classmethod
    def naive_local(cls, v: datetime | None):
        if v is None:
            return v
        if v.tzinfo is not None:
            raise ValueError("Укажите время без часового пояса")
        if not 2000 <= v.year <= 2100:
            raise ValueError("Некорректная дата")
        return v.replace(second=0, microsecond=0)

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, v: str):
        digits = sum(c.isdigit() for c in v)
        if not PHONE_RE.match(v) or not 7 <= digits <= 15:
            raise ValueError("Некорректный номер телефона")
        return v

    @field_validator("email", "planned_duration", "desired_delivery", mode="before")
    @classmethod
    def empty_to_none(cls, v):
        return None if isinstance(v, str) and not v.strip() else v


class BookingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    start: datetime
    end: datetime
    name: str
    status: str


# ---------- Админка ----------


class LoginIn(BaseModel):
    password: str


class LoginOut(BaseModel):
    token: str
    expires_at: int


class AdminBookingOut(BookingOut):
    department: str | None
    position: str | None
    phone: str
    email: str | None
    task: str | None
    description: str | None
    goal: str | None
    planned_duration: str | None
    desired_delivery: datetime | None
    final_duration: str | None
    work_time: str | None
    actual_delivery: datetime | None
    comment: str | None
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def utc(cls, v: datetime):
        # В БД created_at хранится как наивное UTC-время
        return v.replace(tzinfo=UTC) if v.tzinfo is None else v


class BookingPatch(BaseModel):
    """Изменение записи из админки: статус и поля, которые лаборатория заполняет по итогам.
    Передаются только меняющиеся поля; пустая строка очищает поле."""

    status: Literal["pending", "confirmed", "cancelled"] | None = None
    final_duration: str | None = Field(default=None, max_length=100)
    work_time: str | None = Field(default=None, max_length=100)
    actual_delivery: datetime | None = None

    @field_validator("final_duration", "work_time", "actual_delivery", mode="before")
    @classmethod
    def empty_to_none(cls, v):
        if isinstance(v, str):
            v = v.strip()
            return v or None
        return v

    @field_validator("actual_delivery")
    @classmethod
    def naive_local(cls, v: datetime | None):
        if v is not None and v.tzinfo is not None:
            raise ValueError("Укажите время без часового пояса")
        return v.replace(second=0, microsecond=0) if v else v


# Прежнее имя — для совместимости
BookingStatusIn = BookingPatch
